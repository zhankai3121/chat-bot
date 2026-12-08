export type UserRole = 'admin' | 'editor' | 'agent'

export interface User {
  id: number
  username: string
  display_name: string
  role: UserRole
  is_active: boolean
  created_at: string
  last_login_at?: string | null
}

export interface AuditLog {
  id: number
  username: string
  action: string
  target: string
  detail: string
  before_data?: Record<string, unknown> | null
  after_data?: Record<string, unknown> | null
  created_at: string
}

export interface ColumnDef {
  key: string
  label: string
  type: 'text' | 'select' | 'textarea' | 'phone'
  options?: string[]
  required?: boolean
}

export interface DynamicTable {
  id: number
  slug: string
  name: string
  description: string
  columns_schema: ColumnDef[]
  is_system: boolean
  ai_readable: boolean
  row_count: number
  updated_at: string
}

export interface DynamicRow {
  id: number
  table_id: number
  data: Record<string, string>
  created_at: string
  updated_at: string
}

export interface KnowledgeDoc {
  id: number
  title: string
  category: string
  content: string
  is_enabled: boolean
  created_at: string
  updated_at: string
}

export interface Message {
  id: number
  conversation_id: number
  sender_type: 'patient' | 'ai' | 'agent' | 'system'
  sender_name: string
  content: string
  meta: {
    sources?: string[]
    handoff?: boolean
    priority?: string
    appointment_created?: Record<string, unknown> | null
    channel?: string
  }
  created_at: string
}

export interface Conversation {
  id: number
  channel: 'line' | 'facebook' | 'simulator'
  external_user_id: string
  patient_name: string
  status: 'ai_active' | 'needs_human' | 'human_active' | 'resolved'
  priority: 'normal' | 'urgent'
  handoff_reason: string
  assigned_agent_id?: number | null
  assigned_agent_name?: string | null
  unread_count: number
  intake_state: Record<string, unknown>
  last_message_preview: string
  last_message_at: string
  created_at: string
}

export interface ConversationDetail extends Conversation {
  messages: Message[]
}

export interface DashboardStats {
  total_conversations: number
  needs_human: number
  human_active: number
  ai_active: number
  urgent_count: number
  pending_appointments: number
  knowledge_docs: number
  tables_count: number
  ai_provider: string
  clinic_name: string
}
