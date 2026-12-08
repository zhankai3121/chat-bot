export interface D1PreparedStatement {
  bind(...values: unknown[]): D1PreparedStatement
  first<T = Record<string, unknown>>(colName?: string): Promise<T | null>
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>
  run(): Promise<{ success: boolean; meta: { last_row_id?: number; changes?: number } }>
}

export interface D1Database {
  prepare(query: string): D1PreparedStatement
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]>
}

export interface Env {
  DB: D1Database
  JWT_SECRET?: string
  INIT_ADMIN_PASSWORD?: string
  INIT_EDITOR_PASSWORD?: string
  INIT_AGENT_PASSWORD?: string
}

export interface PagesContext {
  request: Request
  env: Env
  params: Record<string, string | string[]>
}

export interface DBUser {
  id: number
  username: string
  display_name: string
  role: 'admin' | 'editor' | 'agent'
  password_hash: string
  is_active: number
  created_at: string
  last_login_at: string | null
}
