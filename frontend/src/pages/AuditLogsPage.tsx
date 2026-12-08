import { useEffect, useMemo, useState } from 'react'
import {
  ChevronDown,
  ChevronUp,
  Filter,
  History,
  RefreshCw,
  RotateCcw,
} from 'lucide-react'
import { apiRequest } from '../api/client'
import type { AuditLog, User } from '../types'

const ACTION_LABELS: Record<string, string> = {
  'auth.login': '登入系統',
  'auth.login_failed': '登入失敗',
  'auth.update_profile': '修改個人名稱',
  'auth.change_password': '自行變更密碼',
  'user.create': '新增帳號',
  'user.update': '編輯帳號 / 重設密碼',
  'table.create': '新增資料表',
  'table.update': '修改資料表設定',
  'table.delete': '刪除資料表',
  'row.create': '新增資料列',
  'row.update': '修改資料列',
  'row.delete': '刪除資料列',
  'knowledge.create': '新增知識文件',
  'knowledge.upload': '匯入知識檔案',
  'knowledge.update': '修改知識文件',
  'knowledge.delete': '刪除知識文件',
  'settings.ai.update': '更新 AI 與安全設定',
  'settings.channels.update': '更新渠道金鑰',
  'conversation.reply': '真人回覆病患',
  'conversation.takeover': '接手真人客服',
  'conversation.return_to_ai': '交還 AI 接手',
  'conversation.resolve': '標記對話結案',
}

function formatValue(val: unknown): string {
  if (val === null || val === undefined || val === '') return '（空值）'
  if (typeof val === 'boolean') return val ? '開啟 (true)' : '關閉 (false)'
  if (Array.isArray(val)) return val.length ? val.join('、') : '（空陣列）'
  if (typeof val === 'object') return JSON.stringify(val, null, 2)
  return String(val)
}

function getChangedKeys(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined,
): string[] {
  const keys = Array.from(new Set([...Object.keys(before || {}), ...Object.keys(after || {})]))
  return keys.filter((k) => JSON.stringify(before?.[k] ?? null) !== JSON.stringify(after?.[k] ?? null))
}

function DiffComparison({
  before,
  after,
}: {
  before?: Record<string, unknown> | null
  after?: Record<string, unknown> | null
}) {
  const allKeys = Array.from(new Set([...Object.keys(before || {}), ...Object.keys(after || {})]))
  if (allKeys.length === 0) return null

  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-slate-50/70">
      <div className="hidden grid-cols-12 border-b border-slate-200 bg-slate-100/80 px-4 py-2.5 text-xs font-bold text-slate-600 md:grid">
        <div className="col-span-2">欄位名稱</div>
        <div className="col-span-5 text-rose-700">變更前（Before）</div>
        <div className="col-span-5 text-emerald-700">變更後（After）</div>
      </div>
      <div className="divide-y divide-slate-200/70">
        {allKeys.map((key) => {
          const bVal = before ? before[key] : undefined
          const aVal = after ? after[key] : undefined
          const changed = JSON.stringify(bVal ?? null) !== JSON.stringify(aVal ?? null)
          return (
            <div
              key={key}
              className={`grid grid-cols-1 gap-2 px-4 py-3 text-sm md:grid-cols-12 md:gap-3 ${
                changed ? 'bg-amber-50/40' : 'bg-white/60'
              }`}
            >
              <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-slate-700 md:col-span-2">
                <span className="break-all">{key}</span>
                {changed && (
                  <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-xs font-bold text-amber-800">
                    變更
                  </span>
                )}
              </div>
              <div
                className={`whitespace-pre-wrap break-words rounded-lg px-3 py-2 md:col-span-5 ${
                  changed
                    ? 'bg-rose-50 text-rose-900 ring-1 ring-rose-200/80'
                    : 'bg-slate-50 text-slate-500'
                }`}
              >
                <div className="mb-1 text-xs font-bold text-rose-600 md:hidden">變更前：</div>
                {before ? formatValue(bVal) : '（無／新增前）'}
              </div>
              <div
                className={`whitespace-pre-wrap break-words rounded-lg px-3 py-2 md:col-span-5 ${
                  changed
                    ? 'bg-emerald-50 text-emerald-900 ring-1 ring-emerald-200/80'
                    : 'bg-slate-50 text-slate-500'
                }`}
              >
                <div className="mb-1 text-xs font-bold text-emerald-700 md:hidden">變更後：</div>
                {after ? formatValue(aVal) : '（已刪除）'}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

export function AuditLogsPage() {
  const [logs, setLogs] = useState<AuditLog[]>([])
  const [users, setUsers] = useState<User[]>([])
  const [loading, setLoading] = useState(false)
  const [selectedUser, setSelectedUser] = useState('all')
  const [selectedAction, setSelectedAction] = useState('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [expandedIds, setExpandedIds] = useState<Record<number, boolean>>({})

  const loadUsers = async () => {
    const data = await apiRequest<User[]>('/api/auth/users')
    setUsers(data)
  }

  const loadLogs = async () => {
    setLoading(true)
    try {
      const params = new URLSearchParams({ limit: '200' })
      if (selectedUser && selectedUser !== 'all') params.set('username', selectedUser)
      if (selectedAction && selectedAction !== 'all') params.set('action', selectedAction)
      if (dateFrom) {
        params.set('date_from', new Date(`${dateFrom}T00:00:00`).toISOString())
      }
      if (dateTo) {
        params.set('date_to', new Date(`${dateTo}T23:59:59.999`).toISOString())
      }
      const data = await apiRequest<AuditLog[]>(`/api/auth/audit-logs?${params.toString()}`)
      setLogs(data)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadUsers()
  }, [])

  useEffect(() => {
    loadLogs()
  }, [selectedUser, selectedAction, dateFrom, dateTo])

  const accountOptions = useMemo(() => {
    const set = new Set<string>(users.map((u) => u.username))
    set.add('system')
    for (const l of logs) set.add(l.username)
    return Array.from(set)
  }, [users, logs])

  const resetFilters = () => {
    setSelectedUser('all')
    setSelectedAction('all')
    setDateFrom('')
    setDateTo('')
  }

  const toggleExpand = (id: number) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const expandAllWithDiff = () => {
    const next: Record<number, boolean> = {}
    for (const l of logs) {
      if (l.before_data || l.after_data) next[l.id] = true
    }
    setExpandedIds(next)
  }

  const collapseAll = () => setExpandedIds({})

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg font-bold text-slate-900 sm:text-xl">安全稽核日誌</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            完整追蹤後台資料表修改、知識庫異動、系統設定、帳號權限與客服接管，支援變更前／後實際資料對照
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={expandAllWithDiff}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            展開全部對照
          </button>
          <button
            type="button"
            onClick={collapseAll}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            全部收合
          </button>
          <button
            type="button"
            onClick={loadLogs}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            重新整理
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
            <Filter className="h-3.5 w-3.5 text-teal-600" />
            篩選條件
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500">共 {logs.length} 筆紀錄</span>
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:underline"
            >
              <RotateCcw className="h-3 w-3" />
              重設篩選
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-500">操作帳號</label>
            <select
              value={selectedUser}
              onChange={(e) => setSelectedUser(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-teal-600"
            >
              <option value="all">全部帳號</option>
              {accountOptions.map((u) => (
                <option key={u} value={u}>
                  {u}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-500">動作類別</label>
            <select
              value={selectedAction}
              onChange={(e) => setSelectedAction(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-teal-600"
            >
              <option value="all">全部動作</option>
              <option value="row.">資料表內容異動 (row.*)</option>
              <option value="table.">資料表結構/權限 (table.*)</option>
              <option value="knowledge.">衛教知識庫 (knowledge.*)</option>
              <option value="settings.">系統與 AI 設定 (settings.*)</option>
              <option value="user.">帳號權限管理 (user.*)</option>
              <option value="auth.">登入與個人密碼 (auth.*)</option>
              <option value="conversation.">客服接管與回覆 (conversation.*)</option>
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-500">開始日期</label>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-teal-600"
            />
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-slate-500">結束日期</label>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-teal-600"
            />
          </div>
        </div>
      </div>

      {/* Audit Log Entries */}
      <div className="space-y-3">
        {logs.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
            目前篩選條件下沒有任何稽核日誌紀錄
          </div>
        ) : (
          logs.map((log) => {
            const hasDiff = Boolean(log.before_data || log.after_data)
            const changedKeys = hasDiff ? getChangedKeys(log.before_data, log.after_data) : []
            const isOpen = Boolean(expandedIds[log.id])
            const label = ACTION_LABELS[log.action] || log.action

            return (
              <div
                key={log.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-slate-300"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-bold text-teal-800 ring-1 ring-teal-200">
                        <History className="h-3 w-3" />
                        {label}
                      </span>
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700">
                        {log.username}
                      </span>
                      {log.target && (
                        <span className="font-mono text-[11px] text-slate-400">{log.target}</span>
                      )}
                    </div>
                    <div className="text-sm font-medium text-slate-800">{log.detail}</div>
                    {hasDiff && changedKeys.length > 0 && !isOpen && (
                      <div className="flex flex-wrap items-center gap-1 pt-0.5">
                        <span className="text-[11px] text-slate-400">變動欄位：</span>
                        {changedKeys.slice(0, 6).map((k) => (
                          <span
                            key={k}
                            className="rounded bg-amber-50 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-800 ring-1 ring-amber-200/70"
                          >
                            {k}
                          </span>
                        ))}
                        {changedKeys.length > 6 && (
                          <span className="text-[10px] text-slate-400">+{changedKeys.length - 6} 項</span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end">
                    <span className="text-[11px] text-slate-400">
                      {new Date(log.created_at).toLocaleString('zh-TW')}
                    </span>
                    {hasDiff && (
                      <button
                        type="button"
                        onClick={() => toggleExpand(log.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50/70 px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                      >
                        {isOpen ? (
                          <>
                            收合對照 <ChevronUp className="h-3.5 w-3.5" />
                          </>
                        ) : (
                          <>
                            變更前／後對照 <ChevronDown className="h-3.5 w-3.5" />
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>

                {hasDiff && isOpen && <DiffComparison before={log.before_data} after={log.after_data} />}
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
