import React, { useEffect, useMemo, useState } from 'react'
import {
  Check,
  Download,
  Edit3,
  Plus,
  Search,
  Sparkles,
  Table2,
  Trash2,
  X,
} from 'lucide-react'
import { apiRequest, getToken } from '../api/client'
import { useAuth } from '../context/AuthContext'
import type { ColumnDef, DynamicRow, DynamicTable } from '../types'

interface TablesPageProps {
  wsTick: number
  onStatsChanged: () => void
}

export function TablesPage({ wsTick, onStatsChanged }: TablesPageProps) {
  const { user } = useAuth()
  const [tables, setTables] = useState<DynamicTable[]>([])
  const [activeTableId, setActiveTableId] = useState<number | null>(null)
  const [rows, setRows] = useState<DynamicRow[]>([])
  const [search, setSearch] = useState('')
  const [editingRowId, setEditingRowId] = useState<number | null>(null)
  const [editDraft, setEditDraft] = useState<Record<string, string>>({})
  const [showNewRowModal, setShowNewRowModal] = useState(false)
  const [newRowDraft, setNewRowDraft] = useState<Record<string, string>>({})
  const [showNewTableModal, setShowNewTableModal] = useState(false)
  const [newTableName, setNewTableName] = useState('')
  const [newTableSlug, setNewTableSlug] = useState('')
  const [newTableDesc, setNewTableDesc] = useState('')
  const [newTableColsText, setNewTableColsText] = useState('名稱, 說明, 狀態')
  const [notice, setNotice] = useState('')

  const activeTable = useMemo(
    () => tables.find((t) => t.id === activeTableId) || null,
    [tables, activeTableId],
  )

  const canEditRows = useMemo(() => {
    if (!user || !activeTable) return false
    if (user.role === 'admin' || user.role === 'editor') return true
    if (user.role === 'agent' && activeTable.slug === 'appointments') return true
    return false
  }, [user, activeTable])

  const loadTables = async () => {
    const data = await apiRequest<DynamicTable[]>('/api/tables')
    setTables(data)
    if (!activeTableId && data.length > 0) {
      setActiveTableId(data[0].id)
    }
  }

  const loadRows = async (tableId: number) => {
    const data = await apiRequest<DynamicRow[]>(`/api/tables/${tableId}/rows`)
    setRows(data)
  }

  useEffect(() => {
    loadTables()
  }, [wsTick])

  useEffect(() => {
    if (activeTableId) {
      loadRows(activeTableId)
      setEditingRowId(null)
    }
  }, [activeTableId, wsTick])

  const flash = (msg: string) => {
    setNotice(msg)
    setTimeout(() => setNotice(''), 3000)
  }

  const filteredRows = useMemo(() => {
    if (!search.trim()) return rows
    const q = search.toLowerCase()
    return rows.filter((r) =>
      Object.values(r.data || {}).some((v) => String(v || '').toLowerCase().includes(q)),
    )
  }, [rows, search])

  const startEdit = (row: DynamicRow) => {
    setEditingRowId(row.id)
    setEditDraft({ ...(row.data || {}) })
  }

  const saveEdit = async () => {
    if (!activeTable || editingRowId === null) return
    await apiRequest(`/api/tables/${activeTable.id}/rows/${editingRowId}`, {
      method: 'PUT',
      body: JSON.stringify({ data: editDraft }),
    })
    setEditingRowId(null)
    await loadRows(activeTable.id)
    onStatsChanged()
    flash('已儲存變更！AI 下一秒將直接讀取最新資料。')
  }

  const handleDeleteRow = async (rowId: number) => {
    if (!activeTable || !window.confirm('確定要刪除這筆資料嗎？')) return
    await apiRequest(`/api/tables/${activeTable.id}/rows/${rowId}`, { method: 'DELETE' })
    await loadRows(activeTable.id)
    await loadTables()
    onStatsChanged()
    flash('已刪除資料列')
  }

  const handleOpenNewRow = () => {
    if (!activeTable) return
    const init: Record<string, string> = {}
    for (const col of activeTable.columns_schema) {
      init[col.key] = col.type === 'select' && col.options?.length ? col.options[0] : ''
    }
    setNewRowDraft(init)
    setShowNewRowModal(true)
  }

  const handleCreateRow = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!activeTable) return
    await apiRequest(`/api/tables/${activeTable.id}/rows`, {
      method: 'POST',
      body: JSON.stringify({ data: newRowDraft }),
    })
    setShowNewRowModal(false)
    await loadRows(activeTable.id)
    await loadTables()
    onStatsChanged()
    flash('已新增資料列，AI 即時生效！')
  }

  const handleCreateTable = async (e: React.FormEvent) => {
    e.preventDefault()
    const labels = newTableColsText
      .split(/[,，\n]/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (labels.length === 0) return
    const cols: ColumnDef[] = labels.map((label, idx) => ({
      key: `col_${idx + 1}`,
      label,
      type: 'text',
      required: idx === 0,
    }))
    const created = await apiRequest<DynamicTable>('/api/tables', {
      method: 'POST',
      body: JSON.stringify({
        slug: newTableSlug.trim().toLowerCase(),
        name: newTableName.trim(),
        description: newTableDesc.trim(),
        columns_schema: cols,
        ai_readable: true,
      }),
    })
    setShowNewTableModal(false)
    setNewTableName('')
    setNewTableSlug('')
    setNewTableDesc('')
    await loadTables()
    setActiveTableId(created.id)
    onStatsChanged()
    flash(`已建立新資料表「${created.name}」`)
  }

  const toggleTableAiReadable = async () => {
    if (!activeTable || user?.role !== 'admin' || activeTable.slug === 'appointments') return
    try {
      await apiRequest(`/api/tables/${activeTable.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ ai_readable: !activeTable.ai_readable }),
      })
      await loadTables()
      flash(
        !activeTable.ai_readable
          ? `已開放 AI 讀取「${activeTable.name}」`
          : `已關閉 AI 讀取「${activeTable.name}」（僅內部後台檢視）`,
      )
    } catch (err) {
      window.alert(err instanceof Error ? err.message : '更新失敗')
    }
  }

  const handleExportCsv = async () => {
    if (!activeTable) return
    const res = await fetch(`/api/tables/${activeTable.id}/export-csv`, {
      headers: { Authorization: `Bearer ${getToken() || ''}` },
    })
    const blob = await res.blob()
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${activeTable.slug}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-slate-50">
      {/* Header & Table Tabs */}
      <div className="border-b border-slate-200 bg-white px-4 pt-4 sm:px-6 sm:pt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold text-slate-900">可視化資料表（即時同步 AI）</h1>
            <p className="mt-0.5 text-xs text-slate-500">
              行政與櫃檯可直接像編輯 Excel 一樣修改醫師班表、療程說明、FAQ 與確認預約狀態
            </p>
          </div>
          {user?.role === 'admin' && (
            <button
              onClick={() => setShowNewTableModal(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100"
            >
              <Plus className="h-4 w-4" />
              新增自訂資料表
            </button>
          )}
        </div>

        <div className="mt-4 flex gap-1 overflow-x-auto">
          {tables.map((t) => {
            const active = t.id === activeTableId
            return (
              <button
                key={t.id}
                onClick={() => setActiveTableId(t.id)}
                className={`inline-flex shrink-0 items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
                  active
                    ? 'border-teal-600 text-teal-700'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                <Table2 className="h-4 w-4" />
                {t.name}
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600">
                  {t.row_count}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Table Toolbar & Spreadsheet Grid */}
      {activeTable && (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-4 sm:p-6">
          <div className="mb-3 flex flex-col gap-3 sm:mb-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜尋表格內容..."
                  className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-teal-500"
                />
              </div>
              {activeTable.slug === 'appointments' ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
                  🔒 個資保護：AI 僅可寫入不可讀
                </span>
              ) : user?.role === 'admin' ? (
                <button
                  type="button"
                  onClick={toggleTableAiReadable}
                  title="管理員可點擊切換是否開放 AI 讀取此資料表"
                  className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold ring-1 transition ${
                    activeTable.ai_readable
                      ? 'bg-emerald-50 text-emerald-700 ring-emerald-200 hover:bg-emerald-100'
                      : 'bg-slate-100 text-slate-600 ring-slate-200 hover:bg-slate-200'
                  }`}
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {activeTable.ai_readable ? 'AI 即時讀取中（點擊關閉）' : '已關閉 AI 讀取（點擊開啟）'}
                </button>
              ) : activeTable.ai_readable ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-emerald-200">
                  <Sparkles className="h-3.5 w-3.5" />
                  AI 即時讀取中
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 ring-1 ring-slate-200">
                  僅內部檢視（AI 不可讀）
                </span>
              )}
              {notice && (
                <span className="rounded-lg bg-teal-700 px-3 py-1 text-xs font-semibold text-white">
                  {notice}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" />
                匯出 CSV
              </button>
              {canEditRows && (
                <button
                  onClick={handleOpenNewRow}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                >
                  <Plus className="h-3.5 w-3.5" />
                  新增一列
                </button>
              )}
            </div>
          </div>

          <div className="mb-3 text-xs text-slate-500">
            {activeTable.description}
            {!canEditRows && (
              <span className="ml-2 font-semibold text-amber-700">
                （目前角色為檢視模式，僅可修改「預約與回電登記表」）
              </span>
            )}
          </div>

          <div className="flex-1 overflow-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="min-w-full border-collapse text-left text-sm">
              <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600">
                <tr className="border-b border-slate-200">
                  <th className="w-12 px-3 py-3.5 text-center font-semibold">#</th>
                  {activeTable.columns_schema.map((col) => (
                    <th key={col.key} className="min-w-[150px] whitespace-nowrap px-4 py-3.5 font-semibold">
                      {col.label}
                    </th>
                  ))}
                  {canEditRows && <th className="w-28 whitespace-nowrap px-4 py-3.5 text-right font-semibold">操作</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredRows.length === 0 ? (
                  <tr>
                    <td
                      colSpan={activeTable.columns_schema.length + (canEditRows ? 2 : 1)}
                      className="px-4 py-10 text-center text-slate-400"
                    >
                      目前沒有符合的資料列
                    </td>
                  </tr>
                ) : (
                  filteredRows.map((row, idx) => {
                    const isEditing = editingRowId === row.id
                    return (
                      <tr key={row.id} className={isEditing ? 'bg-teal-50/50' : 'hover:bg-slate-50/80'}>
                        <td className="px-3 py-3 text-center font-mono text-slate-400">{idx + 1}</td>
                        {activeTable.columns_schema.map((col) => {
                          const val = isEditing ? editDraft[col.key] ?? '' : row.data?.[col.key] ?? ''
                          return (
                            <td key={col.key} className="max-w-xs px-4 py-2.5 align-top">
                              {isEditing ? (
                                col.type === 'select' && col.options ? (
                                  <select
                                    value={val}
                                    onChange={(e) => setEditDraft({ ...editDraft, [col.key]: e.target.value })}
                                    className="w-full rounded-lg border border-teal-400 bg-white px-2 py-1.5 text-xs outline-none"
                                  >
                                    {col.options.map((opt) => (
                                      <option key={opt} value={opt}>
                                        {opt}
                                      </option>
                                    ))}
                                  </select>
                                ) : col.type === 'textarea' ? (
                                  <textarea
                                    rows={3}
                                    value={val}
                                    onChange={(e) => setEditDraft({ ...editDraft, [col.key]: e.target.value })}
                                    className="w-full rounded-lg border border-teal-400 bg-white px-2 py-1.5 text-xs outline-none"
                                  />
                                ) : (
                                  <input
                                    type="text"
                                    value={val}
                                    onChange={(e) => setEditDraft({ ...editDraft, [col.key]: e.target.value })}
                                    className="w-full rounded-lg border border-teal-400 bg-white px-2 py-1.5 text-xs outline-none"
                                  />
                                )
                              ) : col.key === 'confirm_status' || col.key === 'status' ? (
                                <span
                                  className={`inline-block whitespace-nowrap rounded-full px-3 py-0.5 text-xs font-semibold ${
                                    val.includes('待') || val.includes('休診')
                                      ? 'bg-amber-100 text-amber-800'
                                      : val.includes('取消')
                                        ? 'bg-slate-100 text-slate-500'
                                        : 'bg-emerald-100 text-emerald-700'
                                  }`}
                                >
                                  {val || '-'}
                                </span>
                              ) : (
                                <div className="whitespace-pre-wrap leading-relaxed text-slate-800">{val || '-'}</div>
                              )}
                            </td>
                          )
                        })}
                        {canEditRows && (
                          <td className="px-4 py-2.5 text-right align-top">
                            {isEditing ? (
                              <div className="inline-flex gap-1">
                                <button
                                  onClick={saveEdit}
                                  className="rounded-lg bg-teal-600 p-1.5 text-white hover:bg-teal-700"
                                  title="儲存"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  onClick={() => setEditingRowId(null)}
                                  className="rounded-lg bg-slate-200 p-1.5 text-slate-600 hover:bg-slate-300"
                                  title="取消"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            ) : (
                              <div className="inline-flex gap-1">
                                <button
                                  onClick={() => startEdit(row)}
                                  className="rounded-lg p-1.5 text-slate-500 hover:bg-teal-50 hover:text-teal-700"
                                  title="編輯此列"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                {(user?.role === 'admin' || user?.role === 'editor') && (
                                  <button
                                    onClick={() => handleDeleteRow(row.id)}
                                    className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                    title="刪除"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        )}
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* New Row Modal */}
      {showNewRowModal && activeTable && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleCreateRow}
            className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl"
          >
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">新增資料列 — {activeTable.name}</h3>
              <button type="button" onClick={() => setShowNewRowModal(false)} className="text-slate-400 hover:text-slate-700">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
              {activeTable.columns_schema.map((col) => (
                <div key={col.key}>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    {col.label} {col.required && <span className="text-rose-500">*</span>}
                  </label>
                  {col.type === 'select' && col.options ? (
                    <select
                      value={newRowDraft[col.key] || ''}
                      onChange={(e) => setNewRowDraft({ ...newRowDraft, [col.key]: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    >
                      {col.options.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                    </select>
                  ) : col.type === 'textarea' ? (
                    <textarea
                      rows={3}
                      required={col.required}
                      value={newRowDraft[col.key] || ''}
                      onChange={(e) => setNewRowDraft({ ...newRowDraft, [col.key]: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  ) : (
                    <input
                      type="text"
                      required={col.required}
                      value={newRowDraft[col.key] || ''}
                      onChange={(e) => setNewRowDraft({ ...newRowDraft, [col.key]: e.target.value })}
                      className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                    />
                  )}
                </div>
              ))}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewRowModal(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
              >
                取消
              </button>
              <button
                type="submit"
                className="rounded-xl bg-teal-600 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
              >
                儲存並同步 AI
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Custom Table Modal (Admin) */}
      {showNewTableModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form onSubmit={handleCreateTable} className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">新增自訂資料表</h3>
              <button type="button" onClick={() => setShowNewTableModal(false)} className="text-slate-400">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">資料表名稱 *</label>
                <input
                  required
                  value={newTableName}
                  onChange={(e) => setNewTableName(e.target.value)}
                  placeholder="例如：特約廠商優惠表"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">英文代碼 (slug) *</label>
                <input
                  required
                  pattern="[a-z0-9_]+"
                  value={newTableSlug}
                  onChange={(e) => setNewTableSlug(e.target.value)}
                  placeholder="例如：partner_discounts"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">用途說明</label>
                <input
                  value={newTableDesc}
                  onChange={(e) => setNewTableDesc(e.target.value)}
                  placeholder="讓 AI 回答特約公司掛號費折扣"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">欄位名稱（以逗號分隔）*</label>
                <input
                  required
                  value={newTableColsText}
                  onChange={(e) => setNewTableColsText(e.target.value)}
                  placeholder="公司名稱, 優惠內容, 驗證方式"
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewTableModal(false)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
              >
                取消
              </button>
              <button
                type="submit"
                className="rounded-xl bg-teal-600 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-700"
              >
                建立資料表
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
