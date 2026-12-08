from datetime import datetime, timezone
from typing import Any, Dict, Optional

from sqlalchemy.orm import Session

from app.models import Conversation, Message, SystemSetting, User
from app.seed import DEFAULT_CHANNEL_SETTINGS
from app.services.ai_engine import generate_ai_reply
from app.services.channels import send_facebook_message, send_line_message
from app.ws import ws_manager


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


async def process_inbound_message(
    db: Session,
    channel: str,
    external_user_id: str,
    patient_name: str,
    content: str,
    reply_token: Optional[str] = None,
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
    if not conv:
        conv = Conversation(
            channel=channel,
            external_user_id=external_user_id,
            patient_name=patient_name or "訪客病患",
            status="ai_active",
            priority="normal",
            unread_count=0,
            intake_state={},
        )
        db.add(conv)
        db.flush()
    else:
        if patient_name and conv.patient_name == "訪客病患":
            conv.patient_name = patient_name
        # If conversation was previously resolved, reopen under AI control
        if conv.status == "resolved":
            conv.status = "ai_active"
            conv.priority = "normal"
            conv.handoff_reason = ""
            conv.assigned_agent_id = None
            conv.assigned_agent_name = None

    patient_msg = Message(
        conversation_id=conv.id,
        sender_type="patient",
        sender_name=conv.patient_name,
        content=content,
        meta={"channel": channel},
    )
    db.add(patient_msg)
    conv.last_message_preview = content[:200]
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
