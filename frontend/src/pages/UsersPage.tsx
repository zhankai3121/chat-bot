import React, { useEffect, useState } from 'react'
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserX,
  X,
} from 'lucide-react'
import { apiRequest } from '../api/client'
import { RoleBadge } from '../components/StatusBadge'
import type { User, UserRole } from '../types'

function generateStrongPassword(length = 14): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*'
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => chars[b % chars.length]).join('')
}

export function UsersPage() {
  const [users, setUsers] = useState<User[]>([])
  const [showCreate, setShowCreate] = useState(false)
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [role, setRole] = useState<UserRole>('agent')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [toast, setToast] = useState('')

  // Edit / Reset password modal state
  const [editTarget, setEditTarget] = useState<User | null>(null)
  const [editName, setEditName] = useState('')
  const [editRole, setEditRole] = useState<UserRole>('agent')
  const [resetPassword, setResetPassword] = useState('')
  const [editError, setEditError] = useState('')

  const load = async () => {
    const u = await apiRequest<User[]>('/api/auth/users')
    setUsers(u)
  }

  useEffect(() => {
    load()
  }, [])

  const showNotice = (msg: string) => {
    setToast(msg)
    setTimeout(() => setToast(''), 3500)
  }

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    try {
      await apiRequest('/api/auth/users', {
        method: 'POST',
        body: JSON.stringify({ username, display_name: displayName, role, password }),
      })
      setShowCreate(false)
      setUsername('')
      setDisplayName('')
      setPassword('')
      await load()
      showNotice('已建立新操作人員帳號！')
    } catch (err) {
      setError(err instanceof Error ? err.message : '建立失敗')
    }
  }

  const openEdit = (u: User) => {
    setEditTarget(u)
    setEditName(u.display_name)
    setEditRole(u.role)
    setResetPassword('')
    setEditError('')
  }

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editTarget) return
    setEditError('')
    if (resetPassword && resetPassword.length < 8) {
      setEditError('重設的新密碼長度至少需要 8 碼')
      return
    }
    try {
      await apiRequest(`/api/auth/users/${editTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          display_name: editName.trim(),
          role: editRole,
          ...(resetPassword ? { password: resetPassword } : {}),
        }),
      })
      const msg = resetPassword
        ? `已更新「${editTarget.username}」資料並重設密碼！`
        : `已更新「${editTarget.username}」帳號資料！`
      setEditTarget(null)
      await load()
      showNotice(msg)
    } catch (err) {
      setEditError(err instanceof Error ? err.message : '更新失敗')
    }
  }

  const toggleActive = async (u: User) => {
    try {
      await apiRequest(`/api/auth/users/${u.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !u.is_active }),
      })
      await load()
      showNotice(`已${u.is_active ? '停用' : '恢復啟用'}帳號 ${u.username}`)
    } catch (err) {
      window.alert(err instanceof Error ? err.message : '操作失敗')
    }
  }

  const copyText = async (txt: string) => {
    try {
      await navigator.clipboard.writeText(txt)
      showNotice('已複製密碼到剪貼簿')
    } catch {
      // ignore clipboard permission errors
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 sm:space-y-6 sm:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg font-bold text-slate-900 sm:text-xl">帳號權限管理（RBAC）</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            系統關閉公開註冊；僅由管理員新增帳號、調整角色、重設密碼與停權（所有操作詳見左側「安全稽核日誌」）
          </p>
        </div>
        <button
          onClick={() => {
            setPassword(generateStrongPassword())
            setError('')
            setShowCreate(true)
          }}
          className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-teal-700 sm:w-auto sm:py-2"
        >
          <Plus className="h-4 w-4" />
          新增操作人員帳號
        </button>
      </div>

      {toast && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {toast}
        </div>
      )}

      {/* Users List: Responsive Cards on Mobile + Table on Desktop */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3.5 sm:px-5">
          <ShieldCheck className="h-4 w-4 text-teal-600" />
          <h2 className="text-sm font-bold text-slate-900">已授權操作人員列表</h2>
        </div>

        {/* Mobile Card View */}
        <div className="divide-y divide-slate-100 md:hidden">
          {users.map((u) => (
            <div key={u.id} className="space-y-2.5 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-sm font-bold text-slate-900">{u.display_name}</div>
                  <div className="mt-0.5 font-mono text-xs text-slate-500">帳號：{u.username}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  <RoleBadge role={u.role} />
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                      u.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                    }`}
                  >
                    {u.is_active ? '啟用' : '停用'}
                  </span>
                </div>
              </div>
              <div className="text-[11px] text-slate-400">
                最後登入：{u.last_login_at ? new Date(u.last_login_at).toLocaleString('zh-TW') : '尚未登入'}
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => openEdit(u)}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-xl border border-teal-200 bg-teal-50 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  編輯 / 重設密碼
                </button>
                <button
                  onClick={() => toggleActive(u)}
                  className={`inline-flex items-center justify-center gap-1 rounded-xl px-3.5 py-2 text-xs font-semibold ${
                    u.is_active ? 'bg-rose-50 text-rose-700' : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  {u.is_active ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                  {u.is_active ? '停用' : '啟用'}
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Table View */}
        <div className="hidden overflow-x-auto md:block">
          <table className="min-w-full text-left text-sm">
            <thead className="bg-slate-50 text-slate-600">
              <tr className="border-b border-slate-100">
                <th className="px-5 py-3 font-semibold">帳號</th>
                <th className="px-5 py-3 font-semibold">顯示名稱</th>
                <th className="px-5 py-3 font-semibold">權限角色</th>
                <th className="px-5 py-3 font-semibold">狀態</th>
                <th className="px-5 py-3 font-semibold">最後登入</th>
                <th className="px-5 py-3 text-right font-semibold">管理</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {users.map((u) => (
                <tr key={u.id} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3 font-mono font-semibold text-slate-800">{u.username}</td>
                  <td className="px-5 py-3 font-medium text-slate-800">{u.display_name}</td>
                  <td className="px-5 py-3">
                    <RoleBadge role={u.role} />
                  </td>
                  <td className="px-5 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                        u.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      {u.is_active ? '啟用中' : '已停用'}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-slate-500">
                    {u.last_login_at ? new Date(u.last_login_at).toLocaleString('zh-TW') : '尚未登入'}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        onClick={() => openEdit(u)}
                        className="inline-flex items-center gap-1 rounded-lg bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800 hover:bg-teal-100"
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        編輯 / 重設密碼
                      </button>
                      <button
                        onClick={() => toggleActive(u)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                          u.is_active
                            ? 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                            : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        }`}
                      >
                        {u.is_active ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                        {u.is_active ? '停用' : '啟用'}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Create User Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form onSubmit={handleCreate} className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-xl sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">新增診所後台帳號</h3>
              <button type="button" onClick={() => setShowCreate(false)} className="text-slate-400">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">登入帳號 *</label>
                <input
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="例如：nurse_lin"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">人員顯示名稱 *</label>
                <input
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="例如：林護理師（晚班櫃檯）"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">授權角色 *</label>
                <select
                  value={role}
                  onChange={(e) => setRole(e.target.value as UserRole)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="agent">櫃檯客服 (agent) — 即時回覆與確認預約</option>
                  <option value="editor">行政維護 (editor) — 修改資料表與知識庫</option>
                  <option value="admin">系統管理員 (admin) — 完整權限</option>
                </select>
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-600">初始密碼（至少 8 碼）*</label>
                  <button
                    type="button"
                    onClick={() => setPassword(generateStrongPassword())}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline"
                  >
                    <RefreshCw className="h-3 w-3" />
                    隨機產生
                  </button>
                </div>
                <div className="flex gap-2">
                  <input
                    required
                    minLength={8}
                    type="text"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="flex-1 rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => copyText(password)}
                    className="rounded-xl border border-slate-200 px-3 text-slate-600 hover:bg-slate-50"
                    title="複製密碼"
                  >
                    <Copy className="h-4 w-4" />
                  </button>
                </div>
              </div>
              {error && <div className="text-xs font-semibold text-rose-600">{error}</div>}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
              >
                取消
              </button>
              <button
                type="submit"
                className="rounded-xl bg-teal-600 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
              >
                建立帳號
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit User & Reset Password Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form onSubmit={handleSaveEdit} className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-xl sm:p-6">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">編輯帳號與重設密碼</h3>
                <div className="font-mono text-xs text-slate-500">帳號：{editTarget.username}</div>
              </div>
              <button type="button" onClick={() => setEditTarget(null)} className="text-slate-400">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">顯示名稱 *</label>
                <input
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">授權角色 *</label>
                <select
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value as UserRole)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                >
                  <option value="agent">櫃檯客服 (agent)</option>
                  <option value="editor">行政維護 (editor)</option>
                  <option value="admin">系統管理員 (admin)</option>
                </select>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3.5">
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-xs font-bold text-amber-900">重設新密碼（留空代表不變更）</label>
                  <button
                    type="button"
                    onClick={() => setResetPassword(generateStrongPassword())}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-700 hover:underline"
                  >
                    <RefreshCw className="h-3 w-3" />
                    產生高強度密碼
                  </button>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={resetPassword}
                    onChange={(e) => setResetPassword(e.target.value)}
                    placeholder="輸入至少 8 碼新密碼或點右上自動產生"
                    className="flex-1 rounded-xl border border-amber-300 bg-white px-3 py-2 font-mono text-xs"
                  />
                  {resetPassword && (
                    <button
                      type="button"
                      onClick={() => copyText(resetPassword)}
                      className="rounded-xl border border-amber-300 bg-white px-3 text-slate-600 hover:bg-amber-50"
                      title="複製密碼"
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
              {editError && <div className="text-xs font-semibold text-rose-600">{editError}</div>}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
              >
                取消
              </button>
              <button
                type="submit"
                className="rounded-xl bg-teal-600 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
              >
                儲存變更
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
