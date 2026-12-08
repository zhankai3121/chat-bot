import { DEFAULT_AI_SETTINGS } from './seed'
import type { D1Database } from './types'

export interface AIResult {
  reply_text: string
  should_handoff: boolean
  priority: 'normal' | 'urgent'
  handoff_reason: string
  sources: string[]
  updated_intake_state?: Record<string, unknown>
  created_appointment?: Record<string, unknown> | null
}

function stripMarkdown(text: string): string {
  return text
    .replace(/```[\w]*\n?/g, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1 ($2)')
    .replace(/\*\*/g, '')
    .trim()
}

export async function getAISettings(db: D1Database): Promise<Record<string, unknown>> {
  const row = await db.prepare("SELECT value FROM system_settings WHERE key = 'ai_settings'").first<{ value: string }>()
  if (!row) return { ...DEFAULT_AI_SETTINGS }
  try {
    return { ...DEFAULT_AI_SETTINGS, ...JSON.parse(row.value) }
  } catch {
    return { ...DEFAULT_AI_SETTINGS }
  }
}

async function buildClinicContext(db: D1Database) {
  const tablesRes = await db.prepare('SELECT id, slug, name, columns_schema FROM dynamic_tables WHERE ai_readable = 1').all<{
    id: number
    slug: string
    name: string
    columns_schema: string
  }>()

  const tableMap: Record<string, Array<Record<string, string>>> = {}
  const tableNames: Record<string, string> = {}
  const validCitations: Record<string, string> = {}
  const sections: string[] = []

  for (const tbl of tablesRes.results) {
    tableNames[tbl.slug] = tbl.name
    const rowsRes = await db.prepare('SELECT id, data FROM dynamic_rows WHERE table_id = ?').bind(tbl.id).all<{ id: number; data: string }>()
    const parsedRows = rowsRes.results.map((r) => JSON.parse(r.data || '{}') as Record<string, string>)
    tableMap[tbl.slug] = parsedRows
    const cols = JSON.parse(tbl.columns_schema || '[]') as Array<{ key: string; label: string }>
    const labels: Record<string, string> = {}
    for (const c of cols) labels[c.key] = c.label
    const lines = [`### 資料表：${tbl.name} (${tbl.slug})`]
    rowsRes.results.forEach((r, idx) => {
      const d = parsedRows[idx]
      const citeId = `ROW-${tbl.slug}-${r.id}`
      validCitations[citeId] = `${tbl.name} #${r.id}`
      const parts = Object.entries(d)
        .filter(([, v]) => String(v || '').trim())
        .map(([k, v]) => `${labels[k] || k}: ${v}`)
      lines.push(`[${citeId}] ${parts.join(' | ')}`)
    })
    sections.push(lines.join('\n'))
  }

  const docsRes = await db
    .prepare('SELECT id, title, category, content FROM knowledge_docs WHERE is_enabled = 1')
    .all<{ id: number; title: string; category: string; content: string }>()
  for (const doc of docsRes.results) {
    const citeId = `DOC-${doc.id}`
    validCitations[citeId] = `知識庫：${doc.title}`
    sections.push(`### [${citeId}] 知識文件：${doc.title}（${doc.category}）\n${doc.content}`)
  }

  return { contextText: sections.join('\n\n'), tableMap, tableNames, docs: docsRes.results, validCitations }
}

async function saveAppointmentRow(
  db: D1Database,
  convId: number,
  channel: string,
  defaultName: string,
  intake: Record<string, string>,
): Promise<Record<string, unknown> | null> {
  const tbl = await db.prepare("SELECT id FROM dynamic_tables WHERE slug = 'appointments'").first<{ id: number }>()
  if (!tbl) return null
  const now = new Date().toISOString()
  const chLabel = channel === 'line' ? 'LINE' : channel === 'facebook' ? 'FB 粉專' : '網頁模擬'
  const rowData = {
    patient_name: intake.patient_name || defaultName,
    phone: intake.phone || '',
    visit_type: intake.visit_type || '初診',
    treatment: intake.treatment || '',
    preferred_time: intake.preferred_time || '',
    channel: chLabel,
    confirm_status: '待櫃檯確認',
    note: `AI 自動收集（對話 #${convId}）`,
  }
  const res = await db
    .prepare('INSERT INTO dynamic_rows (table_id, data, created_at, updated_at) VALUES (?, ?, ?, ?)')
    .bind(tbl.id, JSON.stringify(rowData), now, now)
    .run()
  return { id: res.meta.last_row_id, ...rowData }
}

function extractIntakeFields(text: string, current: Record<string, unknown>): Record<string, unknown> {
  const updated: Record<string, unknown> = { ...current }
  const phoneMatch = text.match(/(09\d{2}[-\s]?\d{3}[-\s]?\d{3}|0\d{1,2}[-\s]?\d{7,8})/)
  if (phoneMatch) updated.phone = phoneMatch[1]

  if (text.includes('初診') || text.includes('第一次')) updated.visit_type = '初診'
  else if (text.includes('複診') || text.includes('來看過') || text.includes('回診')) updated.visit_type = '複診'

  const treatmentKws = ['洗牙', '補牙', '蛀牙', '植牙', '矯正', '隱適美', '拔牙', '智齒', '根管', '抽神經', '牙痛', '敏感', '檢查', '美白', '貼片', '兒童塗氟']
  const matched = treatmentKws.filter((k) => text.includes(k))
  if (matched.length > 0 && !updated.treatment) updated.treatment = matched.join('、')

  const timePatterns = [
    /(?:下週|這週|週|禮拜)[一二三四五六日天](?:早診|午診|晚診|早上|上午|下午|晚上)?(?:\d{1,2}點)?/,
    /(?:今天|明天|後天)(?:早診|午診|晚診|早上|上午|下午|晚上)?(?:\d{1,2}點)?/,
    /\d{1,2}[/月]\d{1,2}日?(?:早診|午診|晚診|早上|上午|下午|晚上)?(?:\d{1,2}點)?/,
  ]
  for (const pat of timePatterns) {
    const m = text.match(pat)
    if (m && m[0].trim().length >= 2 && !updated.preferred_time) {
      updated.preferred_time = m[0].trim()
      break
    }
  }

  const nameMatch = text.match(/(?:我叫|我是|姓名[：:\s]*|名字[：:\s]*)([\u4e00-\u9fff]{2,4})/)
  if (nameMatch) {
    const cand = nameMatch[1]
    const blocked = ['初診', '複診', '第一次', '回診', '病患', '患者', '客人']
    if (!blocked.includes(cand) && !['初診', '複診', '預約', '洗牙', '掛號'].some((b) => cand.includes(b))) {
      updated.patient_name = cand
    }
  }
  return updated
}

async function handleDemoAppointmentFlow(
  db: D1Database,
  conv: { id: number; channel: string; patient_name: string; intake_state: Record<string, unknown> },
  text: string,
  aiCfg: Record<string, unknown>,
): Promise<AIResult | null> {
  let state: Record<string, unknown> = { ...(conv.intake_state || {}) }
  const inFlow = Boolean(state.active)
  const trigger = ['預約', '掛號', '約診', '想看牙', '想約'].some((k) => text.includes(k))
  if (!inFlow && !trigger) return null

  if (inFlow && ['取消登記', '不用了', '先不用', '算了'].some((k) => text.includes(k))) {
    return {
      reply_text: '好的，已為您取消本次預約登記流程。若之後有任何看診需求或問題，歡迎隨時告訴我！',
      should_handoff: false,
      priority: 'normal',
      handoff_reason: '',
      sources: ['預約收集流程'],
      updated_intake_state: {},
    }
  }

  if (!inFlow) state = { active: true, awaiting: null }
  const awaiting = state.awaiting as string | null
  state = extractIntakeFields(text, state)

  const cleaned = text.trim()
  if (awaiting === 'patient_name' && !state.patient_name && cleaned.length >= 2 && cleaned.length <= 12 && !/\d/.test(cleaned)) {
    state.patient_name = cleaned
  } else if (awaiting === 'phone' && !state.phone) {
    const digits = cleaned.replace(/[^\d-]/g, '')
    if (digits.length >= 8) state.phone = digits
  } else if (awaiting === 'visit_type' && !state.visit_type) {
    if (cleaned.includes('初')) state.visit_type = '初診'
    else if (cleaned.includes('複') || cleaned.includes('回')) state.visit_type = '複診'
  } else if (awaiting === 'treatment' && !state.treatment && cleaned.length >= 2) {
    state.treatment = cleaned
  } else if (awaiting === 'preferred_time' && !state.preferred_time && cleaned.length >= 2) {
    state.preferred_time = cleaned
  }

  const order: Array<[string, string]> = [
    ['treatment', '請問您這次主要想預約的「看診項目或牙齒狀況」是什麼呢？（例如：健保洗牙、補牙、智齒評估、隱形矯正諮詢等）'],
    ['preferred_time', '請問您偏好的「看診日期、時段或指定醫師」？（例如：下週三下午、林院長早診、或週六午診）'],
    ['visit_type', '請問您是第一次來本診所的「初診」，還是曾經看診過的「複診」呢？'],
    ['patient_name', '請問怎麼稱呼您？（請留下病患大名以便櫃檯核對）'],
    ['phone', '最後請留下您的聯絡手機號碼，方便櫃檯確認空檔後與您聯繫！'],
  ]

  const labels: Record<string, string> = {
    treatment: '看診項目',
    preferred_time: '偏好時段',
    visit_type: '初/複診',
    patient_name: '姓名',
    phone: '電話',
  }

  for (const [key, q] of order) {
    if (!state[key]) {
      state.awaiting = key
      const collected = Object.entries(labels)
        .filter(([k]) => Boolean(state[k]))
        .map(([k, lbl]) => `• ${lbl}：${state[k]}`)
      let prefix = '好的，我來協助您登記預約資訊！\n'
      if (collected.length > 0) prefix += `目前已記錄：\n${collected.join('\n')}\n\n`
      return {
        reply_text: prefix + q,
        should_handoff: false,
        priority: 'normal',
        handoff_reason: '',
        sources: ['預約收集流程'],
        updated_intake_state: state,
      }
    }
  }

  const created = await saveAppointmentRow(db, conv.id, conv.channel, conv.patient_name, state as Record<string, string>)
  const clinicName = String(aiCfg.clinic_name || '沐晴牙醫診所')
  return {
    reply_text:
      `感謝您！已將您的預約登記資訊寫入【${clinicName}】後台預約表：\n` +
      `• 病患姓名：${state.patient_name}\n` +
      `• 聯絡電話：${state.phone}\n` +
      `• 初診/複診：${state.visit_type}\n` +
      `• 看診項目：${state.treatment}\n` +
      `• 偏好時段/醫師：${state.preferred_time}\n\n` +
      '📌 提醒您：目前為「待櫃檯確認」狀態，櫃檯人員核對醫師門診空檔後將盡快與您確認才算正式完成掛號喔！',
    should_handoff: false,
    priority: 'normal',
    handoff_reason: '',
    sources: ['預約與回電登記表'],
    updated_intake_state: {},
    created_appointment: created,
  }
}

async function demoRetrieveAndAnswer(
  db: D1Database,
  conv: { id: number; channel: string; patient_name: string; intake_state: Record<string, unknown> },
  userText: string,
  aiCfg: Record<string, unknown>,
): Promise<AIResult> {
  const intakeRes = await handleDemoAppointmentFlow(db, conv, userText, aiCfg)
  if (intakeRes) return intakeRes

  const { tableMap, tableNames, docs } = await buildClinicContext(db)
  const clinicName = String(aiCfg.clinic_name || '沐晴牙醫診所')
  const lower = userText.toLowerCase()

  if (['你好', '您好', '哈囉', 'hello', 'hi', '請問在嗎'].some((g) => lower.includes(g)) && userText.trim().length <= 10) {
    return {
      reply_text:
        `您好！歡迎來到【${clinicName}】智能客服 🦷\n` +
        '我可以即時協助您查詢：\n' +
        '1️⃣ 醫師門診與休診排班\n' +
        '2️⃣ 洗牙、補牙、智齒、矯正與植牙等診療與費用說明\n' +
        '3️⃣ 初診須知、交通停車與術後衛教\n' +
        '4️⃣ 協助登記預約看診（或轉接櫃檯真人人員）\n\n請問今天想了解哪方面呢？',
      should_handoff: false,
      priority: 'normal',
      handoff_reason: '',
      sources: ['診所歡迎引導'],
    }
  }

  const matchedParts: string[] = []
  const sources: string[] = []

  const doctors = tableMap.doctors_schedule || []
  const asksSchedule = ['醫師', '醫生', '院長', '看診', '門診', '排班', '休診', '代診', '有看嗎', '時段'].some((k) => userText.includes(k))
  let docHits = doctors.filter((d) => {
    const name = String(d.doctor_name || '')
    const surname = name.slice(0, 1)
    const specParts = String(d.specialty || '').split(/[、，,\s（）()]/).filter((s) => s.trim().length >= 2)
    return (
      (name.length >= 2 && userText.includes(name.slice(0, 2))) ||
      (surname && (userText.includes(`${surname}醫`) || userText.includes(`${surname}院`))) ||
      specParts.some((s) => userText.includes(s.trim()))
    )
  })
  if (docHits.length === 0 && asksSchedule) docHits = doctors
  if (docHits.length > 0) {
    const lines = ['📅 【醫師門診與排班資訊】（即時同步自診所排班表）']
    for (const d of docHits) {
      const note = d.note ? `｜備註：${d.note}` : ''
      lines.push(`• ${d.doctor_name}（${d.status || '正常看診'}）\n  專長：${d.specialty}\n  時段：${d.schedule}${note}`)
    }
    matchedParts.push(lines.join('\n'))
    sources.push('醫師門診與排班表')
  }

  const treatments = tableMap.treatments || []
  let trHits = treatments.filter((tr) => {
    const itemName = String(tr.item_name || '')
    const desc = String(tr.description || '')
    const tokens = itemName.split(/[、，,\s（）()/]/).filter((s) => s.trim().length >= 2)
    return (
      tokens.some((t) => userText.includes(t)) ||
      ['洗牙', '補牙', '蛀牙', '矯正', '隱適美', '植牙', '智齒', '拔牙'].some((k) => userText.includes(k) && (itemName + desc).includes(k))
    )
  })
  if (trHits.length === 0 && ['項目', '價目', '收費', '多少錢', '費用'].some((k) => userText.includes(k)) && !userText.includes('掛號費') && matchedParts.length === 0) {
    trHits = treatments.slice(0, 4)
  }
  if (trHits.length > 0) {
    const lines = ['🦷 【診療項目與費用說明】']
    for (const tr of trHits) {
      lines.push(`• ${tr.item_name}（${tr.category || ''}）\n  費用：${tr.fee_info}\n  說明：${tr.description || ''}（預估時間：${tr.duration || '依現場評估'}）`)
    }
    matchedParts.push(lines.join('\n'))
    sources.push('診療與自費項目表')
  }

  const faqs = tableMap.clinic_faq || []
  const faqHits = faqs.filter((fq) => {
    const kws = String(fq.keywords || '').split(',').map((s) => s.trim()).filter(Boolean)
    const qSegs = String(fq.question || '').split(/[？?、，,\s]/).filter((s) => s.length >= 2)
    return kws.some((k) => lower.includes(k.toLowerCase())) || qSegs.some((s) => userText.includes(s))
  })
  if (faqHits.length > 0) {
    const lines = ['💡 【診所常見問題說明】']
    for (const fq of faqHits.slice(0, 3)) {
      lines.push(`• ${fq.question}\n  ${fq.answer}`)
    }
    matchedParts.push(lines.join('\n'))
    sources.push('常見問題 FAQ')
  }

  // Custom user-created tables
  const words = (userText.match(/[\u4e00-\u9fff]{2,}|[a-zA-Z0-9]{2,}/g) || []).filter(
    (w) => !['請問', '可以', '怎麼', '什麼', '一下', '需要'].includes(w),
  )
  for (const [slug, rows] of Object.entries(tableMap)) {
    if (['doctors_schedule', 'treatments', 'clinic_faq', 'appointments'].includes(slug)) continue
    const hits = rows.filter((r) => {
      const blob = Object.values(r).join(' ').toLowerCase()
      return words.some((w) => blob.includes(w.toLowerCase()))
    })
    if (hits.length > 0) {
      const tName = tableNames[slug] || slug
      const lines = [`📋 【${tName} 查詢結果】`]
      for (const h of hits.slice(0, 3)) {
        lines.push('• ' + Object.entries(h).filter(([, v]) => String(v || '').trim()).map(([k, v]) => `${k}: ${v}`).join('｜'))
      }
      matchedParts.push(lines.join('\n'))
      sources.push(tName)
    }
  }

  const docScores = docs
    .map((doc) => ({
      doc,
      score: words.reduce((acc, w) => acc + (doc.title.includes(w) ? 2 : doc.content.includes(w) ? 1 : 0), 0),
    }))
    .filter((x) => x.score >= 2)
    .sort((a, b) => b.score - a.score)

  if (docScores.length > 0) {
    const top = docScores[0].doc
    matchedParts.push(`📄 【參考衛教文件：${top.title}】\n${top.content}`)
    sources.push(`知識庫：${top.title}`)
  }

  if (matchedParts.length > 0) {
    return {
      reply_text: `${matchedParts.join('\n\n')}\n\n如果需要幫您登記預約看診，或希望轉接櫃檯人員，請直接告訴我喔！`,
      should_handoff: false,
      priority: 'normal',
      handoff_reason: '',
      sources: Array.from(new Set(sources)),
    }
  }

  if (aiCfg.handoff_on_unknown !== false) {
    return {
      reply_text:
        '抱歉，我在診所目前的公開資料表與衛教知識庫中找不到確切的回覆依據。\n為了確保醫療資訊正確，我已自動將您的問題轉交給診所櫃檯人員親自為您回覆（AI 將先靜音）。',
      should_handoff: true,
      priority: 'normal',
      handoff_reason: '知識庫與資料表查無確切依據，依安全規則自動轉真人',
      sources: ['防幻覺轉真人保護'],
    }
  }

  return {
    reply_text: `不好意思，目前這個問題需要由診所人員為您確認。您可以回覆「找櫃檯」由專人為您處理，或致電 ${aiCfg.clinic_phone || '02-2771-8899'} 洽詢。`,
    should_handoff: false,
    priority: 'normal',
    handoff_reason: '',
    sources: ['標準導引回覆'],
  }
}

export async function generateAIReply(
  db: D1Database,
  conv: { id: number; channel: string; patient_name: string; intake_state: Record<string, unknown> },
  userText: string,
): Promise<AIResult> {
  const aiCfg = await getAISettings(db)
  const phone = String(aiCfg.clinic_phone || '02-2771-8899')

  const urgentHits = ((aiCfg.urgent_keywords as string[]) || []).filter((kw) => kw && userText.includes(kw))
  if (urgentHits.length > 0) {
    return {
      reply_text:
        `您好，偵測到您提到「${urgentHits.join('、')}」等需要優先關注的口腔/術後狀況！\n` +
        '基於醫療安全考量，我已立刻將對話標記為【高優先】並轉接給診所櫃檯與護理人員親自協助您（AI 將先靜音避免干擾）。\n' +
        `若目前症狀劇烈或持續大量出血，請立即致電診所專線 ${phone}，必要時請儘速前往急診就醫。`,
      should_handoff: true,
      priority: 'urgent',
      handoff_reason: `觸發牙科急症安全護欄（關鍵字：${urgentHits.join('、')}）`,
      sources: ['牙科醫療安全護欄'],
    }
  }

  const handoffHits = ((aiCfg.handoff_keywords as string[]) || []).filter((kw) => kw && userText.includes(kw))
  if (handoffHits.length > 0) {
    return {
      reply_text: `沒問題！我已經為您轉接給診所櫃檯真人人員，接下來將由專人在此為您服務（AI 會先暫停自動回覆）。\n若較緊急也歡迎直接致電 ${phone}。`,
      should_handoff: true,
      priority: 'normal',
      handoff_reason: `病患要求或觸發轉真人規則（關鍵字：${handoffHits.join('、')}）`,
      sources: ['轉真人規則'],
    }
  }

  const provider = String(aiCfg.provider || 'demo')
  if (provider === 'demo' || (provider === 'gemini' && !aiCfg.gemini_api_key) || (provider === 'openai_compatible' && !aiCfg.openai_base_url)) {
    const res = await demoRetrieveAndAnswer(db, conv, userText, aiCfg)
    res.reply_text = stripMarkdown(res.reply_text)
    return res
  }

  // Hybrid Hard-Data Mode: serve verbatim schedule/pricing directly from DB without LLM rewriting
  const hybridMode = aiCfg.hybrid_hard_data_mode !== false
  const isBookingActive =
    Boolean(conv.intake_state?.active) || ['預約', '掛號', '約診', '想看牙', '想約'].some((k) => userText.includes(k))
  if (hybridMode && !isBookingActive) {
    const hardDataKws = ['醫師', '醫生', '院長', '門診', '排班', '休診', '代診', '掛號費', '多少錢', '費用', '價目', '收費', '洗牙', '植牙', '矯正', '隱適美']
    if (hardDataKws.some((k) => userText.includes(k))) {
      const directRes = await demoRetrieveAndAnswer(db, conv, userText, aiCfg)
      if (!directRes.should_handoff) {
        directRes.reply_text = stripMarkdown(directRes.reply_text)
        directRes.sources.push('混合雙軌模式（硬數據直出原話）')
        return directRes
      }
    }
  }

  const { contextText, validCitations } = await buildClinicContext(db)
  const strictGate = aiCfg.strict_citation_gate !== false
  const citationRule = strictGate
    ? '- 【強制引用驗證已開啟】若你的回覆引用了上方資料表或知識文件，務必在回覆最後一行附上：CITED_IDS:[ID1,ID2]（僅可填入上方中括號內真實存在的 [ROW-...] 或 [DOC-...] 編號）；若為純打招呼或引導預約留資料請附上 CITED_IDS:[GREETING_OR_BOOKING]；若資料表與知識庫完全找不到依據，請勿自行推論並附上 [HANDOFF_REQUIRED]。\n'
    : ''
  const systemPrompt =
    `${aiCfg.system_prompt || ''}\n\n診所名稱：${aiCfg.clinic_name}\n診所電話：${phone}\n診所地址：${aiCfg.clinic_address}\n\n` +
    `以下是診所即時同步的資料表與衛教知識庫，請嚴格依據以下資料回答：\n${contextText}\n\n` +
    '【特別輸出規則】\n' +
    '- 若病患提供了完整的預約資料（姓名、電話、初/複診、看診項目、偏好時段），請在回覆最後附上一行純 JSON：\n' +
    '  BOOKING_JSON:{"patient_name":"...","phone":"...","visit_type":"初診或複診","treatment":"...","preferred_time":"..."}\n' +
    citationRule +
    '- 請一律使用純文字回覆，嚴禁輸出任何 Markdown 語法（例如 **粗體**、### 標題、反引號等）。\n' +
    '- 若查無資料且需轉真人，請在回覆最後加上：[HANDOFF_REQUIRED]'

  const recentRes = await db
    .prepare("SELECT sender_type, content FROM messages WHERE conversation_id = ? AND sender_type IN ('patient','ai') ORDER BY id DESC LIMIT 10")
    .bind(conv.id)
    .all<{ sender_type: string; content: string }>()
  const history = recentRes.results.reverse().map((m) => ({
    role: m.sender_type === 'patient' ? 'user' : 'assistant',
    content: m.content,
  }))

  let rawText = ''
  let srcLabel = ''
  try {
    if (provider === 'gemini') {
      const model = String(aiCfg.gemini_model || 'gemini-2.5-flash')
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(String(aiCfg.gemini_api_key))}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            system_instruction: { parts: [{ text: systemPrompt }] },
            contents: history.map((h) => ({ role: h.role === 'user' ? 'user' : 'model', parts: [{ text: h.content }] })),
            generationConfig: { temperature: 0.2 },
          }),
        },
      )
      if (!resp.ok) throw new Error(`Gemini HTTP ${resp.status}`)
      const data = (await resp.json()) as { candidates: Array<{ content: { parts: Array<{ text: string }> } }> }
      rawText = data.candidates[0].content.parts[0].text
      srcLabel = `Gemini (${model})`
    } else {
      const model = String(aiCfg.openai_model || 'gpt-4o-mini')
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (aiCfg.openai_api_key) headers.Authorization = `Bearer ${aiCfg.openai_api_key}`
      const resp = await fetch(`${String(aiCfg.openai_base_url).replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model,
          messages: [{ role: 'system', content: systemPrompt }, ...history],
          temperature: 0.2,
        }),
      })
      if (!resp.ok) throw new Error(`OpenAI HTTP ${resp.status}`)
      const data = (await resp.json()) as { choices: Array<{ message: { content: string } }> }
      rawText = data.choices[0].message.content
      srcLabel = `OpenAI 相容 (${model})`
    }
  } catch {
    const fb = await demoRetrieveAndAnswer(db, conv, userText, aiCfg)
    fb.sources.push('外部 LLM 呼叫失敗，自動降級')
    return fb
  }

  let shouldHandoff = false
  let handoffReason = ''
  let createdAppt: Record<string, unknown> | null = null

  if (rawText.includes('[HANDOFF_REQUIRED]')) {
    rawText = rawText.replace('[HANDOFF_REQUIRED]', '').trim()
    shouldHandoff = true
    handoffReason = 'AI 模型判定需由診所櫃檯人員接手處理'
  }
  const citedSources: string[] = []
  let hasValidCitation = false
  let isGreetingOrBooking = false
  const citeMatch = rawText.match(/CITED_IDS:\s*\[([^\]]*)\]/)
  if (citeMatch) {
    const rawIds = citeMatch[1]
      .split(',')
      .map((s) => s.trim().replace(/^["']|["']$/g, ''))
      .filter(Boolean)
    rawText = rawText.replace(/CITED_IDS:\s*\[[^\]]*\]/, '').trim()
    for (const cid of rawIds) {
      if (cid === 'GREETING_OR_BOOKING') {
        isGreetingOrBooking = true
      } else if (validCitations[cid]) {
        hasValidCitation = true
        citedSources.push(validCitations[cid])
      }
    }
  }

  const bm = rawText.match(/BOOKING_JSON:(\{.*\})/)
  if (bm) {
    try {
      const parsed = JSON.parse(bm[1]) as Record<string, string>
      createdAppt = await saveAppointmentRow(db, conv.id, conv.channel, conv.patient_name, parsed)
      rawText = rawText.slice(0, bm.index).trim()
      isGreetingOrBooking = true
    } catch {
      // ignore invalid booking json
    }
  }

  if (strictGate && !shouldHandoff && !hasValidCitation && !isGreetingOrBooking) {
    return {
      reply_text:
        '抱歉，為了確保醫療資訊 100% 準確，本系統未在診所審核資料中找到對應的引用依據。\n我已自動將您的問題轉交給診所櫃檯人員親自為您回覆（AI 將先靜音）。',
      should_handoff: true,
      priority: 'normal',
      handoff_reason: '強制引用驗證未通過（AI 無法提供合法資料庫來源編號），已攔截並轉真人',
      sources: ['強制引用驗證護欄'],
    }
  }

  return {
    reply_text: stripMarkdown(rawText),
    should_handoff: shouldHandoff,
    priority: 'normal',
    handoff_reason: handoffReason,
    sources: [srcLabel, ...(citedSources.length > 0 ? citedSources : ['即時診所資料表與知識庫'])],
    created_appointment: createdAppt,
  }
}
