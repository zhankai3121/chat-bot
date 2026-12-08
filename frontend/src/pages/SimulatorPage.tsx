import React, { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Bot,
  CalendarCheck,
  HandMetal,
  Send,
  Smartphone,
  Sparkles,
  UserRound,
} from 'lucide-react'
import { apiRequest } from '../api/client'
import { ConversationStatusBadge } from '../components/StatusBadge'
import type { Conversation, ConversationDetail } from '../types'

interface SimulatorPageProps {
  wsTick: number
  onStatsChanged: () => void
}

const DEMO_SCENARIOS = [
  { label: '📅 查醫師排班', text: '請問林院長什麼時候有看診？' },
  { label: '🦷 洗牙費用與初診', text: '洗牙要多少錢？初診需要帶什麼？' },
  { label: '📝 開始預約洗牙', text: '我想預約下週三下午健保洗牙' },
  { label: '🚨 牙科急症轉真人', text: '我昨天拔智齒現在一直流血而且臉腫起來了' },
  { label: '🙋 要求轉櫃檯', text: '請幫我轉接櫃檯真人人員' },
]

export function SimulatorPage({ wsTick, onStatsChanged }: SimulatorPageProps) {
  const [channel, setChannel] = useState<'line' | 'facebook'>('line')
  const [patientName, setPatientName] = useState('王小明')
  const [externalId, setExternalId] = useState('sim_line_wang')
  const [patientInput, setPatientInput] = useState('')
  const [sending, setSending] = useState(false)
  const [convDetail, setConvDetail] = useState<ConversationDetail | null>(null)
  const [agentReply, setAgentReply] = useState('')
  const [lastApptBanner, setLastApptBanner] = useState<string>('')
  const [mobileTab, setMobileTab] = useState<'patient' | 'desk'>('patient')
  const phoneBottomRef = useRef<HTMLDivElement>(null)

  const syncConversation = async () => {
    const list = await apiRequest<Conversation[]>('/api/conversations')
    const match = list.find((c) => c.channel === channel && c.external_user_id === externalId)
    if (match) {
      const detail = await apiRequest<ConversationDetail>(`/api/conversations/${match.id}`)
      setConvDetail(detail)
    } else {
      setConvDetail(null)
    }
  }

  useEffect(() => {
    syncConversation()
  }, [channel, externalId, wsTick])

  useEffect(() => {
    phoneBottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [convDetail?.messages.length])

  const sendAsPatient = async (text: string) => {
    if (!text.trim() || sending) return
    setSending(true)
    try {
      const res = await apiRequest<{
        conversation: Conversation
        appointment_created?: { patient_name?: string; preferred_time?: string } | null
      }>('/api/simulator/send', {
        method: 'POST',
        body: JSON.stringify({
          channel,
          external_user_id: externalId,
          patient_name: patientName,
          content: text.trim(),
        }),
      })
      setPatientInput('')
      if (res.appointment_created) {
        setLastApptBanner(
          `✅ AI 已將「${res.appointment_created.patient_name}」的預約寫入【預約與回電登記表】！可切換到可視化資料表查看。`,
        )
      }
      const detail = await apiRequest<ConversationDetail>(`/api/conversations/${res.conversation.id}`)
      setConvDetail(detail)
      onStatsChanged()
    } finally {
      setSending(false)
    }
  }

  const sendAsDesk = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!convDetail || !agentReply.trim()) return
    await apiRequest(`/api/conversations/${convDetail.id}/reply`, {
      method: 'POST',
      body: JSON.stringify({ content: agentReply.trim() }),
    })
    setAgentReply('')
    await syncConversation()
    onStatsChanged()
  }

  const switchToAI = async () => {
    if (!convDetail) return
    await apiRequest(`/api/conversations/${convDetail.id}/return-to-ai`, { method: 'POST' })
    await syncConversation()
    onStatsChanged()
  }

  const takeoverNow = async () => {
    if (!convDetail) return
    await apiRequest(`/api/conversations/${convDetail.id}/takeover`, { method: 'POST' })
    await syncConversation()
    onStatsChanged()
  }

  const startFreshPatient = () => {
    const num = Math.floor(10 + Math.random() * 89)
    setPatientName(`測試病患 ${num}`)
    setExternalId(`sim_${channel}_${Date.now()}`)
    setConvDetail(null)
    setLastApptBanner('')
  }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-slate-50">
      <div className="flex flex-col gap-3 border-b border-slate-200 bg-white px-4 py-3.5 sm:px-6 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-base font-bold text-slate-900 sm:text-lg">病患互動模擬器（雙視角 Demo）</h1>
          <p className="text-xs text-slate-500">
            模擬病患用 LINE / FB 傳訊，同步觀察 AI 預約收集、急症轉真人與櫃檯接管回覆
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={channel}
            onChange={(e) => {
              const ch = e.target.value as 'line' | 'facebook'
              setChannel(ch)
              setExternalId(ch === 'line' ? 'sim_line_wang' : 'sim_fb_wang')
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700"
          >
            <option value="line">LINE 官方帳號</option>
            <option value="facebook">FB 粉專 Messenger</option>
          </select>
          <input
            value={patientName}
            onChange={(e) => setPatientName(e.target.value)}
            className="w-24 rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs sm:w-28"
            placeholder="病患名稱"
          />
          <button
            onClick={startFreshPatient}
            className="rounded-xl border border-teal-300 bg-teal-50 px-3 py-1.5 text-xs font-semibold text-teal-800 hover:bg-teal-100"
          >
            開新病患
          </button>
        </div>
      </div>

      {/* Mobile / Tablet View Switcher */}
      <div className="grid grid-cols-2 gap-1 border-b border-slate-200 bg-slate-100 p-1.5 lg:hidden">
        <button
          type="button"
          onClick={() => setMobileTab('patient')}
          className={`rounded-lg py-2 text-xs font-bold transition ${
            mobileTab === 'patient' ? 'bg-white text-teal-700 shadow-sm' : 'text-slate-600'
          }`}
        >
          📱 病患手機視角
        </button>
        <button
          type="button"
          onClick={() => setMobileTab('desk')}
          className={`rounded-lg py-2 text-xs font-bold transition ${
            mobileTab === 'desk' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600'
          }`}
        >
          🖥️ 櫃檯控制面板
        </button>
      </div>

      {lastApptBanner && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200 sm:mx-6">
          <CalendarCheck className="h-4 w-4 shrink-0" />
          {lastApptBanner}
        </div>
      )}

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden p-4 sm:p-6 lg:grid-cols-2 lg:gap-6">
        {/* Left: Patient Phone Mockup */}
        <div
          className={`${
            mobileTab === 'patient' ? 'flex' : 'hidden lg:flex'
          } min-h-0 flex-col overflow-hidden rounded-3xl border-4 border-slate-800 bg-white shadow-xl`}
        >
          <div
            className={`flex items-center justify-between px-4 py-3 text-white sm:px-5 ${
              channel === 'line' ? 'bg-[#06C755]' : 'bg-blue-600'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Smartphone className="h-4 w-4 shrink-0" />
              <span className="truncate text-xs font-bold sm:text-sm">
                沐晴牙醫（{channel === 'line' ? 'LINE' : 'FB 粉專'}）
              </span>
            </div>
            <span className="shrink-0 rounded-full bg-white/20 px-2.5 py-0.5 text-[11px] font-semibold">
              {patientName}
            </span>
          </div>

          {/* Quick Scenario Chips */}
          <div className="flex gap-1.5 overflow-x-auto border-b border-slate-100 bg-slate-50 px-3 py-2 sm:flex-wrap sm:px-4">
            {DEMO_SCENARIOS.map((sc, i) => (
              <button
                key={i}
                type="button"
                disabled={sending}
                onClick={() => sendAsPatient(sc.text)}
                className="shrink-0 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:border-teal-400 hover:bg-teal-50 hover:text-teal-800"
              >
                {sc.label}
              </button>
            ))}
          </div>

          <div
            className={`flex-1 space-y-3 overflow-y-auto p-3.5 sm:p-4 ${
              channel === 'line' ? 'bg-[#8CABD9]/25' : 'bg-slate-50'
            }`}
          >
            {(!convDetail || convDetail.messages.length === 0) && (
              <div className="mx-auto mt-8 max-w-xs rounded-2xl bg-white/90 p-4 text-center text-xs text-slate-500 shadow-sm">
                點擊上方一鍵場景按鈕，或直接輸入訊息（例如「我想預約洗牙」、「林醫師看診時間」），體驗即時 AI 查詢與預約收集！
              </div>
            )}

            {convDetail?.messages
              .filter((m) => m.sender_type !== 'system')
              .map((m) => {
                const isPatient = m.sender_type === 'patient'
                return (
                  <div key={m.id} className={`flex ${isPatient ? 'justify-end' : 'justify-start'}`}>
                    <div className={`max-w-[85%] ${isPatient ? 'text-right' : 'text-left'}`}>
                      {!isPatient && (
                        <div className="mb-1 flex items-center gap-1 text-xs font-semibold text-slate-600">
                          {m.sender_type === 'ai' ? (
                            <Bot className="h-3.5 w-3.5 text-teal-600" />
                          ) : (
                            <UserRound className="h-3.5 w-3.5 text-indigo-600" />
                          )}
                          {m.sender_name}
                        </div>
                      )}
                      <div
                        className={`inline-block whitespace-pre-wrap rounded-2xl px-4 py-2.5 text-left text-sm leading-relaxed shadow-sm ${
                          isPatient
                            ? channel === 'line'
                              ? 'rounded-tr-sm bg-[#8DE055] text-slate-900'
                              : 'rounded-tr-sm bg-blue-600 text-white'
                            : 'rounded-tl-sm bg-white text-slate-800'
                        }`}
                      >
                        {m.content}
                      </div>
                    </div>
                  </div>
                )
              })}
            <div ref={phoneBottomRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              sendAsPatient(patientInput)
            }}
            className="flex gap-2 border-t border-slate-200 bg-white p-3"
          >
            <input
              value={patientInput}
              onChange={(e) => setPatientInput(e.target.value)}
              placeholder="輸入病患訊息（如：我叫王小明、0912345678）..."
              className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-teal-600"
            />
            <button
              type="submit"
              disabled={sending || !patientInput.trim()}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              傳送
            </button>
          </form>
        </div>

        {/* Right: Live Clinic Desk Handoff Monitor */}
        <div
          className={`${
            mobileTab === 'desk' ? 'flex' : 'hidden lg:flex'
          } min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm`}
        >
          <div className="border-b border-slate-100 px-4 py-3.5 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-teal-600" />
                <h2 className="text-sm font-bold text-slate-900">診所櫃檯即時控制面板</h2>
              </div>
              {convDetail && (
                <ConversationStatusBadge status={convDetail.status} priority={convDetail.priority} />
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500">
              觀察 AI 轉真人靜音機制，或直接從這裡以櫃檯身分回覆病患手機！
            </p>
          </div>

          <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
            {!convDetail ? (
              <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-400">
                在病患手機視角傳送第一則訊息後，此處將即時顯示對話狀態、預約收集進度與轉真人控制項。
              </div>
            ) : (
              <>
                {convDetail.handoff_reason && (
                  <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                    <div>
                      <div className="font-bold">已觸發轉真人保護（AI 自動靜音）</div>
                      <div className="mt-0.5">{convDetail.handoff_reason}</div>
                    </div>
                  </div>
                )}

                {convDetail.intake_state && Boolean(convDetail.intake_state.active) && (
                  <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-4 text-xs">
                    <div className="font-bold text-teal-900">📝 AI 正在進行多輪預約資訊收集：</div>
                    <div className="mt-2 grid grid-cols-1 gap-1.5 text-slate-700 sm:grid-cols-2">
                      <div>看診項目：{String(convDetail.intake_state.treatment || '（待收集）')}</div>
                      <div>偏好時段：{String(convDetail.intake_state.preferred_time || '（待收集）')}</div>
                      <div>初/複診：{String(convDetail.intake_state.visit_type || '（待收集）')}</div>
                      <div>病患姓名：{String(convDetail.intake_state.patient_name || '（待收集）')}</div>
                      <div>聯絡電話：{String(convDetail.intake_state.phone || '（待收集）')}</div>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={takeoverNow}
                    disabled={convDetail.status === 'human_active'}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-40"
                  >
                    <HandMetal className="h-3.5 w-3.5" />
                    櫃檯接手真人
                  </button>
                  <button
                    onClick={switchToAI}
                    disabled={convDetail.status === 'ai_active'}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-teal-50 px-3.5 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-100 disabled:opacity-40"
                  >
                    <Bot className="h-3.5 w-3.5" />
                    交還 AI 接手
                  </button>
                </div>

                <div className="space-y-2">
                  <div className="text-xs font-bold text-slate-700">AI 判斷與系統事件軌跡</div>
                  <div className="max-h-56 space-y-2 overflow-y-auto rounded-xl bg-slate-50 p-3 text-xs">
                    {convDetail.messages
                      .filter((m) => m.sender_type === 'system' || (m.sender_type === 'ai' && m.meta?.sources?.length))
                      .map((m) => (
                        <div key={m.id} className="rounded-lg bg-white p-2.5 ring-1 ring-slate-200/70">
                          <div className="font-semibold text-slate-800">
                            {m.sender_type === 'system' ? '⚠️ 系統事件' : '🤖 AI 依據來源'}
                          </div>
                          <div className="mt-0.5 text-slate-600">
                            {m.sender_type === 'system'
                              ? m.content
                              : (m.meta.sources || []).join('、')}
                          </div>
                        </div>
                      ))}
                  </div>
                </div>
              </>
            )}
          </div>

          <form onSubmit={sendAsDesk} className="border-t border-slate-200 bg-slate-50 p-3.5 sm:p-4">
            <label className="mb-1.5 block text-xs font-semibold text-slate-600">
              以櫃檯真人身分直接回覆病患：
            </label>
            <div className="flex gap-2">
              <input
                disabled={!convDetail}
                value={agentReply}
                onChange={(e) => setAgentReply(e.target.value)}
                placeholder="例如：您好，我是櫃檯護理師，已幫您安排優先回診！"
                className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm outline-none focus:border-indigo-500 disabled:bg-slate-100"
              />
              <button
                type="submit"
                disabled={!convDetail || !agentReply.trim()}
                className="shrink-0 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                櫃檯回覆
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}
