import React, { useEffect, useState } from 'react'
import { BookOpen, Edit3, Plus, Trash2, Upload, X } from 'lucide-react'
import { apiRequest } from '../api/client'
import { useAuth } from '../context/AuthContext'
import type { KnowledgeDoc } from '../types'

interface KnowledgePageProps {
  onStatsChanged: () => void
}

export function KnowledgePage({ onStatsChanged }: KnowledgePageProps) {
  const { user } = useAuth()
  const canEdit = user?.role === 'admin' || user?.role === 'editor'
  const [docs, setDocs] = useState<KnowledgeDoc[]>([])
  const [editingDoc, setEditingDoc] = useState<KnowledgeDoc | null>(null)
  const [showModal, setShowModal] = useState(false)
  const [title, setTitle] = useState('')
  const [category, setCategory] = useState('術後衛教')
  const [content, setContent] = useState('')
  const [notice, setNotice] = useState('')

  const load = async () => {
    const data = await apiRequest<KnowledgeDoc[]>('/api/knowledge')
    setDocs(data)
  }

  useEffect(() => {
    load()
  }, [])

  const openCreate = () => {
    setEditingDoc(null)
    setTitle('')
    setCategory('術後衛教')
    setContent('')
    setShowModal(true)
  }

  const openEdit = (doc: KnowledgeDoc) => {
    setEditingDoc(doc)
    setTitle(doc.title)
    setCategory(doc.category)
    setContent(doc.content)
    setShowModal(true)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (editingDoc) {
      await apiRequest(`/api/knowledge/${editingDoc.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title, category, content }),
      })
    } else {
      await apiRequest('/api/knowledge', {
        method: 'POST',
        body: JSON.stringify({ title, category, content, is_enabled: true }),
      })
    }
    setShowModal(false)
    await load()
    onStatsChanged()
    setNotice('已儲存衛教文件，AI 即時生效！')
    setTimeout(() => setNotice(''), 3000)
  }

  const handleToggle = async (doc: KnowledgeDoc) => {
    await apiRequest(`/api/knowledge/${doc.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_enabled: !doc.is_enabled }),
    })
    await load()
    onStatsChanged()
  }

  const handleDelete = async (doc: KnowledgeDoc) => {
    if (!window.confirm(`確定要刪除「${doc.title}」嗎？`)) return
    await apiRequest(`/api/knowledge/${doc.id}`, { method: 'DELETE' })
    await load()
    onStatsChanged()
  }

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    const fd = new FormData()
    fd.append('file', file)
    fd.append('category', '上傳衛教文件')
    await apiRequest('/api/knowledge/upload', { method: 'POST', body: fd })
    e.target.value = ''
    await load()
    onStatsChanged()
    setNotice(`已匯入「${file.name}」`)
    setTimeout(() => setNotice(''), 3000)
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 sm:space-y-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">牙醫衛教知識庫</h1>
          <p className="mt-0.5 text-xs text-slate-500">
            管理術後照護、兒童塗氟、矯正與診所衛教指南，供 AI 檢索引用（不編造未經審核的醫療建議）
          </p>
        </div>
        {canEdit && (
          <div className="flex items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50">
              <Upload className="h-3.5 w-3.5" />
              匯入 .txt / .md
              <input type="file" accept=".txt,.md" onChange={handleFileUpload} className="hidden" />
            </label>
            <button
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
            >
              <Plus className="h-3.5 w-3.5" />
              新增知識文件
            </button>
          </div>
        )}
      </div>

      {notice && (
        <div className="rounded-xl bg-teal-50 px-4 py-2.5 text-xs font-semibold text-teal-800 ring-1 ring-teal-200">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4">
        {docs.map((doc) => (
          <div
            key={doc.id}
            className={`rounded-2xl border bg-white p-5 transition ${
              doc.is_enabled ? 'border-slate-200' : 'border-slate-200/70 opacity-60'
            }`}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
                  <BookOpen className="h-4 w-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold text-slate-900">{doc.title}</h3>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                      {doc.category}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400">
                    更新時間：{new Date(doc.updated_at).toLocaleString('zh-TW')}
                  </div>
                </div>
              </div>

              {canEdit && (
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleToggle(doc)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${
                      doc.is_enabled
                        ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                        : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                    }`}
                  >
                    {doc.is_enabled ? '已啟用' : '已停用'}
                  </button>
                  <button
                    onClick={() => openEdit(doc)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-teal-700"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  <button
                    onClick={() => handleDelete(doc)}
                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>
            <p className="mt-3 whitespace-pre-wrap rounded-xl bg-slate-50 p-4 text-sm leading-7 text-slate-700">
              {doc.content}
            </p>
          </div>
        ))}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form onSubmit={handleSave} className="w-full max-w-xl rounded-2xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingDoc ? '編輯知識文件' : '新增知識文件'}
              </h3>
              <button type="button" onClick={() => setShowModal(false)} className="text-slate-400">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">文件標題 *</label>
                <input
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">分類</label>
                <input
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">衛教或規範內容 *</label>
                <textarea
                  required
                  rows={8}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm leading-relaxed"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
              >
                取消
              </button>
              <button
                type="submit"
                className="rounded-xl bg-teal-600 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
              >
                儲存文件
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
