import type { Conversation, UserRole } from '../types'

export function ConversationStatusBadge({ status, priority }: { status: Conversation['status']; priority?: string }) {
  if (status === 'needs_human') {
    return (
      <span
        className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${
          priority === 'urgent'
            ? 'bg-rose-100 text-rose-700 ring-1 ring-rose-300'
            : 'bg-amber-100 text-amber-800 ring-1 ring-amber-300'
        }`}
      >
        <span className={`h-2 w-2 rounded-full ${priority === 'urgent' ? 'bg-rose-600 animate-pulse' : 'bg-amber-500'}`} />
        {priority === 'urgent' ? '急症待真人' : '待真人處理'}
      </span>
    )
  }
  if (status === 'human_active') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
        <span className="h-2 w-2 rounded-full bg-indigo-600" />
        真人接管中
      </span>
    )
  }
  if (status === 'resolved') {
    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
        已結案
      </span>
    )
  }
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-700">
      <span className="h-2 w-2 rounded-full bg-emerald-500" />
      AI 服務中
    </span>
  )
}

export function ChannelBadge({ channel }: { channel: Conversation['channel'] }) {
  if (channel === 'line') {
    return (
      <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded bg-[#06C755]/15 px-2 py-0.5 text-xs font-bold text-[#059c42]">
        LINE
      </span>
    )
  }
  if (channel === 'facebook') {
    return (
      <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded bg-blue-100 px-2 py-0.5 text-xs font-bold text-blue-700">
        FB 粉專
      </span>
    )
  }
  return (
    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded bg-violet-100 px-2 py-0.5 text-xs font-bold text-violet-700">
      模擬器
    </span>
  )
}

export function RoleBadge({ role }: { role: UserRole }) {
  const map: Record<UserRole, { label: string; cls: string }> = {
    admin: { label: '管理員', cls: 'bg-teal-100 text-teal-800' },
    editor: { label: '資料維護', cls: 'bg-sky-100 text-sky-800' },
    agent: { label: '櫃檯客服', cls: 'bg-amber-100 text-amber-800' },
  }
  const info = map[role] || { label: role, cls: 'bg-slate-100 text-slate-700' }
  return <span className={`inline-flex shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold ${info.cls}`}>{info.label}</span>
}
