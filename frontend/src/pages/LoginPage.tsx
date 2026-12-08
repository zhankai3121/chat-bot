import React, { useState } from 'react'
import { Bot, Lock, ShieldAlert } from 'lucide-react'
import { useAuth } from '../context/AuthContext'

export function LoginPage() {
  const { login } = useAuth()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      await login(username, password)
    } catch (err) {
      setError(err instanceof Error ? err.message : '登入失敗')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-slate-100 via-teal-50/40 to-slate-100 px-4 py-10">
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-xl shadow-slate-200/50">
        <div className="bg-teal-700 px-7 py-6 text-white">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15 backdrop-blur">
              <Bot className="h-6 w-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">DentFlow AI</h1>
              <p className="text-xs text-teal-100">牙醫診所智能客服與預約中台</p>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2 rounded-lg bg-teal-800/60 px-3 py-2 text-xs text-teal-50">
            <Lock className="h-3.5 w-3.5 shrink-0" />
            <span>本系統不開放公開註冊，僅限診所授權操作人員登入使用</span>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-7 py-6">
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-600">操作人員帳號</label>
            <input
              type="text"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20"
              placeholder="請輸入授權帳號"
              required
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-600">登入密碼</label>
            <input
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none transition focus:border-teal-600 focus:ring-2 focus:ring-teal-500/20"
              placeholder="請輸入密碼"
              required
            />
          </div>

          {error && (
            <div className="flex items-center gap-2 rounded-xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 ring-1 ring-rose-200">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-teal-600 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-teal-700 disabled:opacity-60"
          >
            {submitting ? '驗證身分中...' : '登入診所後台'}
          </button>

          <p className="pt-2 text-center text-[11px] text-slate-400">
            所有登入與操作皆受稽核日誌監控；連續登入失敗 5 次將自動暫時鎖定。
          </p>
        </form>
      </div>
    </div>
  )
}
