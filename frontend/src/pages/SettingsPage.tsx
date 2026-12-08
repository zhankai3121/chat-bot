import React, { useEffect, useState } from 'react'
import { Bot, CheckCircle2, KeyRound, Save, ShieldAlert, Webhook } from 'lucide-react'
import { apiRequest } from '../api/client'

interface SettingsPageProps {
  onStatsChanged: () => void
}

export function SettingsPage({ onStatsChanged }: SettingsPageProps) {
  const [provider, setProvider] = useState<'demo' | 'gemini' | 'openai_compatible'>('demo')
  const [clinicName, setClinicName] = useState('')
  const [clinicPhone, setClinicPhone] = useState('')
  const [clinicAddress, setClinicAddress] = useState('')
  const [systemPrompt, setSystemPrompt] = useState('')
  const [geminiApiKey, setGeminiApiKey] = useState('')
  const [geminiMasked, setGeminiMasked] = useState('')
  const [geminiModel, setGeminiModel] = useState('gemini-2.5-flash')
  const [openaiBaseUrl, setOpenaiBaseUrl] = useState('https://api.openai.com/v1')
  const [openaiApiKey, setOpenaiApiKey] = useState('')
  const [openaiMasked, setOpenaiMasked] = useState('')
  const [openaiModel, setOpenaiModel] = useState('gpt-4o-mini')
  const [urgentKeywords, setUrgentKeywords] = useState('')
  const [handoffKeywords, setHandoffKeywords] = useState('')
  const [handoffOnUnknown, setHandoffOnUnknown] = useState(true)
  const [strictCitationGate, setStrictCitationGate] = useState(true)
  const [hybridHardDataMode, setHybridHardDataMode] = useState(true)

  const [fbVerifyToken, setFbVerifyToken] = useState('')
  const [lineSecret, setLineSecret] = useState('')
  const [lineToken, setLineToken] = useState('')
  const [fbSecret, setFbSecret] = useState('')
  const [fbToken, setFbToken] = useState('')
  const [channelMasked, setChannelMasked] = useState<Record<string, string>>({})
  const [savedMsg, setSavedMsg] = useState('')

  const load = async () => {
    const ai = await apiRequest<Record<string, unknown>>('/api/settings/ai')
    setProvider((ai.provider as 'demo' | 'gemini' | 'openai_compatible') || 'demo')
    setClinicName(String(ai.clinic_name || ''))
    setClinicPhone(String(ai.clinic_phone || ''))
    setClinicAddress(String(ai.clinic_address || ''))
    setSystemPrompt(String(ai.system_prompt || ''))
    setGeminiMasked(String(ai.gemini_api_key_masked || ''))
    setGeminiModel(String(ai.gemini_model || 'gemini-2.5-flash'))
    setOpenaiBaseUrl(String(ai.openai_base_url || 'https://api.openai.com/v1'))
    setOpenaiMasked(String(ai.openai_api_key_masked || ''))
    setOpenaiModel(String(ai.openai_model || 'gpt-4o-mini'))
    setUrgentKeywords(((ai.urgent_keywords as string[]) || []).join(', '))
    setHandoffKeywords(((ai.handoff_keywords as string[]) || []).join(', '))
    setHandoffOnUnknown(ai.handoff_on_unknown !== false)
    setStrictCitationGate(ai.strict_citation_gate !== false)
    setHybridHardDataMode(ai.hybrid_hard_data_mode !== false)

    const ch = await apiRequest<Record<string, string>>('/api/settings/channels')
    setFbVerifyToken(ch.fb_verify_token || '')
    setChannelMasked(ch)
  }

  useEffect(() => {
    load()
  }, [])

  const flash = (msg: string) => {
    setSavedMsg(msg)
    setTimeout(() => setSavedMsg(''), 3000)
  }

  const saveAI = async (e: React.FormEvent) => {
    e.preventDefault()
    await apiRequest('/api/settings/ai', {
      method: 'PUT',
      body: JSON.stringify({
        provider,
        clinic_name: clinicName,
        clinic_phone: clinicPhone,
        clinic_address: clinicAddress,
        system_prompt: systemPrompt,
        gemini_api_key: geminiApiKey,
        gemini_model: geminiModel,
        openai_base_url: openaiBaseUrl,
        openai_api_key: openaiApiKey,
        openai_model: openaiModel,
        urgent_keywords: urgentKeywords.split(/[,，\n]/).map((s) => s.trim()).filter(Boolean),
        handoff_keywords: handoffKeywords.split(/[,，\n]/).map((s) => s.trim()).filter(Boolean),
        handoff_on_unknown: handoffOnUnknown,
        strict_citation_gate: strictCitationGate,
        hybrid_hard_data_mode: hybridHardDataMode,
      }),
    })
    setGeminiApiKey('')
    setOpenaiApiKey('')
    await load()
    onStatsChanged()
    flash('已儲存 AI 模型與醫療安全護欄設定！')
  }

  const saveChannels = async (e: React.FormEvent) => {
    e.preventDefault()
    await apiRequest('/api/settings/channels', {
      method: 'PUT',
      body: JSON.stringify({
        line_channel_secret: lineSecret,
        line_channel_access_token: lineToken,
        fb_verify_token: fbVerifyToken,
        fb_app_secret: fbSecret,
        fb_page_access_token: fbToken,
      }),
    })
    setLineSecret('')
    setLineToken('')
    setFbSecret('')
    setFbToken('')
    await load()
    flash('已儲存 LINE / FB Webhook 金鑰設定！')
  }

  const origin = window.location.origin

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-4 sm:space-y-6 sm:p-6">
      <div>
        <h1 className="text-xl font-bold text-slate-900">AI 模型、安全護欄與多渠道 Webhook 設定</h1>
        <p className="mt-0.5 text-xs text-slate-500">
          採可抽換 Provider 設計，不綁死單一 AI 模型；LINE 直連優先使用免費 Reply API 節省診所訊息費
        </p>
      </div>

      {savedMsg && (
        <div className="flex items-center gap-2 rounded-xl bg-emerald-50 px-4 py-3 text-xs font-semibold text-emerald-800 ring-1 ring-emerald-200">
          <CheckCircle2 className="h-4 w-4" />
          {savedMsg}
        </div>
      )}

      {/* AI Provider & Guardrails */}
      <form onSubmit={saveAI} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Bot className="h-5 w-5 text-teal-600" />
          <h2 className="text-base font-bold text-slate-900">1. AI 對話核心與診所設定</h2>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {[
            { id: 'demo', title: '內建牙醫離線引擎', desc: '免 API Key 即時查資料表與多輪預約' },
            { id: 'gemini', title: 'Google Gemini API', desc: '支援 Gemini 2.5 Flash / Pro 模型' },
            { id: 'openai_compatible', title: 'OpenAI 相容 API', desc: '適用 OpenAI / DeepSeek / Ollama' },
          ].map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setProvider(opt.id as 'demo' | 'gemini' | 'openai_compatible')}
              className={`rounded-xl border p-3.5 text-left transition ${
                provider === opt.id
                  ? 'border-teal-600 bg-teal-50/70 ring-1 ring-teal-500'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className="text-sm font-bold text-slate-900">{opt.title}</div>
              <div className="mt-1 text-xs text-slate-500">{opt.desc}</div>
            </button>
          ))}
        </div>

        {provider === 'gemini' && (
          <div className="grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Gemini API Key {geminiMasked && <span className="text-teal-700">（已存：{geminiMasked}）</span>}
              </label>
              <input
                type="password"
                value={geminiApiKey}
                onChange={(e) => setGeminiApiKey(e.target.value)}
                placeholder="留空代表保留原金鑰"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Gemini 模型名稱</label>
              <input
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>
        )}

        {provider === 'openai_compatible' && (
          <div className="grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Base URL</label>
              <input
                value={openaiBaseUrl}
                onChange={(e) => setOpenaiBaseUrl(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                API Key {openaiMasked && <span className="text-teal-700">（已存：{openaiMasked}）</span>}
              </label>
              <input
                type="password"
                value={openaiApiKey}
                onChange={(e) => setOpenaiApiKey(e.target.value)}
                placeholder="留空代表保留原金鑰"
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Model 名稱</label>
              <input
                value={openaiModel}
                onChange={(e) => setOpenaiModel(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">診所名稱</label>
            <input
              value={clinicName}
              onChange={(e) => setClinicName(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">診所專線電話</label>
            <input
              value={clinicPhone}
              onChange={(e) => setClinicPhone(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">診所地址</label>
            <input
              value={clinicAddress}
              onChange={(e) => setClinicAddress(e.target.value)}
              className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-xs font-semibold text-slate-600">AI 系統提示詞（System Prompt）</label>
          <textarea
            rows={5}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm leading-relaxed"
          />
        </div>

        <div className="space-y-3 rounded-xl border border-rose-200 bg-rose-50/60 p-4">
          <div className="flex items-center gap-2 text-xs font-bold text-rose-900">
            <ShieldAlert className="h-4 w-4 text-rose-600" />
            牙科醫療安全護欄（觸發後強制轉真人並靜音 AI）
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              高優先急症關鍵字（逗號分隔）
            </label>
            <input
              value={urgentKeywords}
              onChange={(e) => setUrgentKeywords(e.target.value)}
              className="w-full rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              一般轉真人關鍵字（逗號分隔）
            </label>
            <input
              value={handoffKeywords}
              onChange={(e) => setHandoffKeywords(e.target.value)}
              className="w-full rounded-xl border border-rose-200 bg-white px-3 py-2 text-xs"
            />
          </div>
          <div className="space-y-2.5 border-t border-rose-200/70 pt-3">
            <div className="text-xs font-bold text-rose-900">回答邊界與防幻覺開關（管理員可自由勾選）</div>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-white/80 p-3 ring-1 ring-rose-100">
              <input
                type="checkbox"
                checked={handoffOnUnknown}
                onChange={(e) => setHandoffOnUnknown(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-teal-600"
              />
              <div>
                <div className="text-sm font-bold text-slate-800">資料表與知識庫皆查無依據時，自動轉真人</div>
                <div className="mt-0.5 text-xs text-slate-500">
                  找不到對應資料時不硬答，直接交給櫃檯人員並暫停 AI 自動回覆。
                </div>
              </div>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-white/80 p-3.5 ring-1 ring-rose-100">
              <input
                type="checkbox"
                checked={strictCitationGate}
                onChange={(e) => setStrictCitationGate(e.target.checked)}
                className="mt-1 rounded border-slate-300 text-teal-600"
              />
              <div>
                <div className="text-sm font-bold text-slate-800">強制引用驗證（Grounded Citation Gate）</div>
                <div className="mt-0.5 text-xs text-slate-500">
                  串接 Gemini / OpenAI 時，要求模型回傳真實存在的資料列或知識庫編號；若無法舉證來源，系統直接攔截丟棄 AI 回答並強制轉真人。
                </div>
              </div>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 rounded-xl bg-white/80 p-3.5 ring-1 ring-rose-100">
              <input
                type="checkbox"
                checked={hybridHardDataMode}
                onChange={(e) => setHybridHardDataMode(e.target.checked)}
                className="mt-1 rounded border-slate-300 text-teal-600"
              />
              <div>
                <div className="text-sm font-bold text-slate-800">混合雙軌模式（排班與費用硬數據直出原話）</div>
                <div className="mt-0.5 text-xs text-slate-500">
                  涉及醫師門診排班、休診異動與診療費用時，不經過 LLM 改寫，直接由程式精準輸出資料庫審核原話，確保數據 100% 零誤差。
                </div>
              </div>
            </label>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-700"
          >
            <Save className="h-4 w-4" />
            儲存 AI 與安全設定
          </button>
        </div>
      </form>

      {/* Channel Webhook Settings */}
      <form onSubmit={saveChannels} className="space-y-5 rounded-2xl border border-slate-200 bg-white p-6">
        <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
          <Webhook className="h-5 w-5 text-teal-600" />
          <h2 className="text-base font-bold text-slate-900">2. LINE 官方帳號 & FB 粉專 Webhook 串接</h2>
        </div>

        <div className="grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-4 text-xs sm:grid-cols-2">
          <div>
            <div className="font-bold text-slate-700">LINE Messaging API Webhook URL</div>
            <code className="mt-1 block break-all rounded-lg bg-white px-2.5 py-1.5 font-mono text-[11px] text-teal-800 ring-1 ring-slate-200">
              {origin}/api/webhooks/line
            </code>
          </div>
          <div>
            <div className="font-bold text-slate-700">Facebook Messenger Webhook URL</div>
            <code className="mt-1 block break-all rounded-lg bg-white px-2.5 py-1.5 font-mono text-[11px] text-blue-800 ring-1 ring-slate-200">
              {origin}/api/webhooks/facebook
            </code>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-slate-200 p-4">
            <div className="flex items-center gap-1.5 text-xs font-bold text-[#059c42]">
              <KeyRound className="h-3.5 w-3.5" />
              LINE 官方帳號金鑰（支援免費 Reply API）
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Channel Secret{' '}
                {channelMasked.line_channel_secret_masked && (
                  <span className="text-teal-700">（已存：{channelMasked.line_channel_secret_masked}）</span>
                )}
              </label>
              <input
                type="password"
                value={lineSecret}
                onChange={(e) => setLineSecret(e.target.value)}
                placeholder="輸入新值或留空保留原值"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Channel Access Token{' '}
                {channelMasked.line_channel_access_token_masked && (
                  <span className="text-teal-700">（已存：{channelMasked.line_channel_access_token_masked}）</span>
                )}
              </label>
              <input
                type="password"
                value={lineToken}
                onChange={(e) => setLineToken(e.target.value)}
                placeholder="輸入新值或留空保留原值"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>

          <div className="space-y-3 rounded-xl border border-slate-200 p-4">
            <div className="flex items-center gap-1.5 text-xs font-bold text-blue-700">
              <KeyRound className="h-3.5 w-3.5" />
              Facebook 粉專 Messenger 金鑰
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Verify Token（驗證權杖）</label>
              <input
                value={fbVerifyToken}
                onChange={(e) => setFbVerifyToken(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-3 py-2 font-mono text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                App Secret{' '}
                {channelMasked.fb_app_secret_masked && (
                  <span className="text-teal-700">（已存：{channelMasked.fb_app_secret_masked}）</span>
                )}
              </label>
              <input
                type="password"
                value={fbSecret}
                onChange={(e) => setFbSecret(e.target.value)}
                placeholder="輸入新值或留空保留原值"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Page Access Token{' '}
                {channelMasked.fb_page_access_token_masked && (
                  <span className="text-teal-700">（已存：{channelMasked.fb_page_access_token_masked}）</span>
                )}
              </label>
              <input
                type="password"
                value={fbToken}
                onChange={(e) => setFbToken(e.target.value)}
                placeholder="輸入新值或留空保留原值"
                className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
              />
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-5 py-2.5 text-xs font-semibold text-white hover:bg-teal-700"
          >
            <Save className="h-4 w-4" />
            儲存渠道金鑰
          </button>
        </div>
      </form>
    </div>
  )
}
