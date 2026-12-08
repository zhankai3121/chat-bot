from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


# --- Auth ---
class LoginRequest(BaseModel):
    username: str
    password: str


class UserOut(BaseModel):
    id: int
    username: str
    display_name: str
    role: str
    is_active: bool
    created_at: datetime
    last_login_at: Optional[datetime] = None

    class Config:
        from_attributes = True


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class UserCreate(BaseModel):
    username: str = Field(..., min_length=2, max_length=64)
    display_name: str = Field(..., min_length=1, max_length=120)
    role: str = Field(..., pattern="^(admin|editor|agent)$")
    password: str = Field(..., min_length=6, max_length=128)


class UserUpdate(BaseModel):
    display_name: Optional[str] = None
    role: Optional[str] = Field(default=None, pattern="^(admin|editor|agent)$")
    is_active: Optional[bool] = None
    password: Optional[str] = Field(default=None, min_length=6, max_length=128)


class ProfileUpdate(BaseModel):
    display_name: str = Field(..., min_length=1, max_length=120)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=128)
    new_password: str = Field(..., min_length=8, max_length=128)


class AuditLogOut(BaseModel):
    id: int
    username: str
    action: str
    target: str
    detail: str
    before_data: Optional[Dict[str, Any]] = None
    after_data: Optional[Dict[str, Any]] = None
    created_at: datetime

    class Config:
        from_attributes = True


# --- Dynamic Tables ---
class ColumnDef(BaseModel):
    key: str
    label: str
    type: str = "text"  # text, select, textarea, phone
    options: Optional[List[str]] = None
    required: bool = False


class TableCreate(BaseModel):
    slug: str = Field(..., min_length=2, max_length=64, pattern="^[a-z0-9_]+$")
    name: str = Field(..., min_length=1, max_length=120)
    description: str = ""
    columns_schema: List[ColumnDef]
    ai_readable: bool = True


class TableUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    columns_schema: Optional[List[ColumnDef]] = None
    ai_readable: Optional[bool] = None


class TableOut(BaseModel):
    id: int
    slug: str
    name: str
    description: str
    columns_schema: List[Dict[str, Any]]
    is_system: bool
    ai_readable: bool
    row_count: int = 0
    updated_at: datetime

    class Config:
        from_attributes = True


class RowCreate(BaseModel):
    data: Dict[str, Any]


class RowUpdate(BaseModel):
    data: Dict[str, Any]


class RowOut(BaseModel):
    id: int
    table_id: int
    data: Dict[str, Any]
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


# --- Knowledge Base ---
class KnowledgeCreate(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    category: str = "衛教須知"
    content: str = Field(..., min_length=1)
    is_enabled: bool = True


class KnowledgeUpdate(BaseModel):
    title: Optional[str] = None
    category: Optional[str] = None
    content: Optional[str] = None
    is_enabled: Optional[bool] = None


class KnowledgeOut(BaseModel):
    id: int
    title: str
    category: str
    content: str
    is_enabled: bool
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


# --- Conversations & Messages ---
class MessageOut(BaseModel):
    id: int
    conversation_id: int
    sender_type: str
    sender_name: str
    content: str
    meta: Dict[str, Any]
    created_at: datetime

    class Config:
        from_attributes = True


class ConversationOut(BaseModel):
    id: int
    channel: str
    external_user_id: str
    patient_name: str
    status: str
    priority: str
    handoff_reason: str
    assigned_agent_id: Optional[int] = None
    assigned_agent_name: Optional[str] = None
    unread_count: int
    intake_state: Dict[str, Any]
    last_message_preview: str
    last_message_at: datetime
    created_at: datetime

    class Config:
        from_attributes = True


class ConversationDetailOut(ConversationOut):
    messages: List[MessageOut] = []


class AgentReplyRequest(BaseModel):
    content: str = Field(..., min_length=1)


class SimulatorMessageRequest(BaseModel):
    channel: str = Field(default="line", pattern="^(line|facebook|simulator)$")
    external_user_id: str = Field(default="sim_patient_01")
    patient_name: str = Field(default="王小明")
    content: str = Field(..., min_length=1)


# --- Settings ---
class AISettingsPayload(BaseModel):
    provider: str = Field(default="demo", pattern="^(demo|gemini|openai_compatible)$")
    clinic_name: str = "沐晴牙醫診所"
    clinic_phone: str = "02-2771-8899"
    clinic_address: str = "台北市大安區忠孝東路四段128號3樓"
    system_prompt: str = ""
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    openai_base_url: str = "https://api.openai.com/v1"
    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"
    urgent_keywords: List[str] = []
    handoff_keywords: List[str] = []
    handoff_on_unknown: bool = True
    strict_citation_gate: bool = True
    hybrid_hard_data_mode: bool = True


class ChannelSettingsPayload(BaseModel):
    line_channel_secret: str = ""
    line_channel_access_token: str = ""
    fb_verify_token: str = "dentflow_fb_verify_2026"
    fb_app_secret: str = ""
    fb_page_access_token: str = ""
