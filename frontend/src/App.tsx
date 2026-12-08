import { useCallback, useEffect, useState } from 'react'
import { Bot, KeyRound, Menu } from 'lucide-react'
import { apiRequest, getWebSocketUrl } from './api/client'
import { ProfileModal } from './components/ProfileModal'
import { PAGE_TITLES, Sidebar, type NavPage } from './components/Sidebar'
import { AuthProvider, useAuth } from './context/AuthContext'
import { AuditLogsPage } from './pages/AuditLogsPage'
import { DashboardPage } from './pages/DashboardPage'
import { InboxPage } from './pages/InboxPage'
import { KnowledgePage } from './pages/KnowledgePage'
import { LoginPage } from './pages/LoginPage'
import { SettingsPage } from './pages/SettingsPage'
import { SimulatorPage } from './pages/SimulatorPage'
import { TablesPage } from './pages/TablesPage'
import { UsersPage } from './pages/UsersPage'
import type { DashboardStats } from './types'

function MainShell() {
  const { user, loading } = useAuth()
  const [activePage, setActivePage] = useState<NavPage>('dashboard')
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [wsTick, setWsTick] = useState(0)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)

  const refreshStats = useCallback(async () => {
    if (!user) return
    try {
      const data = await apiRequest<DashboardStats>('/api/dashboard/stats')
      setStats(data)
    } catch {
      // ignore transient error
    }
  }, [user])

  useEffect(() => {
    if (!user) return
    refreshStats()
  }, [user, refreshStats])

  // Real-time WebSocket connection (Docker/FastAPI) with automatic 3s polling fallback (Cloudflare Pages)
  useEffect(() => {
    if (!user) return
    let ws: WebSocket | null = null
    let closed = false
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    let pollTimer: ReturnType<typeof setInterval> | null = null
    let wsOpened = false

    const startPolling = () => {
      if (pollTimer) return
      pollTimer = setInterval(() => {
        if (!closed && document.visibilityState === 'visible') {
          setWsTick((t) => t + 1)
          refreshStats()
        }
      }, 3000)
    }

    const connect = () => {
      if (closed) return
      try {
        ws = new WebSocket(getWebSocketUrl())
        ws.onopen = () => {
          wsOpened = true
          if (pollTimer) {
            clearInterval(pollTimer)
            pollTimer = null
          }
        }
        ws.onmessage = () => {
          setWsTick((t) => t + 1)
          refreshStats()
        }
        ws.onerror = () => {
          if (!wsOpened) startPolling()
        }
        ws.onclose = () => {
          if (!closed) {
            if (!wsOpened) {
              startPolling()
            } else {
              reconnectTimer = setTimeout(connect, 3000)
            }
          }
        }
      } catch {
        startPolling()
      }
    }
    connect()

    return () => {
      closed = true
      if (reconnectTimer) clearTimeout(reconnectTimer)
      if (pollTimer) clearInterval(pollTimer)
      ws?.close()
    }
  }, [user, refreshStats])

  if (loading) {
    return (
      <div className="flex h-dvh items-center justify-center bg-slate-50 text-sm text-slate-500">
        載入 DentFlow AI 系統中...
      </div>
    )
  }

  if (!user) {
    return <LoginPage />
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-slate-50 lg:flex-row">
      {/* Mobile / Tablet Top App Bar */}
      <header className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 bg-white px-3 lg:hidden">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            className="rounded-xl p-2 text-slate-600 hover:bg-slate-100"
            aria-label="開啟導覽選單"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-teal-600 text-white">
            <Bot className="h-4 w-4" />
          </div>
          <span className="truncate text-sm font-bold text-slate-900">{PAGE_TITLES[activePage]}</span>
        </div>

        <div className="flex items-center gap-1.5">
          {(stats?.needs_human || 0) > 0 && (
            <button
              type="button"
              onClick={() => setActivePage('inbox')}
              className="rounded-full bg-rose-600 px-2.5 py-1 text-[11px] font-bold text-white"
            >
              待真人 {stats?.needs_human}
            </button>
          )}
          <button
            type="button"
            onClick={() => setProfileOpen(true)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-teal-50 hover:text-teal-700"
            title="個人帳號與密碼設定"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">帳號/密碼</span>
          </button>
        </div>
      </header>

      <Sidebar
        activePage={activePage}
        onNavigate={setActivePage}
        onOpenProfile={() => setProfileOpen(true)}
        needsHumanCount={stats?.needs_human || 0}
        pendingAppointments={stats?.pending_appointments || 0}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <main className="min-h-0 flex-1 overflow-y-auto">
        {activePage === 'dashboard' && <DashboardPage stats={stats} onNavigate={setActivePage} />}
        {activePage === 'inbox' && <InboxPage wsTick={wsTick} onStatsChanged={refreshStats} />}
        {activePage === 'simulator' && <SimulatorPage wsTick={wsTick} onStatsChanged={refreshStats} />}
        {activePage === 'tables' && <TablesPage wsTick={wsTick} onStatsChanged={refreshStats} />}
        {activePage === 'knowledge' && <KnowledgePage onStatsChanged={refreshStats} />}
        {activePage === 'settings' && user.role === 'admin' && <SettingsPage onStatsChanged={refreshStats} />}
        {activePage === 'users' && user.role === 'admin' && <UsersPage />}
        {activePage === 'audit' && user.role === 'admin' && <AuditLogsPage />}
      </main>

      {profileOpen && <ProfileModal onClose={() => setProfileOpen(false)} />}
    </div>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <MainShell />
    </AuthProvider>
  )
}
