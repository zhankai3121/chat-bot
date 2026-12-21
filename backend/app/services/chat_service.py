from datetime import datetime, timezone
from typing import Any, Dict, Optional

from sqlalchemy.orm import Session

from app.models import Conversation, Message, SystemSetting, User
from app.seed import DEFAULT_CHANNEL_SETTINGS
from app.services.ai_engine import generate_ai_reply, strip_markdown
from app.services.channels import fetch_line_profile_name, send_facebook_message, send_line_message
from app.ws import ws_manager


NON_TEXT_LABELS = {
    "sticker": "【傳送了一張貼圖】",
    "image": "【傳送了一張圖片】",
    "video": "【傳送了一段影片】",
    "audio": "【傳送了一則語音訊息】",
    "file": "【傳送了一個檔案】",
    "location": "【傳送了位置資訊】",
}


def build_non_text_friendly_reply(media_type: str) -> str:
    if media_type == "sticker":
        return (
            "收到您的貼圖了！😊\n"
            "我目前主要是透過文字為您查詢醫師排班、診療費用、衛教須知或協助登記預約。\n"
            "請問今天有什麼我可以幫忙的嗎？"
        )
    if media_type in {"image", "video"}:
        return (
            "您好，目前智能客服尚無法直接辨識圖片或影片內容（若涉及口腔患部照片，也建議由醫師與護理人員親自確認會更安全喔！）。\n"
            "請以文字簡述您的問題，或直接輸入「找櫃檯」由診所專人為您服務。"
        )
    return (
        "您好，目前智能客服僅支援文字訊息查詢（暫無法讀取語音、檔案或位置訊息）。\n"
        "請以文字輸入您的問題，或輸入「找櫃檯」由診所專人協助您！"
    )


def get_channel_settings(db: Session) -> Dict[str, Any]:
    row = db.query(SystemSetting).filter(SystemSetting.key == "channel_settings").first()
    merged = dict(DEFAULT_CHANNEL_SETTINGS)
    if row and isinstance(row.value, dict):
        merged.update(row.value)
    return merged


def _serialize_message(m: Message) -> Dict[str, Any]:
    return {
        "id": m.id,
        "conversation_id": m.conversation_id,
        "sender_type": m.sender_type,
        "sender_name": m.sender_name,
        "content": m.content,
        "meta": m.meta or {},
        "created_at": m.created_at.isoformat(),
    }


def _serialize_conversation(c: Conversation) -> Dict[str, Any]:
    return {
        "id": c.id,
        "channel": c.channel,
        "external_user_id": c.external_user_id,
        "patient_name": c.patient_name,
        "status": c.status,
        "priority": c.priority,
        "handoff_reason": c.handoff_reason,
        "assigned_agent_id": c.assigned_agent_id,
        "assigned_agent_name": c.assigned_agent_name,
        "unread_count": c.unread_count,
        "intake_state": c.intake_state or {},
        "last_message_preview": c.last_message_preview,
        "last_message_at": c.last_message_at.isoformat(),
        "created_at": c.created_at.isoformat(),
    }


async def _resolve_line_name_if_needed(
    db: Session,
    conv: Optional[Conversation],
    channel: str,
    external_user_id: str,
    fallback_name: str,
) -> str:
    needs_lookup = (
        channel == "line"
        and not external_user_id.startswith("sim_")
        and (
            conv is None
            or conv.patient_name == "訪客病患"
            or conv.patient_name.startswith("LINE 病患")
        )
    )
    if not needs_lookup:
        return conv.patient_name if conv else fallback_name
    ch_cfg = get_channel_settings(db)
    profile_name = await fetch_line_profile_name(ch_cfg.get("line_channel_access_token", ""), external_user_id)
    return profile_name or (conv.patient_name if conv else fallback_name)


async def process_inbound_message(
    db: Session,
    channel: str,
    external_user_id: str,
    patient_name: str,
    content: str,
    reply_token: Optional[str] = None,
    media_type: Optional[str] = None,
) -> Dict[str, Any]:
    now = datetime.now(timezone.utc)
    conv = (
        db.query(Conversation)
        .filter(
            Conversation.channel == channel,
            Conversation.external_user_id == external_user_id,
        )
        .first()
    )
    resolved_name = await _resolve_line_name_if_needed(db, conv, channel, external_user_id, patient_name or "訪客病患")

    if not conv:
        conv = Conversation(
            channel=channel,
            external_user_id=external_user_id,
            patient_name=resolved_name,
            status="ai_active",
            priority="normal",
            unread_count=0,
            intake_state={},
        )
        db.add(conv)
        db.flush()
    else:
        if resolved_name and resolved_name != conv.patient_name and (
            conv.patient_name == "訪客病患" or conv.patient_name.startswith("LINE 病患")
        ):
            conv.patient_name = resolved_name
        # If conversation was previously resolved, reopen under AI control
        if conv.status == "resolved":
            conv.status = "ai_active"
            conv.priority = "normal"
            conv.handoff_reason = ""
            conv.assigned_agent_id = None
            conv.assigned_agent_name = None

    display_content = NON_TEXT_LABELS.get(media_type, f"【傳送了 {media_type} 訊息】") if media_type else content
    patient_msg = Message(
        conversation_id=conv.id,
        sender_type="patient",
        sender_name=conv.patient_name,
        content=display_content,
        meta={"channel": channel, **({"media_type": media_type} if media_type else {})},
    )
    db.add(patient_msg)
    conv.last_message_preview = display_content[:200]
    conv.last_message_at = now
    conv.unread_count = (conv.unread_count or 0) + 1
    db.commit()
    db.refresh(patient_msg)

    await ws_manager.broadcast(
        "message.created",
        {
            "conversation": _serialize_conversation(conv),
            "message": _serialize_message(patient_msg),
        },
    )

    # CRITICAL HANDOFF RULE: If conversation is waiting for human or active with human, AI MUST stay silent!
    if conv.status in {"needs_human", "human_active"}:
        return {
            "conversation": _serialize_conversation(conv),
            "patient_message": _serialize_message(patient_msg),
            "ai_message": None,
            "ai_muted": True,
        }

    # Handle non-text inbound messages (sticker / image / video / audio / file / location)
    if media_type:
        friendly_text = strip_markdown(build_non_text_friendly_reply(media_type))
        ai_msg = Message(
            conversation_id=conv.id,
            sender_type="ai",
            sender_name="沐晴 AI 助理",
            content=friendly_text,
            meta={"sources": ["非文字訊息友善引導"], "media_type": media_type},
        )
        db.add(ai_msg)
        conv.last_message_preview = friendly_text[:200]
        conv.last_message_at = datetime.now(timezone.utc)
        conv.unread_count = 0
        db.commit()
        db.refresh(ai_msg)

        delivery_status = None
        channel_cfg = get_channel_settings(db)
        if channel == "line" and reply_token:
            delivery_status = await send_line_message(
                channel_cfg.get("line_channel_access_token", ""),
                external_user_id,
                friendly_text,
                reply_token=reply_token,
            )
        elif channel == "facebook" and not external_user_id.startswith("sim_"):
            delivery_status = await send_facebook_message(
                channel_cfg.get("fb_page_access_token", ""),
                external_user_id,
                friendly_text,
            )
        await ws_manager.broadcast(
            "message.created",
            {"conversation": _serialize_conversation(conv), "message": _serialize_message(ai_msg)},
        )
        return {
            "conversation": _serialize_conversation(conv),
            "patient_message": _serialize_message(patient_msg),
            "ai_message": _serialize_message(ai_msg),
            "ai_muted": False,
            "delivery": delivery_status,
            "appointment_created": None,
        }

    # Generate AI reply
    ai_res = await generate_ai_reply(db, conv, content)

    if ai_res.updated_intake_state is not None:
        conv.intake_state = ai_res.updated_intake_state

    system_msg = None
    if ai_res.should_handoff:
        conv.status = "needs_human"
        conv.priority = ai_res.priority
        conv.handoff_reason = ai_res.handoff_reason
        system_msg = Message(
            conversation_id=conv.id,
            sender_type="system",
            sender_name="系統安全護欄",
            content=f"{ai_res.handoff_reason}，已切換為【待真人處理】並暫停 AI 自動回覆。",
            meta={"priority": ai_res.priority},
        )
        db.add(system_msg)
        db.flush()

    ai_msg = Message(
        conversation_id=conv.id,
        sender_type="ai",
        sender_name="沐晴 AI 助理",
        content=ai_res.reply_text,
        meta={
            "sources": ai_res.sources,
            "handoff": ai_res.should_handoff,
            "priority": ai_res.priority,
            "appointment_created": ai_res.created_appointment,
        },
    )
    db.add(ai_msg)
    conv.last_message_preview = ai_res.reply_text[:200]
    conv.last_message_at = datetime.now(timezone.utc)
    if not ai_res.should_handoff:
        conv.unread_count = 0
    db.commit()
    db.refresh(ai_msg)

    # Deliver back to LINE / FB if external webhook
    delivery_status = None
    channel_cfg = get_channel_settings(db)
    if channel == "line" and reply_token:
        delivery_status = await send_line_message(
            channel_cfg.get("line_channel_access_token", ""),
            external_user_id,
            ai_res.reply_text,
            reply_token=reply_token,
        )
    elif channel == "facebook" and not external_user_id.startswith("sim_"):
        delivery_status = await send_facebook_message(
            channel_cfg.get("fb_page_access_token", ""),
            external_user_id,
            ai_res.reply_text,
        )

    if system_msg:
        await ws_manager.broadcast(
            "message.created",
            {
                "conversation": _serialize_conversation(conv),
                "message": _serialize_message(system_msg),
            },
        )
    await ws_manager.broadcast(
        "message.created",
        {
            "conversation": _serialize_conversation(conv),
            "message": _serialize_message(ai_msg),
        },
    )
    if ai_res.created_appointment:
        await ws_manager.broadcast(
            "table.updated",
            {"slug": "appointments", "row": ai_res.created_appointment},
        )

    return {
        "conversation": _serialize_conversation(conv),
        "patient_message": _serialize_message(patient_msg),
        "ai_message": _serialize_message(ai_msg),
        "ai_muted": False,
        "delivery": delivery_status,
        "appointment_created": ai_res.created_appointment,
    }


async def send_agent_reply(
    db: Session,
    conv: Conversation,
    agent: User,
    content: str,
) -> Dict[str, Any]:
    # Automatically take over conversation when agent sends a reply
    if conv.status != "human_active":
        conv.status = "human_active"
        conv.assigned_agent_id = agent.id
        conv.assigned_agent_name = agent.display_name

    conv.unread_count = 0
    msg = Message(
        conversation_id=conv.id,
        sender_type="agent",
        sender_name=agent.display_name,
        content=content,
        meta={"agent_id": agent.id},
    )
    db.add(msg)
    conv.last_message_preview = content[:200]
    conv.last_message_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(msg)

    # Deliver outbound to LINE Push / FB Send if non-simulator
    channel_cfg = get_channel_settings(db)
    delivery = None
    if conv.channel == "line" and not conv.external_user_id.startswith("sim_"):
        delivery = await send_line_message(
            channel_cfg.get("line_channel_access_token", ""),
            conv.external_user_id,
            content,
            reply_token=None,
        )
    elif conv.channel == "facebook" and not conv.external_user_id.startswith("sim_"):
        delivery = await send_facebook_message(
            channel_cfg.get("fb_page_access_token", ""),
            conv.external_user_id,
            content,
        )

    await ws_manager.broadcast(
        "message.created",
        {
            "conversation": _serialize_conversation(conv),
            "message": _serialize_message(msg),
        },
    )
    return {
        "conversation": _serialize_conversation(conv),
        "message": _serialize_message(msg),
        "delivery": delivery,
    }
