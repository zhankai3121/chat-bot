import React, { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  CheckCircle2,
  HandMetal,
  RefreshCw,
  Send,
  UserRound,
} from 'lucide-react'
import { apiRequest } from '../api/client'
import { ChannelBadge, ConversationStatusBadge } from '../components/StatusBadge'
import type { Conversation, ConversationDetail } from '../types'

interface InboxPageProps {
  wsTick: number
  onStatsChanged: () => void
}

const CANNED_REPLIES = [
  '您好，我是沐晴牙醫櫃檯護理師，已看到您的訊息，請問目前哪一顆牙齒不舒服呢？',
  '您好，已幫您核對醫師門診空檔並完成掛號！看診當天請攜帶健保卡，提前 10 分鐘報到喔。',
  '您好，拔牙後若有滲血請先咬緊無菌紗布 40-60 分鐘勿吐口水；若持續大量鮮血請立刻致電 02-2771-8899，我們優先幫您安排回診檢查！',
  '好的沒問題，已幫您調整預約時間，請問還有其他需要協助的地方嗎？',
]

export function InboxPage({ wsTick, onStatsChanged }: InboxPageProps) {
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [mobileShowChat, setMobileShowChat] = useState(false)
  const [detail, setDetail] = useState<ConversationDetail | null>(null)
  const [replyText, setReplyText] = useState('')
  const [sending, setSending] = useState(false)
  const bottomRef = useRef<HTMLDivElement>(null)

  const loadList = async () => {
    const query = statusFilter === 'all' ? '' : `?status=${statusFilter}`
    const data = await apiRequest<Conversation[]>(`/api/conversations${query}`)
    setConversations(data)
    if (!selectedId && data.length > 0) {
      setSelectedId(data[0].id)
    }
  }

  const loadDetail = async (id: number) => {
    const data = await apiRequest<ConversationDetail>(`/api/conversations/${id}`)
    setDetail(data)
  }

  useEffect(() => {
    loadList()
  }, [statusFilter, wsTick])

  useEffect(() => {
    if (selectedId) {
      loadDetail(selectedId)
    }
  }, [selectedId, wsTick])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [detail?.messages.length])

  const handleAction = async (endpoint: 'takeover' | 'return-to-ai' | 'resolve') => {
    if (!detail) return
    await apiRequest(`/api/conversations/${detail.id}/${endpoint}`, { method: 'POST' })
    await loadDetail(detail.id)
    await loadList()
    onStatsChanged()
  }

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!detail || !replyText.trim() || sending) return
    setSending(true)
    try {
      await apiRequest(`/api/conversations/${detail.id}/reply`, {
        method: 'POST',
        body: JSON.stringify({ content: replyText.trim() }),
      })
      setReplyText('')
      await loadDetail(detail.id)
      await loadList()
      onStatsChanged()
    } finally {
      setSending(false)
    }
  }

  return (
    <div className="flex h-full overflow-hidden bg-slate-50">
      {/* Left column: conversation list (hidden on mobile when viewing chat detail) */}
      <div
        className={`${
          mobileShowChat ? 'hidden md:flex' : 'flex'
        } w-full shrink-0 flex-col border-r border-slate-200 bg-white md:w-80 lg:w-[340px]`}
      >
        <div className="border-b border-slate-100 p-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">即時客服收件匣</h2>
            <button
              onClick={() => {
                loadList()
                if (selectedId) loadDetail(selectedId)
              }}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              title="重新整理"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-3 grid grid-cols-4 gap-1 rounded-xl bg-slate-100 p-1 text-xs font-medium">
            {[
              { id: 'all', label: '全部' },
              { id: 'needs_human', label: '待真人' },
              { id: 'human_active', label: '接管中' },
              { id: 'ai_active', label: 'AI中' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setStatusFilter(tab.id)}
                className={`rounded-lg py-1.5 transition ${
                  statusFilter === tab.id ? 'bg-white font-semibold text-teal-700 shadow-sm' : 'text-slate-600'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
          {conversations.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">目前沒有符合條件的對話</div>
          ) : (
            conversations.map((c) => {
              const active = c.id === selectedId
              return (
                <button
                  key={c.id}
                  onClick={() => {
                    setSelectedId(c.id)
                    setMobileShowChat(true)
                  }}
                  className={`block w-full px-4 py-3.5 text-left transition ${
                    active ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 truncate">
                      <ChannelBadge channel={c.channel} />
                      <span className="truncate text-sm font-bold text-slate-900">{c.patient_name}</span>
                    </div>
                    {c.unread_count > 0 && (
                      <span className="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                        {c.unread_count}
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 line-clamp-2 text-xs text-slate-500">{c.last_message_preview || '（尚無訊息）'}</div>
                  <div className="mt-2 flex items-center justify-between">
                    <ConversationStatusBadge status={c.status} priority={c.priority} />
                    <span className="text-xs text-slate-400">
                      {new Date(c.last_message_at).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </div>
                </button>
              )
            })
          )}
        </div>
      </div>

      {/* Right column: chat stream (hidden on mobile when browsing list) */}
      <div className={`${mobileShowChat ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`}>
        {!detail ? (
          <div className="flex flex-1 items-center justify-center text-sm text-slate-400">請從左側選擇一則對話</div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-3.5 py-3 sm:px-5">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    onClick={() => setMobileShowChat(false)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-xs font-semibold text-slate-600 md:hidden"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    列表
                  </button>
                  <ChannelBadge channel={detail.channel} />
                  <h3 className="truncate text-sm font-bold text-slate-900 sm:text-base">{detail.patient_name}</h3>
                  <ConversationStatusBadge status={detail.status} priority={detail.priority} />
                </div>
                {detail.handoff_reason && (
                  <div className="mt-1 flex items-center gap-1 text-xs font-medium text-rose-700">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">轉真人原因：{detail.handoff_reason}</span>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                {detail.status !== 'human_active' && (
                  <button
                    onClick={() => handleAction('takeover')}
                    className="inline-flex items-center gap-1 rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 sm:px-3.5 sm:py-2"
                  >
                    <HandMetal className="h-3.5 w-3.5" />
                    接手真人
                  </button>
                )}
                {detail.status !== 'ai_active' && (
                  <button
                    onClick={() => handleAction('return-to-ai')}
                    className="inline-flex items-center gap-1 rounded-xl border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100 sm:px-3.5 sm:py-2"
                  >
                    <Bot className="h-3.5 w-3.5" />
                    交還 AI
                  </button>
                )}
                {detail.status !== 'resolved' && (
                  <button
                    onClick={() => handleAction('resolve')}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-50 sm:px-3 sm:py-2"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    結案
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-3.5 py-4 sm:px-5 sm:py-5">
              {detail.messages.map((m) => {
                if (m.sender_type === 'system') {
                  return (
                    <div key={m.id} className="flex justify-center">
                      <div className="rounded-2xl bg-amber-50 px-3.5 py-1.5 text-center text-xs font-medium text-amber-800 ring-1 ring-amber-200">
                        {m.content}
                      </div>
                    </div>
                  )
                }
                const isPatient = m.sender_type === 'patient'
                const isAI = m.sender_type === 'ai'
                return (
                  <div key={m.id} className={`flex ${isPatient ? 'justify-start' : 'justify-end'}`}>
                    <div className={`max-w-[88%] space-y-1 sm:max-w-[78%] ${isPatient ? 'items-start' : 'items-end'}`}>
                      <div className={`flex items-center gap-1.5 text-xs text-slate-500 ${isPatient ? '' : 'justify-end'}`}>
                        {isAI && <Bot className="h-3.5 w-3.5 text-teal-600" />}
                        {m.sender_type === 'agent' && <UserRound className="h-3.5 w-3.5 text-indigo-600" />}
                        <span className="font-semibold">{m.sender_name}</span>
                        <span>{new Date(m.created_at).toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                      <div
                        className={`whitespace-pre-wrap rounded-2xl px-4 py-3 text-sm leading-relaxed shadow-sm ${
                          isPatient
                            ? 'rounded-tl-sm bg-white text-slate-800 ring-1 ring-slate-200'
                            : isAI
                              ? 'rounded-tr-sm bg-teal-600 text-white'
                              : 'rounded-tr-sm bg-indigo-600 text-white'
                        }`}
                      >
                        {m.content}
                      </div>
                      {m.meta?.sources && m.meta.sources.length > 0 && (
                        <div className="flex flex-wrap justify-end gap-1.5 pt-0.5">
                          {m.meta.sources.map((s, idx) => (
                            <span
                              key={idx}
                              className="rounded-md bg-slate-200/70 px-2 py-0.5 text-xs font-medium text-slate-600"
                            >
                              依據：{s}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
              <div ref={bottomRef} />
            </div>

            {/* Reply Composer */}
            <div className="border-t border-slate-200 bg-white p-3 sm:p-4">
              <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
                {CANNED_REPLIES.map((tpl, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setReplyText(tpl)}
                    className="max-w-[240px] shrink-0 truncate rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-600 hover:border-teal-400 hover:text-teal-700"
                    title={tpl}
                  >
                    罐頭 {i + 1}：{tpl}
                  </button>
                ))}
              </div>
              <form onSubmit={handleSend} className="flex gap-2">
                <input
                  type="text"
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="以櫃檯真人身分回覆病患..."
                  className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3.5 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 sm:px-4 sm:py-2.5"
                />
                <button
                  type="submit"
                  disabled={sending || !replyText.trim()}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50 sm:px-5 sm:py-2.5"
                >
                  <Send className="h-4 w-4" />
                  <span className="hidden sm:inline">送出回覆</span>
                </button>
              </form>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
