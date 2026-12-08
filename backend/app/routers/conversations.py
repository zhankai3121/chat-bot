from datetime import datetime, timezone
from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Conversation, DynamicRow, DynamicTable, KnowledgeDoc, Message, User
from app.schemas import (
    AgentReplyRequest,
    ConversationDetailOut,
    ConversationOut,
    SimulatorMessageRequest,
)
from app.security import get_current_user, log_audit
from app.services.ai_engine import get_ai_settings
from app.services.chat_service import (
    _serialize_conversation,
    _serialize_message,
    process_inbound_message,
    send_agent_reply,
)
from app.ws import ws_manager

router = APIRouter(prefix="/api", tags=["conversations"])


@router.get("/dashboard/stats")
def get_dashboard_stats(
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    total_convs = db.query(Conversation).count()
    needs_human = db.query(Conversation).filter(Conversation.status == "needs_human").count()
    human_active = db.query(Conversation).filter(Conversation.status == "human_active").count()
    ai_active = db.query(Conversation).filter(Conversation.status == "ai_active").count()
    urgent_count = (
        db.query(Conversation)
        .filter(Conversation.status == "needs_human", Conversation.priority == "urgent")
        .count()
    )
    knowledge_count = db.query(KnowledgeDoc).filter(KnowledgeDoc.is_enabled.is_(True)).count()
    tables_count = db.query(DynamicTable).count()

    pending_appointments = 0
    appt_tbl = db.query(DynamicTable).filter(DynamicTable.slug == "appointments").first()
    if appt_tbl:
        rows = db.query(DynamicRow).filter(DynamicRow.table_id == appt_tbl.id).all()
        pending_appointments = sum(1 for r in rows if (r.data or {}).get("confirm_status") == "待櫃檯確認")

    ai_cfg = get_ai_settings(db)
    return {
        "total_conversations": total_convs,
        "needs_human": needs_human,
        "human_active": human_active,
        "ai_active": ai_active,
        "urgent_count": urgent_count,
        "pending_appointments": pending_appointments,
        "knowledge_docs": knowledge_count,
        "tables_count": tables_count,
        "ai_provider": ai_cfg.get("provider", "demo"),
        "clinic_name": ai_cfg.get("clinic_name", "沐晴牙醫診所"),
    }


@router.get("/conversations", response_model=List[ConversationOut])
def list_conversations(
    status: Optional[str] = None,
    channel: Optional[str] = None,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    q = db.query(Conversation)
    if status and status != "all":
        q = q.filter(Conversation.status == status)
    if channel and channel != "all":
        q = q.filter(Conversation.channel == channel)
    return q.order_by(Conversation.last_message_at.desc()).all()


@router.get("/conversations/{conv_id}", response_model=ConversationDetailOut)
def get_conversation(
    conv_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    conv = db.query(Conversation).filter(Conversation.id == conv_id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="找不到此對話")
    return conv


@router.post("/conversations/{conv_id}/reply")
async def reply_as_agent(
    conv_id: int,
    payload: AgentReplyRequest,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    conv = db.query(Conversation).filter(Conversation.id == conv_id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="找不到此對話")
    result = await send_agent_reply(db, conv, user, payload.content.strip())
    log_audit(db, user, "conversation.reply", f"conv:{conv.id}", f"真人回覆病患 {conv.patient_name}")
    return result


@router.post("/conversations/{conv_id}/takeover")
async def takeover_conversation(
    conv_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    conv = db.query(Conversation).filter(Conversation.id == conv_id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="找不到此對話")
    before = {"status": conv.status, "assigned_agent_name": conv.assigned_agent_name}
    conv.status = "human_active"
    conv.assigned_agent_id = user.id
    conv.assigned_agent_name = user.display_name
    conv.unread_count = 0
    sys_msg = Message(
        conversation_id=conv.id,
        sender_type="system",
        sender_name="系統通知",
        content=f"{user.display_name} 已接手此對話（AI 自動回覆已靜音）。",
    )
    db.add(sys_msg)
    conv.last_message_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(sys_msg)
    log_audit(
        db,
        user,
        "conversation.takeover",
        f"conv:{conv.id}",
        f"接手病患 {conv.patient_name} 對話",
        before_data=before,
        after_data={"status": conv.status, "assigned_agent_name": conv.assigned_agent_name},
    )
    await ws_manager.broadcast(
        "message.created",
        {"conversation": _serialize_conversation(conv), "message": _serialize_message(sys_msg)},
    )
    return {"conversation": _serialize_conversation(conv), "message": _serialize_message(sys_msg)}


@router.post("/conversations/{conv_id}/return-to-ai")
async def return_to_ai(
    conv_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    conv = db.query(Conversation).filter(Conversation.id == conv_id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="找不到此對話")
    before = {"status": conv.status, "assigned_agent_name": conv.assigned_agent_name}
    conv.status = "ai_active"
    conv.priority = "normal"
    conv.handoff_reason = ""
    conv.assigned_agent_id = None
    conv.assigned_agent_name = None
    conv.unread_count = 0
    sys_msg = Message(
        conversation_id=conv.id,
        sender_type="system",
        sender_name="系統通知",
        content=f"{user.display_name} 已將對話交還給 AI 智能助理接手。",
    )
    db.add(sys_msg)
    conv.last_message_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(sys_msg)
    log_audit(
        db,
        user,
        "conversation.return_to_ai",
        f"conv:{conv.id}",
        f"將病患 {conv.patient_name} 交還 AI",
        before_data=before,
        after_data={"status": conv.status, "assigned_agent_name": None},
    )
    await ws_manager.broadcast(
        "message.created",
        {"conversation": _serialize_conversation(conv), "message": _serialize_message(sys_msg)},
    )
    return {"conversation": _serialize_conversation(conv), "message": _serialize_message(sys_msg)}


@router.post("/conversations/{conv_id}/resolve")
async def resolve_conversation(
    conv_id: int,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    conv = db.query(Conversation).filter(Conversation.id == conv_id).first()
    if not conv:
        raise HTTPException(status_code=404, detail="找不到此對話")
    before = {"status": conv.status, "assigned_agent_name": conv.assigned_agent_name}
    conv.status = "resolved"
    conv.priority = "normal"
    conv.unread_count = 0
    conv.intake_state = {}
    sys_msg = Message(
        conversation_id=conv.id,
        sender_type="system",
        sender_name="系統通知",
        content=f"{user.display_name} 已標記此對話結案（病患下次發訊時將重新由 AI 服務）。",
    )
    db.add(sys_msg)
    conv.last_message_at = datetime.now(timezone.utc)
    db.commit()
    db.refresh(sys_msg)
    log_audit(
        db,
        user,
        "conversation.resolve",
        f"conv:{conv.id}",
        f"結案病患 {conv.patient_name} 對話",
        before_data=before,
        after_data={"status": "resolved"},
    )
    await ws_manager.broadcast(
        "message.created",
        {"conversation": _serialize_conversation(conv), "message": _serialize_message(sys_msg)},
    )
    return {"conversation": _serialize_conversation(conv), "message": _serialize_message(sys_msg)}


@router.post("/simulator/send")
async def simulator_send(
    payload: SimulatorMessageRequest,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    return await process_inbound_message(
        db=db,
        channel=payload.channel,
        external_user_id=payload.external_user_id,
        patient_name=payload.patient_name,
        content=payload.content.strip(),
        reply_token=None,
    )
