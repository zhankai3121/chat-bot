import { hashPassword } from './crypto'
import type { Env } from './types'

export const DEFAULT_AI_SETTINGS = {
  provider: 'demo',
  clinic_name: '沐晴牙醫診所',
  clinic_phone: '02-2771-8899',
  clinic_address: '台北市大安區忠孝東路四段128號3樓（捷運忠孝敦化站3號出口步行2分鐘）',
  system_prompt:
    '你是沐晴牙醫診所的智能客服助理。請使用親切、專業的台灣繁體中文回答病患問題。\n' +
    '【嚴格醫療安全規範】\n' +
    '1. 只能依據診所提供的「資料表」與「衛教知識庫」內容回答，嚴禁自行捏造價格、醫師班表或療程效果。\n' +
    '2. 絕對不可代替醫師進行醫療診斷、開立處方或保證療效；自費項目須強調實際費用以醫師現場評估為準。\n' +
    '3. 若病患提及術後持續出血、劇烈疼痛、臉部腫脹、發燒、過敏、投訴或要求找真人/櫃檯，必須立即轉接櫃檯真人。\n' +
    '4. 若病患想預約看診，請依序收集：姓名、聯絡電話、初診/複診、看診項目/症狀簡述、偏好時段或醫師，並告知將由櫃檯確認後才算完成掛號。\n' +
    '5. 請一律使用純文字回覆，嚴禁使用任何 Markdown 語法（如 **粗體**、### 標題、反引號等），可使用【】與換行分段排版。',
  gemini_api_key: '',
  gemini_model: 'gemini-2.5-flash',
  openai_base_url: 'https://api.openai.com/v1',
  openai_api_key: '',
  openai_model: 'gpt-4o-mini',
  urgent_keywords: ['流血', '出血', '止不住血', '劇痛', '痛到睡不著', '臉腫', '腫起來', '發燒', '呼吸困難', '過敏', '急診', '化膿'],
  handoff_keywords: ['找真人', '轉真人', '找櫃檯', '轉櫃檯', '人工客服', '客訴', '投訴', '改時間', '取消預約', '找護理師'],
  handoff_on_unknown: true,
  strict_citation_gate: true,
  hybrid_hard_data_mode: true,
}

export const DEFAULT_CHANNEL_SETTINGS = {
  line_channel_secret: '',
  line_channel_access_token: '',
  fb_verify_token: 'dentflow_fb_verify_2026',
  fb_app_secret: '',
  fb_page_access_token: '',
}

let seededThisIsolate = false

export async function ensureSeeded(env: Env): Promise<void> {
  if (seededThisIsolate) return
  const db = env.DB
  const now = new Date().toISOString()

  const userCount = await db.prepare('SELECT COUNT(*) as c FROM users').first<{ c: number }>()
  if (!userCount || userCount.c === 0) {
    const adminPw = env.INIT_ADMIN_PASSWORD || crypto.randomUUID()
    const editorPw = env.INIT_EDITOR_PASSWORD || crypto.randomUUID()
    const agentPw = env.INIT_AGENT_PASSWORD || crypto.randomUUID()

    const [hAdmin, hEditor, hAgent] = await Promise.all([
      hashPassword(adminPw),
      hashPassword(editorPw),
      hashPassword(agentPw),
    ])

    await db.batch([
      db
        .prepare('INSERT INTO users (username, display_name, role, password_hash, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)')
        .bind('admin', '林院長（系統管理員）', 'admin', hAdmin, now),
      db
        .prepare('INSERT INTO users (username, display_name, role, password_hash, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)')
        .bind('editor', '陳行政（資料維護）', 'editor', hEditor, now),
      db
        .prepare('INSERT INTO users (username, display_name, role, password_hash, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)')
        .bind('agent', '張護理師（櫃檯客服）', 'agent', hAgent, now),
    ])
  }

  const aiSetting = await db.prepare("SELECT key FROM system_settings WHERE key = 'ai_settings'").first()
  if (!aiSetting) {
    await db
      .prepare('INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)')
      .bind('ai_settings', JSON.stringify(DEFAULT_AI_SETTINGS), now)
      .run()
  }
  const chSetting = await db.prepare("SELECT key FROM system_settings WHERE key = 'channel_settings'").first()
  if (!chSetting) {
    await db
      .prepare('INSERT INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)')
      .bind('channel_settings', JSON.stringify(DEFAULT_CHANNEL_SETTINGS), now)
      .run()
  }

  const tblCount = await db.prepare('SELECT COUNT(*) as c FROM dynamic_tables').first<{ c: number }>()
  if (!tblCount || tblCount.c === 0) {
    const tablesSeed = [
      {
        slug: 'doctors_schedule',
        name: '醫師門診與排班表',
        description: '即時維護醫師看診時段、專長與休診/代診異動，修改後 AI 立即同步回答。',
        ai_readable: 1,
        cols: [
          { key: 'doctor_name', label: '醫師姓名', type: 'text', required: true },
          { key: 'specialty', label: '專長項目', type: 'text', required: true },
          { key: 'schedule', label: '看診時段', type: 'text', required: true },
          { key: 'status', label: '出診狀態', type: 'select', options: ['正常看診', '本週休診', '僅接受預約'], required: true },
          { key: 'note', label: '異動備註', type: 'text', required: false },
        ],
        rows: [
          {
            doctor_name: '林柏宇 院長',
            specialty: '微創植牙、全口重建、複雜智齒拔除',
            schedule: '週一、週三、週五 早診(09:30-12:30) / 午診(14:00-17:30)',
            status: '正常看診',
            note: '植牙評估建議提前預約',
          },
          {
            doctor_name: '蘇雅婷 醫師',
            specialty: '隱形矯正（隱適美）、兒童牙科、美學貼片',
            schedule: '週二、週四 午診(14:00-17:30) / 晚診(18:30-21:00)；週六早診',
            status: '正常看診',
            note: '週六門診名額較緊，建議提早一週預約',
          },
          {
            doctor_name: '陳冠廷 醫師',
            specialty: '一般牙科、顯微根管治療、洗牙與牙周照護',
            schedule: '週一至週五 晚診(18:30-21:00)；週六午診(14:00-17:30)',
            status: '正常看診',
            note: '本週四晚診進修休診，由蘇醫師代診',
          },
        ],
      },
      {
        slug: 'treatments',
        name: '診療與自費項目表',
        description: '維護洗牙、補牙、植牙、矯正等療程說明與收費政策。',
        ai_readable: 1,
        cols: [
          { key: 'item_name', label: '診療項目', type: 'text', required: true },
          { key: 'category', label: '健保/自費', type: 'select', options: ['健保給付', '自費療程', '健保/自費皆有'], required: true },
          { key: 'fee_info', label: '費用說明', type: 'text', required: true },
          { key: 'duration', label: '預估時間', type: 'text', required: false },
          { key: 'description', label: '療程說明與注意事項', type: 'textarea', required: false },
        ],
        rows: [
          {
            item_name: '健保洗牙與口腔檢查',
            category: '健保給付',
            fee_info: '健保掛號費 200 元（滿 13 歲每半年可享一次健保洗牙）',
            duration: '約 30 分鐘',
            description: '含全口超音波洗牙、牙周檢查與蛀牙篩檢，請攜帶健保卡。',
          },
          {
            item_name: '一般補牙 / 蛀牙治療',
            category: '健保給付',
            fee_info: '健保掛號費 200 元（若蛀牙範圍較大需陶瓷嵌體則屬自費，現場說明）',
            duration: '約 30-45 分鐘',
            description: '依蛀牙深度以樹脂填補，醫師會先拍攝 X 光確認牙神經狀況。',
          },
          {
            item_name: '隱形矯正（隱適美）諮詢',
            category: '自費療程',
            fee_info: '首次口掃諮詢費 1,000 元（確定療程可全額折抵）；整體療程費用須由醫師口掃評估後報價',
            duration: '約 45-60 分鐘',
            description: '包含 3D 數位口內掃描與初步矯正計畫說明，由蘇雅婷醫師親自評估。',
          },
          {
            item_name: '人工植牙評估',
            category: '自費療程',
            fee_info: '含 3D 電腦斷層評估，實際植牙費用依骨質條件與植體品牌由院長現場評估報價',
            duration: '約 45 分鐘',
            description: '評估缺牙區齒槽骨厚度、是否需補骨粉，並提供完整治療期程說明。',
          },
          {
            item_name: '智齒拔除（含水平阻生智齒）',
            category: '健保/自費皆有',
            fee_info: '單純拔牙屬健保給付（掛號費 200 元）；膠原蛋白等輔助敷料為自費選配',
            duration: '約 30-60 分鐘',
            description: '複雜水平智齒建議預約林柏宇院長門診，術前會先拍全口 X 光評估神經位置。',
          },
        ],
      },
      {
        slug: 'clinic_faq',
        name: '常見問題 FAQ',
        description: '櫃檯最常被問到的初診須知、交通停車、掛號費與付款方式標準回覆。',
        ai_readable: 1,
        cols: [
          { key: 'category', label: '分類', type: 'select', options: ['掛號與費用', '交通與停車', '診療與衛教', '其他'], required: true },
          { key: 'question', label: '常見問題', type: 'text', required: true },
          { key: 'answer', label: '標準回覆內容', type: 'textarea', required: true },
          { key: 'keywords', label: '檢索關鍵字', type: 'text', required: false },
        ],
        rows: [
          {
            category: '掛號與費用',
            question: '初診需要帶什麼？掛號費多少？',
            answer: '初診請攜帶【健保卡】與【身分證】（兒童請帶戶口名簿或健保卡），並建議提前 10 分鐘到診所填寫初診資料表。一般健保門診掛號費為 200 元。',
            keywords: '初診,健保卡,掛號費,帶什麼,費用',
          },
          {
            category: '交通與停車',
            question: '診所地址在哪裡？附近好停車嗎？',
            answer: '沐晴牙醫診所位於台北市大安區忠孝東路四段128號3樓（捷運忠孝敦化站3號出口步行2分鐘）。開車可停放於斜對面「敦南地下停車場」或後方嘟嘟房停車場，步行約3分鐘。',
            keywords: '地址,停車,捷運,交通,怎麼去,在哪',
          },
          {
            category: '掛號與費用',
            question: '營業時間與休診日是什麼時候？',
            answer: '看診時間為週一至週五 09:30-12:30、14:00-17:30、18:30-21:00；週六 09:30-12:30、14:00-17:30；週日及國定假日固定休診。',
            keywords: '營業時間,看診時間,幾點開,休診,週日,週六',
          },
          {
            category: '其他',
            question: '可以用刷卡或 LINE Pay 嗎？',
            answer: '可以！本診所支援現金、信用卡（VISA/Master/JCB）、Apple Pay 與 LINE Pay，自費療程亦可提供分期方案說明。',
            keywords: '刷卡,付款,LINE Pay,現金,分期',
          },
        ],
      },
      {
        slug: 'appointments',
        name: '預約與回電登記表',
        description: '由 AI 自動收集病患預約資訊後寫入，供櫃檯核對 HIS 並聯絡確認。',
        ai_readable: 0,
        cols: [
          { key: 'patient_name', label: '病患姓名', type: 'text', required: true },
          { key: 'phone', label: '聯絡電話', type: 'phone', required: true },
          { key: 'visit_type', label: '初診/複診', type: 'select', options: ['初診', '複診'], required: true },
          { key: 'treatment', label: '看診項目/症狀', type: 'text', required: true },
          { key: 'preferred_time', label: '偏好醫師與時段', type: 'text', required: true },
          { key: 'channel', label: '來源渠道', type: 'select', options: ['LINE', 'FB 粉專', '網頁模擬', '櫃檯手動'], required: true },
          { key: 'confirm_status', label: '櫃檯確認狀態', type: 'select', options: ['待櫃檯確認', '已確認掛號', '已聯絡改期', '已取消'], required: true },
          { key: 'note', label: '櫃檯備註', type: 'text', required: false },
        ],
        rows: [
          {
            patient_name: '李佳穎',
            phone: '0912-345-678',
            visit_type: '初診',
            treatment: '健保洗牙與右側後牙偶爾敏感檢查',
            preferred_time: '本週五晚診（陳冠廷醫師）',
            channel: 'LINE',
            confirm_status: '待櫃檯確認',
            note: 'AI 收集完成，待櫃檯致電確認時段',
          },
          {
            patient_name: '張志豪',
            phone: '0988-221-456',
            visit_type: '複診',
            treatment: '隱形矯正（隱適美）口掃評估',
            preferred_time: '下週二晚診（蘇雅婷醫師）',
            channel: 'FB 粉專',
            confirm_status: '已確認掛號',
            note: '已登錄 HIS 並傳送提醒',
          },
        ],
      },
    ]

    for (const t of tablesSeed) {
      const res = await db
        .prepare(
          'INSERT INTO dynamic_tables (slug, name, description, columns_schema, is_system, ai_readable, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)',
        )
        .bind(t.slug, t.name, t.description, JSON.stringify(t.cols), t.ai_readable, now, now)
        .run()
      const tableId = res.meta.last_row_id
      for (const r of t.rows) {
        await db
          .prepare('INSERT INTO dynamic_rows (table_id, data, created_at, updated_at) VALUES (?, ?, ?, ?)')
          .bind(tableId, JSON.stringify(r), now, now)
          .run()
      }
    }
  }

  const docCount = await db.prepare('SELECT COUNT(*) as c FROM knowledge_docs').first<{ c: number }>()
  if (!docCount || docCount.c === 0) {
    const docs = [
      {
        title: '拔牙與植牙術後照護須知',
        category: '術後衛教',
        content:
          '1. 咬緊紗布 40-60 分鐘止血，期間口水請直接吞嚥，切勿用力吐口水或使用吸管，以免血塊脫落造成再次出血。\n' +
          '2. 術後 48 小時內可間歇冰敷臉頰（冰敷 15 分鐘、休息 15 分鐘）減緩腫脹；48 小時後改為溫熱敷。\n' +
          '3. 請按醫師指示按時服用消炎止痛藥與抗生素，切勿自行停藥。\n' +
          '4. 術後一週內避免吸菸、飲酒、食用過熱或辛辣刺激食物。\n' +
          '5. 若出現紗布咬滿 2 小時仍大量鮮血不止、劇烈疼痛、發燒或臉部嚴重腫大，請立即聯繫診所或前往急診。',
      },
      {
        title: '兒童塗氟與健保牙科補助說明',
        category: '健保衛教',
        content:
          '1. 未滿 6 歲兒童每半年可享一次健保免費塗氟，請攜帶健保卡與兒童健康手冊。\n' +
          '2. 國小一至六年級學童享有第一大臼齒「窩溝封填」健保補助。\n' +
          '3. 孕婦每 90 天可享一次健保洗牙與牙周照護。\n' +
          '4. 本診所蘇雅婷醫師專精兒童牙科，歡迎提前預約。',
      },
      {
        title: '隱形矯正（隱適美）常見問答與流程',
        category: '療程衛教',
        content:
          '1. 流程：初診口內掃描與 X 光檢查 → 醫師製作 3D 模擬動畫（ClinCheck）→ 客製牙套 → 每 6-8 週回診追蹤一次。\n' +
          '2. 配戴時間：每日需配戴 20-22 小時，僅進食與刷牙時取下。\n' +
          '3. 療程時間依齒列複雜度約 1 年至 2 年半不等，實際費用與期程需由醫師現場評估報價。',
      },
    ]
    for (const d of docs) {
      await db
        .prepare('INSERT INTO knowledge_docs (title, category, content, is_enabled, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)')
        .bind(d.title, d.category, d.content, now, now)
        .run()
    }
  }

  const convCount = await db.prepare('SELECT COUNT(*) as c FROM conversations').first<{ c: number }>()
  if (!convCount || convCount.c === 0) {
    const c1 = await db
      .prepare(
        'INSERT INTO conversations (channel, external_user_id, patient_name, status, priority, handoff_reason, unread_count, intake_state, last_message_preview, last_message_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind('line', 'U_demo_line_001', '李佳穎', 'ai_active', 'normal', '', 0, '{}', '請問洗牙要多少錢？初診要帶什麼？', now, now)
      .run()
    const c2 = await db
      .prepare(
        'INSERT INTO conversations (channel, external_user_id, patient_name, status, priority, handoff_reason, unread_count, intake_state, last_message_preview, last_message_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .bind(
        'facebook',
        'FB_demo_002',
        '陳建宏',
        'needs_human',
        'urgent',
        '觸發牙科急症安全護欄（關鍵字：流血、臉腫）',
        1,
        '{}',
        '我昨天下午拔完右下智齒，今天早上起來傷口還在流血而且臉腫很大',
        now,
        now,
      )
      .run()

    const c1Id = c1.meta.last_row_id
    const c2Id = c2.meta.last_row_id
    await db.batch([
      db
        .prepare('INSERT INTO messages (conversation_id, sender_type, sender_name, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(c1Id, 'patient', '李佳穎', '請問洗牙要多少錢？初診要帶什麼？', '{}', now),
      db
        .prepare('INSERT INTO messages (conversation_id, sender_type, sender_name, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(
          c1Id,
          'ai',
          '沐晴 AI 助理',
          '您好！健保洗牙與口腔檢查屬於健保給付項目，掛號費為 200 元（滿 13 歲每半年可享一次健保洗牙）。\n初診請攜帶【健保卡】與【身分證】，並建議提前 10 分鐘到診所填寫資料表。\n請問需要幫您協助登記預約洗牙時段嗎？',
          JSON.stringify({ sources: ['診療與自費項目表', '常見問題 FAQ'] }),
          now,
        ),
      db
        .prepare('INSERT INTO messages (conversation_id, sender_type, sender_name, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(c2Id, 'patient', '陳建宏', '我昨天下午拔完右下智齒，今天早上起來傷口還在流血而且臉腫很大', '{}', now),
      db
        .prepare('INSERT INTO messages (conversation_id, sender_type, sender_name, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(
          c2Id,
          'system',
          '系統安全護欄',
          '偵測到牙科急症關鍵字（流血、臉腫），已自動升級為【高優先待真人處理】並暫停 AI 自動回覆。',
          '{}',
          now,
        ),
      db
        .prepare('INSERT INTO messages (conversation_id, sender_type, sender_name, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(
          c2Id,
          'ai',
          '沐晴 AI 助理',
          '陳先生您好，聽到您拔牙後仍有出血與明顯腫脹，這需要由專業人員優先為您確認狀況！\n我已立刻通知櫃檯護理人員為您接手處理（AI 將先靜音避免干擾）。\n若目前鮮血大量湧出無法止血，請先咬緊無菌紗布並直接撥打診所專線 02-2771-8899，必要時請儘速就醫。',
          JSON.stringify({ handoff: true, priority: 'urgent' }),
          now,
        ),
    ])
  }

  seededThisIsolate = true
}
