import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Bot,
  CalendarClock,
  MessageSquareText,
  Smartphone,
  Table2,
} from 'lucide-react'
import type { NavPage } from '../components/Sidebar'
import type { DashboardStats } from '../types'

interface DashboardPageProps {
  stats: DashboardStats | null
  onNavigate: (page: NavPage) => void
}

export function DashboardPage({ stats, onNavigate }: DashboardPageProps) {
  const providerLabels: Record<string, string> = {
    demo: '內建牙醫離線模擬引擎（即時查資料表）',
    gemini: 'Google Gemini API',
    openai_compatible: 'OpenAI 相容 API',
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 sm:space-y-6 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{stats?.clinic_name || '沐晴牙醫診所'} — 營運總覽</h1>
          <p className="mt-1 text-sm text-slate-500">
            目前 AI 引擎：<span className="font-semibold text-teal-700">{providerLabels[stats?.ai_provider || 'demo']}</span>
          </p>
        </div>
        <button
          onClick={() => onNavigate('simulator')}
          className="inline-flex items-center gap-2 rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-teal-700"
        >
          <Smartphone className="h-4 w-4" />
          開啟病患模擬器 Demo
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {stats && stats.urgent_count > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-200 bg-rose-50 px-5 py-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-600 text-white">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-rose-900">
                有 {stats.urgent_count} 則「牙科急症高優先」對話等待櫃檯接手！
              </div>
              <div className="text-xs text-rose-700">AI 已自動靜音並暫停回覆，請由櫃檯護理人員儘速確認病患狀況。</div>
            </div>
          </div>
          <button
            onClick={() => onNavigate('inbox')}
            className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700"
          >
            立即前往處理
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div
          onClick={() => onNavigate('inbox')}
          className="cursor-pointer rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-amber-300 hover:shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">待真人接手</span>
            <MessageSquareText className="h-5 w-5 text-amber-500" />
          </div>
          <div className="mt-3 text-3xl font-bold text-slate-900">{stats?.needs_human ?? '-'}</div>
          <div className="mt-1 text-xs text-slate-500">真人接管中：{stats?.human_active ?? 0} 則</div>
        </div>

        <div
          onClick={() => onNavigate('tables')}
          className="cursor-pointer rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-teal-300 hover:shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">待櫃檯確認預約</span>
            <CalendarClock className="h-5 w-5 text-teal-600" />
          </div>
          <div className="mt-3 text-3xl font-bold text-slate-900">{stats?.pending_appointments ?? '-'}</div>
          <div className="mt-1 text-xs text-slate-500">由 AI 自動收集寫入預約表</div>
        </div>

        <div
          onClick={() => onNavigate('inbox')}
          className="cursor-pointer rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-emerald-300 hover:shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">AI 自動服務中</span>
            <Bot className="h-5 w-5 text-emerald-600" />
          </div>
          <div className="mt-3 text-3xl font-bold text-slate-900">{stats?.ai_active ?? '-'}</div>
          <div className="mt-1 text-xs text-slate-500">總對話數：{stats?.total_conversations ?? 0} 則</div>
        </div>

        <div
          onClick={() => onNavigate('knowledge')}
          className="cursor-pointer rounded-2xl border border-slate-200 bg-white p-5 transition hover:border-sky-300 hover:shadow-sm"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-500">已啟用知識庫 / 資料表</span>
            <BookOpen className="h-5 w-5 text-sky-600" />
          </div>
          <div className="mt-3 text-3xl font-bold text-slate-900">
            {stats ? `${stats.knowledge_docs} / ${stats.tables_count}` : '-'}
          </div>
          <div className="mt-1 text-xs text-slate-500">修改資料後 AI 即時同步讀取</div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700">
            <Table2 className="h-5 w-5" />
          </div>
          <h3 className="mt-3 text-sm font-bold text-slate-900">1. 類 Excel 可視化改資料</h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            櫃檯或行政人員可直接修改「醫師門診排班、診療項目、FAQ」，不需工程師介入，存檔當下 AI 立刻讀到最新班表。
          </p>
          <button
            onClick={() => onNavigate('tables')}
            className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800"
          >
            管理診所資料表 <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
            <MessageSquareText className="h-5 w-5" />
          </div>
          <h3 className="mt-3 text-sm font-bold text-slate-900">2. 醫療安全護欄與轉真人</h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            偵測拔牙流血、臉腫、劇痛、客訴或查無資料時，AI 自動靜音並升級通知櫃檯；處理完畢可一鍵交還 AI 接手。
          </p>
          <button
            onClick={() => onNavigate('inbox')}
            className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800"
          >
            前往即時收件匣 <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-50 text-violet-700">
            <Smartphone className="h-5 w-5" />
          </div>
          <h3 className="mt-3 text-sm font-bold text-slate-900">3. 現場 Demo 病患模擬器</h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            無需先綁定正式 LINE / FB 金鑰，即可用內建模擬器展示多輪預約收集、即時查排班與轉真人對話全流程。
          </p>
          <button
            onClick={() => onNavigate('simulator')}
            className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800"
          >
            開始現場示範 <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  )
}
