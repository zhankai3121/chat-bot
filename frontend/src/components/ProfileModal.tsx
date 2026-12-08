import React, { useState } from 'react'
import { CheckCircle2, Eye, EyeOff, KeyRound, ShieldAlert, UserPen, X } from 'lucide-react'
import { apiRequest } from '../api/client'
import { useAuth } from '../context/AuthContext'
import { RoleBadge } from './StatusBadge'

interface ProfileModalProps {
  onClose: () => void
}

export function ProfileModal({ onClose }: ProfileModalProps) {
  const { user, refreshUser } = useAuth()
  const [displayName, setDisplayName] = useState(user?.display_name || '')
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [profileMsg, setProfileMsg] = useState('')
  const [pwMsg, setPwMsg] = useState('')
  const [pwErr, setPwErr] = useState('')
  const [savingProfile, setSavingProfile] = useState(false)
  const [savingPw, setSavingPw] = useState(false)

  if (!user) return null

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!displayName.trim()) return
    setSavingProfile(true)
    setProfileMsg('')
    try {
      await apiRequest('/api/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({ display_name: displayName.trim() }),
      })
      await refreshUser()
      setProfileMsg('已更新個人顯示名稱！')
    } finally {
      setSavingProfile(false)
    }
  }

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setPwErr('')
    setPwMsg('')
    if (newPassword.length < 8) {
      setPwErr('新密碼長度至少需要 8 碼')
      return
    }
    if (newPassword !== confirmPassword) {
      setPwErr('兩次輸入的新密碼不一致')
      return
    }
    setSavingPw(true)
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPwMsg('密碼已安全更新！下次登入請使用新密碼。')
    } catch (err) {
      setPwErr(err instanceof Error ? err.message : '變更密碼失敗')
    } finally {
      setSavingPw(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div className="flex items-center gap-2">
            <UserPen className="h-5 w-5 text-teal-600" />
            <div>
              <h3 className="text-base font-bold text-slate-900">個人帳號與密碼設定</h3>
              <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                <span className="font-mono">{user.username}</span>
                <RoleBadge role={user.role} />
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-6 p-5">
          {/* Section 1: Display Name */}
          <form onSubmit={handleSaveProfile} className="space-y-3">
            <div className="text-xs font-bold text-slate-700">1. 自訂顯示名稱（顯示於客服回覆與稽核紀錄）</div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm outline-none focus:border-teal-600"
                placeholder="例如：林護理師（早班櫃檯）"
              />
              <button
                type="submit"
                disabled={savingProfile}
                className="rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {savingProfile ? '儲存中...' : '儲存名稱'}
              </button>
            </div>
            {profileMsg && (
              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" />
                {profileMsg}
              </div>
            )}
          </form>

          {/* Section 2: Change Password */}
          <form onSubmit={handleChangePassword} className="space-y-3 border-t border-slate-100 pt-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <KeyRound className="h-3.5 w-3.5 text-teal-600" />
                2. 變更登入密碼（至少 8 碼）
              </div>
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-teal-700"
              >
                {showPw ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {showPw ? '隱藏' : '顯示'}
              </button>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">目前密碼 *</label>
              <input
                required
                type={showPw ? 'text' : 'password'}
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">新密碼（至少 8 碼）*</label>
              <input
                required
                minLength={8}
                type={showPw ? 'text' : 'password'}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-600">再次確認新密碼 *</label>
              <input
                required
                minLength={8}
                type={showPw ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2 text-sm outline-none focus:border-teal-600"
              />
            </div>

            {pwErr && (
              <div className="flex items-center gap-1.5 rounded-xl bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700 ring-1 ring-rose-200">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                {pwErr}
              </div>
            )}
            {pwMsg && (
              <div className="flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                {pwMsg}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                關閉
              </button>
              <button
                type="submit"
                disabled={savingPw}
                className="rounded-xl bg-teal-600 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
              >
                {savingPw ? '更新中...' : '確認變更密碼'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}
