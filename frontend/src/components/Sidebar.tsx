import {
  BookOpen,
  Bot,
  History,
  KeyRound,
  LayoutDashboard,
  LogOut,
  MessageSquareText,
  Settings,
  ShieldCheck,
  Smartphone,
  Table2,
  X,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { RoleBadge } from './StatusBadge'

export type NavPage =
  | 'dashboard'
  | 'inbox'
  | 'simulator'
  | 'tables'
  | 'knowledge'
  | 'settings'
  | 'users'
  | 'audit'

export const PAGE_TITLES: Record<NavPage, string> = {
  dashboard: '營運總覽',
  inbox: '即時客服收件匣',
  simulator: '病患互動模擬器',
  tables: '可視化資料表',
  knowledge: '衛教知識庫',
  settings: 'AI 與渠道設定',
  users: '帳號權限管理',
  audit: '安全稽核日誌',
}

interface SidebarProps {
  activePage: NavPage
  onNavigate: (page: NavPage) => void
  onOpenProfile: () => void
  needsHumanCount: number
  pendingAppointments: number
  mobileOpen: boolean
  onCloseMobile: () => void
}

export function Sidebar({
  activePage,
  onNavigate,
  onOpenProfile,
  needsHumanCount,
  pendingAppointments,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const { user, logout } = useAuth()
  if (!user) return null

  const navItems: Array<{
    id: NavPage
    label: string
    icon: typeof LayoutDashboard
    badge?: number
    badgeDanger?: boolean
    adminOnly?: boolean
  }> = [
    { id: 'dashboard', label: '營運總覽', icon: LayoutDashboard },
    {
      id: 'inbox',
      label: '即時客服收件匣',
      icon: MessageSquareText,
      badge: needsHumanCount,
      badgeDanger: needsHumanCount > 0,
    },
    { id: 'simulator', label: '病患互動模擬器', icon: Smartphone },
    {
      id: 'tables',
      label: '可視化資料表',
      icon: Table2,
      badge: pendingAppointments,
    },
    { id: 'knowledge', label: '衛教知識庫', icon: BookOpen },
    { id: 'settings', label: 'AI 與渠道設定', icon: Settings, adminOnly: true },
    { id: 'users', label: '帳號權限管理', icon: ShieldCheck, adminOnly: true },
    { id: 'audit', label: '安全稽核日誌', icon: History, adminOnly: true },
  ]

  const content = (
    <div className="flex h-full w-[272px] flex-col bg-white">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white shadow-sm">
            <Bot className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="truncate text-base font-bold text-slate-900">DentFlow AI</div>
            <div className="truncate text-xs text-slate-500">牙醫智能客服中台</div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 lg:hidden"
          aria-label="關閉選單"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {navItems
          .filter((item) => !item.adminOnly || user.role === 'admin')
          .map((item) => {
            const Icon = item.icon
            const active = activePage === item.id
            return (
              <button
                key={item.id}
                onClick={() => {
                  onNavigate(item.id)
                  onCloseMobile()
                }}
                className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  active
                    ? 'bg-teal-50 text-teal-700 ring-1 ring-teal-200/80'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <Icon className={`h-[18px] w-[18px] shrink-0 ${active ? 'text-teal-600' : 'text-slate-400'}`} />
                  {item.label}
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-xs font-bold ${
                      item.badgeDanger ? 'bg-rose-600 text-white' : 'bg-teal-100 text-teal-700'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            )
          })}
      </nav>

      <div className="border-t border-slate-100 p-4">
        <div className="rounded-xl bg-slate-50 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-sm font-semibold text-slate-800">{user.display_name}</span>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2">
            <RoleBadge role={user.role} />
            <span className="truncate font-mono text-xs text-slate-400">{user.username}</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-200/70 pt-3">
            <button
              type="button"
              onClick={() => {
                onCloseMobile()
                onOpenProfile()
              }}
              className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-white px-2.5 py-2 text-xs font-semibold text-teal-700 ring-1 ring-slate-200 hover:bg-teal-50"
            >
              <KeyRound className="h-3.5 w-3.5 shrink-0" />
              帳號/密碼
            </button>
            <button
              type="button"
              onClick={logout}
              className="inline-flex items-center justify-center gap-1 whitespace-nowrap rounded-lg bg-white px-2.5 py-2 text-xs font-semibold text-slate-600 ring-1 ring-slate-200 hover:bg-rose-50 hover:text-rose-700"
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" />
              登出
            </button>
          </div>
        </div>
      </div>
    </div>
  )

  return (
    <>
      {/* Desktop Sidebar */}
      <aside className="hidden h-full shrink-0 border-r border-slate-200 lg:block">{content}</aside>

      {/* Mobile / Tablet Slide-over Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs" onClick={onCloseMobile} />
          <div className="relative z-50 flex h-full shadow-2xl">{content}</div>
        </div>
      )}
    </>
  )
}
