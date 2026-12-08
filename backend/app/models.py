from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import relationship

from app.database import Base


def utcnow():
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String(64), unique=True, index=True, nullable=False)
    display_name = Column(String(120), nullable=False)
    role = Column(String(32), nullable=False, default="agent")  # admin, editor, agent
    password_hash = Column(String(256), nullable=False)
    is_active = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    last_login_at = Column(DateTime(timezone=True), nullable=True)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    username = Column(String(64), nullable=False, default="system")
    action = Column(String(100), nullable=False)
    target = Column(String(200), nullable=False, default="")
    detail = Column(Text, nullable=False, default="")
    before_data = Column(JSON, nullable=True)
    after_data = Column(JSON, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class DynamicTable(Base):
    __tablename__ = "dynamic_tables"

    id = Column(Integer, primary_key=True, index=True)
    slug = Column(String(64), unique=True, index=True, nullable=False)
    name = Column(String(120), nullable=False)
    description = Column(Text, nullable=False, default="")
    # columns_schema: list of {key, label, type, options?, required?}
    columns_schema = Column(JSON, nullable=False, default=list)
    is_system = Column(Boolean, default=False, nullable=False)
    ai_readable = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    rows = relationship("DynamicRow", back_populates="table", cascade="all, delete-orphan")


class DynamicRow(Base):
    __tablename__ = "dynamic_rows"

    id = Column(Integer, primary_key=True, index=True)
    table_id = Column(Integer, ForeignKey("dynamic_tables.id"), index=True, nullable=False)
    data = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    table = relationship("DynamicTable", back_populates="rows")


class KnowledgeDoc(Base):
    __tablename__ = "knowledge_docs"

    id = Column(Integer, primary_key=True, index=True)
    title = Column(String(200), nullable=False)
    category = Column(String(80), nullable=False, default="衛教須知")
    content = Column(Text, nullable=False)
    is_enabled = Column(Boolean, default=True, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class Conversation(Base):
    __tablename__ = "conversations"

    id = Column(Integer, primary_key=True, index=True)
    channel = Column(String(32), nullable=False, index=True)  # line, facebook, simulator
    external_user_id = Column(String(128), nullable=False, index=True)
    patient_name = Column(String(120), nullable=False, default="訪客病患")
    # status: ai_active, needs_human, human_active, resolved
    status = Column(String(32), nullable=False, default="ai_active", index=True)
    priority = Column(String(16), nullable=False, default="normal")  # normal, urgent
    handoff_reason = Column(String(255), nullable=False, default="")
    assigned_agent_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    assigned_agent_name = Column(String(120), nullable=True)
    unread_count = Column(Integer, nullable=False, default=0)
    # intake_state: tracks multi-turn appointment collection progress
    intake_state = Column(JSON, nullable=False, default=dict)
    last_message_preview = Column(String(255), nullable=False, default="")
    last_message_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    messages = relationship(
        "Message",
        back_populates="conversation",
        cascade="all, delete-orphan",
        order_by="Message.id",
    )


class Message(Base):
    __tablename__ = "messages"

    id = Column(Integer, primary_key=True, index=True)
    conversation_id = Column(Integer, ForeignKey("conversations.id"), index=True, nullable=False)
    sender_type = Column(String(32), nullable=False)  # patient, ai, agent, system
    sender_name = Column(String(120), nullable=False, default="")
    content = Column(Text, nullable=False)
    meta = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)

    conversation = relationship("Conversation", back_populates="messages")


class SystemSetting(Base):
    __tablename__ = "system_settings"

    key = Column(String(100), primary_key=True)
    value = Column(JSON, nullable=False, default=dict)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)
