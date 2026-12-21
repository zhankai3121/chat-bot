import { generateAIReply, getAISettings } from '../_lib/ai'
import { hashPassword, signJwt, verifyFbHmac, verifyJwt, verifyLineHmac, verifyPassword } from '../_lib/crypto'
import { DEFAULT_CHANNEL_SETTINGS, ensureSeeded } from '../_lib/seed'
import type { D1Database, DBUser, Env, PagesContext } from '../_lib/types'

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  })
}

function err(detail: string, status = 400): Response {
  return json({ detail }, status)
}

function maskSecret(s: string): string {
  if (!s) return ''
  if (s.length <= 8) return '****'
  return `${s.slice(0, 4)}****${s.slice(-4)}`
}

async function logAudit(
  db: D1Database,
  user: DBUser | null,
  action: string,
  target = '',
  detail = '',
  beforeData: Record<string, unknown> | null = null,
  afterData: Record<string, unknown> | null = null,
) {
  await db
    .prepare(
      'INSERT INTO audit_logs (user_id, username, action, target, detail, before_data, after_data, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(
      user ? user.id : null,
      user ? user.username : 'system',
      action,
      target,
      detail,
      beforeData ? JSON.stringify(beforeData) : null,
      afterData ? JSON.stringify(afterData) : null,
      new Date().toISOString(),
    )
    .run()
}

async function getChannelSettings(db: D1Database): Promise<Record<string, string>> {
  const row = await db.prepare("SELECT value FROM system_settings WHERE key = 'channel_settings'").first<{ value: string }>()
  if (!row) return { ...DEFAULT_CHANNEL_SETTINGS }
  try {
    return { ...DEFAULT_CHANNEL_SETTINGS, ...JSON.parse(row.value) }
  } catch {
    return { ...DEFAULT_CHANNEL_SETTINGS }
  }
}

const NON_TEXT_LABELS: Record<string, string> = {
  sticker: '【傳送了一張貼圖】',
  image: '【傳送了一張圖片】',
  video: '【傳送了一段影片】',
  audio: '【傳送了一則語音訊息】',
  file: '【傳送了一個檔案】',
  location: '【傳送了位置資訊】',
}

function buildNonTextFriendlyReply(mediaType: string): string {
  if (mediaType === 'sticker') {
    return (
      '收到您的貼圖了！😊\n' +
      '我目前主要是透過文字為您查詢醫師排班、診療費用、衛教須知或協助登記預約。\n' +
      '請問今天有什麼我可以幫忙的嗎？'
    )
  }
  if (mediaType === 'image' || mediaType === 'video') {
    return (
      '您好，目前智能客服尚無法直接辨識圖片或影片內容（若涉及口腔患部照片，也建議由醫師與護理人員親自確認會更安全喔！）。\n' +
      '請以文字簡述您的問題，或直接輸入「找櫃檯」由診所專人為您服務。'
    )
  }
  return (
    '您好，目前智能客服僅支援文字訊息查詢（暫無法讀取語音、檔案或位置訊息）。\n' +
    '請以文字輸入您的問題，或輸入「找櫃檯」由診所專人協助您！'
  )
}

async function fetchLineProfileName(accessToken: string, userId: string): Promise<string | null> {
  if (!accessToken || !userId || userId.startsWith('sim_')) return null
  try {
    const r = await fetch(`https://api.line.me/v2/bot/profile/${encodeURIComponent(userId)}`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    })
    if (r.ok) {
      const data = (await r.json()) as { displayName?: string }
      const name = (data.displayName || '').trim()
      return name ? name.slice(0, 120) : null
    }
  } catch {
    // gracefully fall back on timeout/network errors
  }
  return null
}

async function sendLineMessage(accessToken: string, userId: string, text: string, replyToken?: string | null) {
  if (!accessToken) return { status: 'skipped', reason: 'LINE Token 未設定' }
  const headers = { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' }
  const messages = [{ type: 'text', text: text.slice(0, 5000) }]
  if (replyToken) {
    const r = await fetch('https://api.line.me/v2/bot/message/reply', {
      method: 'POST',
      headers,
      body: JSON.stringify({ replyToken, messages }),
    })
    if (r.ok) return { status: 'sent', mode: 'reply_api_free' }
  }
  const r = await fetch('https://api.line.me/v2/bot/message/push', {
    method: 'POST',
    headers,
    body: JSON.stringify({ to: userId, messages }),
  })
  return r.ok ? { status: 'sent', mode: 'push_api' } : { status: 'error', detail: (await r.text()).slice(0, 200) }
}

async function sendFbMessage(pageToken: string, psid: string, text: string) {
  if (!pageToken) return { status: 'skipped', reason: 'FB Token 未設定' }
  const r = await fetch(`https://graph.facebook.com/v21.0/me/messages?access_token=${encodeURIComponent(pageToken)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipient: { id: psid }, messaging_type: 'RESPONSE', message: { text: text.slice(0, 2000) } }),
  })
  return r.ok ? { status: 'sent', mode: 'fb_send_api' } : { status: 'error', detail: (await r.text()).slice(0, 200) }
}

function serializeUser(u: DBUser) {
  return {
    id: u.id,
    username: u.username,
    display_name: u.display_name,
    role: u.role,
    is_active: Boolean(u.is_active),
    created_at: u.created_at,
    last_login_at: u.last_login_at,
  }
}

function serializeConv(c: Record<string, unknown>) {
  return {
    ...c,
    intake_state: typeof c.intake_state === 'string' ? JSON.parse(c.intake_state || '{}') : c.intake_state || {},
  }
}

function serializeMsg(m: Record<string, unknown>) {
  return {
    ...m,
    meta: typeof m.meta === 'string' ? JSON.parse(m.meta || '{}') : m.meta || {},
  }
}

async function authenticate(request: Request, env: Env): Promise<DBUser | null> {
  const authHeader = request.headers.get('Authorization') || ''
  if (!authHeader.startsWith('Bearer ')) return null
  const secret = env.JWT_SECRET
  if (!secret) return null
  const payload = await verifyJwt(authHeader.slice(7).trim(), secret)
  if (!payload || !payload.sub) return null
  const user = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(Number(payload.sub)).first<DBUser>()
  if (!user || !user.is_active) return null
  return user
}

async function processInbound(
  db: D1Database,
  channel: string,
  externalUserId: string,
  patientName: string,
  content: string,
  replyToken?: string | null,
  mediaType?: string | null,
) {
  const now = new Date().toISOString()
  let conv = await db
    .prepare('SELECT * FROM conversations WHERE channel = ? AND external_user_id = ?')
    .bind(channel, externalUserId)
    .first<Record<string, unknown>>()

  const chCfg = await getChannelSettings(db)
  let resolvedName = conv ? String(conv.patient_name || '') : patientName || '訪客病患'
  const needsProfileLookup =
    channel === 'line' &&
    !externalUserId.startsWith('sim_') &&
    (!conv || resolvedName === '訪客病患' || resolvedName.startsWith('LINE 病患'))
  if (needsProfileLookup) {
    const fetched = await fetchLineProfileName(chCfg.line_channel_access_token || '', externalUserId)
    if (fetched) resolvedName = fetched
  }

  if (!conv) {
    const initPreview = mediaType ? NON_TEXT_LABELS[mediaType] || `【傳送了 ${mediaType} 訊息】` : content
    const res = await db
      .prepare(
        'INSERT INTO conversations (channel, external_user_id, patient_name, status, priority, handoff_reason, unread_count, intake_state, last_message_preview, last_message_at, created_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)',
      )
      .bind(channel, externalUserId, resolvedName, 'ai_active', 'normal', '', '{}', initPreview.slice(0, 200), now, now)
      .run()
    conv = await db.prepare('SELECT * FROM conversations WHERE id = ?').bind(res.meta.last_row_id).first<Record<string, unknown>>()
  } else {
    if (resolvedName && resolvedName !== conv.patient_name && (conv.patient_name === '訪客病患' || String(conv.patient_name || '').startsWith('LINE 病患'))) {
      await db.prepare('UPDATE conversations SET patient_name = ? WHERE id = ?').bind(resolvedName, conv.id).run()
      conv.patient_name = resolvedName
    }
    if (conv.status === 'resolved') {
      await db
        .prepare("UPDATE conversations SET status = 'ai_active', priority = 'normal', handoff_reason = '', assigned_agent_id = NULL, assigned_agent_name = NULL WHERE id = ?")
        .bind(conv.id)
        .run()
      conv.status = 'ai_active'
    }
  }

  const convId = Number(conv!.id)
  const pName = String(conv!.patient_name || resolvedName || '訪客病患')
  const displayContent = mediaType ? NON_TEXT_LABELS[mediaType] || `【傳送了 ${mediaType} 訊息】` : content
  const pMsgMeta: Record<string, unknown> = { channel }
  if (mediaType) pMsgMeta.media_type = mediaType
  const pMsgRes = await db
    .prepare('INSERT INTO messages (conversation_id, sender_type, sender_name, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(convId, 'patient', pName, displayContent, JSON.stringify(pMsgMeta), now)
    .run()

  await db
    .prepare('UPDATE conversations SET last_message_preview = ?, last_message_at = ?, unread_count = unread_count + 1 WHERE id = ?')
    .bind(displayContent.slice(0, 200), now, convId)
    .run()

  const patientMsg = await db.prepare('SELECT * FROM messages WHERE id = ?').bind(pMsgRes.meta.last_row_id).first<Record<string, unknown>>()

  // AI stays strictly silent when needs_human or human_active
  if (conv!.status === 'needs_human' || conv!.status === 'human_active') {
    const fresh = await db.prepare('SELECT * FROM conversations WHERE id = ?').bind(convId).first<Record<string, unknown>>()
    return { conversation: serializeConv(fresh!), patient_message: serializeMsg(patientMsg!), ai_message: null, ai_muted: true }
  }

  // Friendly plain-text prompt for stickers, images, videos, audio, files, or location
  if (mediaType) {
    const friendlyText = buildNonTextFriendlyReply(mediaType)
    const afterNow = new Date().toISOString()
    const aiMsgRes = await db
      .prepare('INSERT INTO messages (conversation_id, sender_type, sender_name, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(convId, 'ai', '沐晴 AI 助理', friendlyText, JSON.stringify({ sources: ['非文字訊息友善引導'], media_type: mediaType }), afterNow)
      .run()
    await db
      .prepare('UPDATE conversations SET last_message_preview = ?, last_message_at = ?, unread_count = 0 WHERE id = ?')
      .bind(friendlyText.slice(0, 200), afterNow, convId)
      .run()
    if (channel === 'line' && replyToken) {
      await sendLineMessage(chCfg.line_channel_access_token || '', externalUserId, friendlyText, replyToken)
    } else if (channel === 'facebook' && !externalUserId.startsWith('sim_')) {
      await sendFbMessage(chCfg.fb_page_access_token || '', externalUserId, friendlyText)
    }
    const freshConv = await db.prepare('SELECT * FROM conversations WHERE id = ?').bind(convId).first<Record<string, unknown>>()
    const aiMsg = await db.prepare('SELECT * FROM messages WHERE id = ?').bind(aiMsgRes.meta.last_row_id).first<Record<string, unknown>>()
    return {
      conversation: serializeConv(freshConv!),
      patient_message: serializeMsg(patientMsg!),
      ai_message: serializeMsg(aiMsg!),
      ai_muted: false,
      appointment_created: null,
    }
  }

  const aiRes = await generateAIReply(
    db,
    {
      id: convId,
      channel,
      patient_name: pName,
      intake_state: JSON.parse(String(conv!.intake_state || '{}')),
    },
    content,
  )

  const afterNow = new Date().toISOString()
  if (aiRes.updated_intake_state !== undefined) {
    await db.prepare('UPDATE conversations SET intake_state = ? WHERE id = ?').bind(JSON.stringify(aiRes.updated_intake_state), convId).run()
  }

  if (aiRes.should_handoff) {
    await db
      .prepare("UPDATE conversations SET status = 'needs_human', priority = ?, handoff_reason = ? WHERE id = ?")
      .bind(aiRes.priority, aiRes.handoff_reason, convId)
      .run()
    await db
      .prepare('INSERT INTO messages (conversation_id, sender_type, sender_name, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(convId, 'system', '系統安全護欄', `${aiRes.handoff_reason}，已切換為【待真人處理】並暫停 AI 自動回覆。`, JSON.stringify({ priority: aiRes.priority }), afterNow)
      .run()
  }

  const aiMsgRes = await db
    .prepare('INSERT INTO messages (conversation_id, sender_type, sender_name, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(
      convId,
      'ai',
      '沐晴 AI 助理',
      aiRes.reply_text,
      JSON.stringify({
        sources: aiRes.sources,
        handoff: aiRes.should_handoff,
        priority: aiRes.priority,
        appointment_created: aiRes.created_appointment || null,
      }),
      afterNow,
    )
    .run()

  await db
    .prepare('UPDATE conversations SET last_message_preview = ?, last_message_at = ?, unread_count = CASE WHEN ? THEN unread_count ELSE 0 END WHERE id = ?')
    .bind(aiRes.reply_text.slice(0, 200), afterNow, aiRes.should_handoff ? 1 : 0, convId)
    .run()

  if (channel === 'line' && replyToken) {
    await sendLineMessage(chCfg.line_channel_access_token || '', externalUserId, aiRes.reply_text, replyToken)
  } else if (channel === 'facebook' && !externalUserId.startsWith('sim_')) {
    await sendFbMessage(chCfg.fb_page_access_token || '', externalUserId, aiRes.reply_text)
  }

  const freshConv = await db.prepare('SELECT * FROM conversations WHERE id = ?').bind(convId).first<Record<string, unknown>>()
  const aiMsg = await db.prepare('SELECT * FROM messages WHERE id = ?').bind(aiMsgRes.meta.last_row_id).first<Record<string, unknown>>()
  return {
    conversation: serializeConv(freshConv!),
    patient_message: serializeMsg(patientMsg!),
    ai_message: serializeMsg(aiMsg!),
    ai_muted: false,
    appointment_created: aiRes.created_appointment || null,
  }
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const { request, env } = context
  const db = env.DB
  const url = new URL(request.url)
  const path = url.pathname.replace(/^\/api/, '') || '/'
  const method = request.method.toUpperCase()

  try {
    await ensureSeeded(env)

    // 1. Health
    if (path === '/health' && method === 'GET') {
      return json({ status: 'ok', app: 'DentFlow AI — 牙醫智能客服中台 (Cloudflare Pages)', demo_mode: false })
    }

    // 2. Public Webhooks (Fail-Closed!)
    if (path === '/webhooks/line' && method === 'POST') {
      const raw = new Uint8Array(await request.arrayBuffer())
      const chCfg = await getChannelSettings(db)
      const secret = chCfg.line_channel_secret || ''
      if (!secret) return err('LINE Channel Secret 尚未設定，已拒絕未簽章請求', 503)
      const sig = request.headers.get('X-Line-Signature') || ''
      if (!(await verifyLineHmac(raw, sig, secret))) return err('Invalid LINE signature', 401)
      const body = JSON.parse(new TextDecoder().decode(raw) || '{}') as { events?: Array<Record<string, unknown>> }
      let processed = 0
      for (const ev of body.events || []) {
        const msg = ev.message as Record<string, string> | undefined
        const src = ev.source as Record<string, string> | undefined
        if (ev.type === 'message' && msg) {
          const uid = src?.userId || 'unknown_line_user'
          const fallbackName = `LINE 病患 (${uid.slice(-4)})`
          const replyTok = String(ev.replyToken || '')
          if (msg.type === 'text' && msg.text?.trim()) {
            await processInbound(db, 'line', uid, fallbackName, msg.text.trim(), replyTok)
            processed++
          } else if (['sticker', 'image', 'video', 'audio', 'file', 'location'].includes(msg.type || '')) {
            await processInbound(db, 'line', uid, fallbackName, '', replyTok, msg.type)
            processed++
          }
        }
      }
      return json({ ok: true, processed })
    }

    if (path === '/webhooks/facebook' && method === 'GET') {
      const chCfg = await getChannelSettings(db)
      const mode = url.searchParams.get('hub.mode')
      const token = url.searchParams.get('hub.verify_token')
      const challenge = url.searchParams.get('hub.challenge')
      if (mode === 'subscribe' && token === chCfg.fb_verify_token && challenge !== null) {
        return new Response(challenge, { status: 200, headers: { 'Content-Type': 'text/plain' } })
      }
      return err('Facebook Webhook verification failed', 403)
    }

    if (path === '/webhooks/facebook' && method === 'POST') {
      const raw = new Uint8Array(await request.arrayBuffer())
      const chCfg = await getChannelSettings(db)
      const appSecret = chCfg.fb_app_secret || ''
      if (!appSecret) return err('Facebook App Secret 尚未設定，已拒絕未簽章請求', 503)
      const sig = request.headers.get('X-Hub-Signature-256') || ''
      if (!(await verifyFbHmac(raw, sig, appSecret))) return err('Invalid Facebook signature', 401)
      const body = JSON.parse(new TextDecoder().decode(raw) || '{}') as { entry?: Array<{ messaging?: Array<Record<string, unknown>> }> }
      let processed = 0
      for (const entry of body.entry || []) {
        for (const m of entry.messaging || []) {
          const msg = m.message as { text?: string; is_echo?: boolean; sticker_id?: number; attachments?: Array<{ type?: string }> } | undefined
          const sender = m.sender as { id?: string } | undefined
          if (!msg || msg.is_echo) continue
          const sid = sender?.id || 'unknown_fb_user'
          const fallbackName = `FB 訪客 (${sid.slice(-4)})`
          if (msg.text?.trim()) {
            await processInbound(db, 'facebook', sid, fallbackName, msg.text.trim(), null)
            processed++
          } else if (msg.attachments && msg.attachments.length > 0) {
            const rawType = msg.attachments[0].type || 'image'
            const media = msg.sticker_id
              ? 'sticker'
              : ['image', 'video', 'audio', 'file', 'location'].includes(rawType)
                ? rawType
                : 'image'
            await processInbound(db, 'facebook', sid, fallbackName, '', null, media)
            processed++
          }
        }
      }
      return json({ ok: true, processed })
    }

    // 3. Login (D1-backed rate limiting: max 5 failures per 15 min per CF-Connecting-IP)
    if (path === '/auth/login' && method === 'POST') {
      if (!env.JWT_SECRET) return err('伺服器尚未設定 JWT_SECRET 安全金鑰', 500)
      const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() || 'unknown'
      const nowSec = Math.floor(Date.now() / 1000)
      const cutoff = nowSec - 900
      await db.prepare('DELETE FROM login_attempts WHERE attempted_at < ?').bind(cutoff).run()
      const cnt = await db.prepare('SELECT COUNT(*) as c FROM login_attempts WHERE ip = ? AND attempted_at >= ?').bind(ip, cutoff).first<{ c: number }>()
      if ((cnt?.c || 0) >= 5) {
        return err('登入失敗次數過多，基於安全考量已暫時鎖定 15 分鐘，請稍後再試', 429)
      }

      const body = (await request.json()) as { username?: string; password?: string }
      const uname = (body.username || '').trim()
      const pw = body.password || ''
      const user = await db.prepare('SELECT * FROM users WHERE username = ?').bind(uname).first<DBUser>()
      if (!user || !(await verifyPassword(pw, user.password_hash))) {
        await db.prepare('INSERT INTO login_attempts (ip, attempted_at) VALUES (?, ?)').bind(ip, nowSec).run()
        await logAudit(db, null, 'auth.login_failed', `ip:${ip}`, `嘗試登入帳號 ${uname} 失敗`)
        return err('帳號或密碼錯誤', 401)
      }
      if (!user.is_active) return err('此帳號已被管理員停用，請聯繫診所管理員', 403)

      await db.prepare('DELETE FROM login_attempts WHERE ip = ?').bind(ip).run()
      const nowIso = new Date().toISOString()
      await db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').bind(nowIso, user.id).run()
      user.last_login_at = nowIso
      await logAudit(db, user, 'auth.login', `user:${user.username}`, `成功登入後台系統（IP: ${ip}）`)
      const token = await signJwt({ sub: String(user.id), username: user.username, role: user.role }, env.JWT_SECRET)
      return json({ access_token: token, token_type: 'bearer', user: serializeUser(user) })
    }

    // All routes below require valid Bearer JWT
    const user = await authenticate(request, env)
    if (!user) return err('未提供認證憑證或登入已過期', 401)

    if (path === '/auth/me' && method === 'GET') {
      return json(serializeUser(user))
    }

    if (path === '/auth/me' && method === 'PATCH') {
      const body = (await request.json()) as { display_name?: string }
      const displayName = (body.display_name || '').trim()
      if (!displayName || displayName.length > 120) return err('顯示名稱長度須介於 1 至 120 字', 400)
      const before = { display_name: user.display_name }
      await db.prepare('UPDATE users SET display_name = ? WHERE id = ?').bind(displayName, user.id).run()
      user.display_name = displayName
      await logAudit(db, user, 'auth.update_profile', `user:${user.username}`, `更新個人顯示名稱為「${displayName}」`, before, { display_name: displayName })
      return json(serializeUser(user))
    }

    if (path === '/auth/change-password' && method === 'POST') {
      const body = (await request.json()) as { current_password?: string; new_password?: string }
      const curPw = body.current_password || ''
      const newPw = body.new_password || ''
      if (newPw.length < 8 || newPw.length > 128) return err('新密碼長度須至少 8 碼', 400)
      if (!(await verifyPassword(curPw, user.password_hash))) return err('目前密碼輸入不正確', 400)
      if (curPw === newPw) return err('新密碼不可與舊密碼相同', 400)
      const pwHash = await hashPassword(newPw)
      await db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(pwHash, user.id).run()
      await logAudit(db, user, 'auth.change_password', `user:${user.username}`, '使用者自行變更登入密碼', { password: '******' }, { password: '******（已自行變更）' })
      return json({ ok: true })
    }

    // Admin-only Users & Audit Logs
    if (path === '/auth/users' && method === 'GET') {
      if (user.role !== 'admin') return err('權限不足（僅管理員可存取）', 403)
      const res = await db.prepare('SELECT * FROM users ORDER BY id ASC').all<DBUser>()
      return json(res.results.map(serializeUser))
    }

    if (path === '/auth/users' && method === 'POST') {
      if (user.role !== 'admin') return err('權限不足（僅管理員可存取）', 403)
      const body = (await request.json()) as { username: string; display_name: string; role: 'admin' | 'editor' | 'agent'; password: string }
      if (!body.username || !body.display_name || !body.password || body.password.length < 6) return err('帳號資料格式不正確或密碼少於 6 碼', 400)
      if (!['admin', 'editor', 'agent'].includes(body.role)) return err('無效的角色', 400)
      const dup = await db.prepare('SELECT id FROM users WHERE username = ?').bind(body.username.trim()).first()
      if (dup) return err('此帳號名稱已存在', 400)
      const now = new Date().toISOString()
      const pwHash = await hashPassword(body.password)
      const ins = await db
        .prepare('INSERT INTO users (username, display_name, role, password_hash, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)')
        .bind(body.username.trim(), body.display_name.trim(), body.role, pwHash, now)
        .run()
      const created = await db.prepare('SELECT * FROM users WHERE id = ?').bind(ins.meta.last_row_id).first<DBUser>()
      await logAudit(
        db,
        user,
        'user.create',
        `user:${created!.username}`,
        `新增角色 ${created!.role} 帳號（${created!.display_name}）`,
        null,
        { username: created!.username, display_name: created!.display_name, role: created!.role, is_active: true },
      )
      return json(serializeUser(created!), 201)
    }

    const userIdMatch = path.match(/^\/auth\/users\/(\d+)$/)
    if (userIdMatch && method === 'PATCH') {
      if (user.role !== 'admin') return err('權限不足（僅管理員可存取）', 403)
      const uid = Number(userIdMatch[1])
      const target = await db.prepare('SELECT * FROM users WHERE id = ?').bind(uid).first<DBUser>()
      if (!target) return err('找不到此帳號', 404)
      const body = (await request.json()) as { display_name?: string; role?: 'admin' | 'editor' | 'agent'; is_active?: boolean; password?: string }
      if (target.id === user.id && body.is_active === false) return err('不可停用目前登入中的管理員帳號', 400)
      const before: Record<string, unknown> = {
        display_name: target.display_name,
        role: target.role,
        is_active: Boolean(target.is_active),
      }
      const displayName = body.display_name !== undefined ? body.display_name.trim() : target.display_name
      const role = body.role && ['admin', 'editor', 'agent'].includes(body.role) ? body.role : target.role
      const isActive = body.is_active !== undefined ? (body.is_active ? 1 : 0) : target.is_active
      const pwHash = body.password ? await hashPassword(body.password) : target.password_hash
      const after: Record<string, unknown> = {
        display_name: displayName,
        role,
        is_active: Boolean(isActive),
      }
      if (body.password) {
        before.password = '******'
        after.password = '******（管理員已重設）'
      }
      await db
        .prepare('UPDATE users SET display_name = ?, role = ?, is_active = ?, password_hash = ? WHERE id = ?')
        .bind(displayName, role, isActive, pwHash, uid)
        .run()
      const updated = await db.prepare('SELECT * FROM users WHERE id = ?').bind(uid).first<DBUser>()
      await logAudit(
        db,
        user,
        'user.update',
        `user:${updated!.username}`,
        `更新帳號（名稱=${displayName}、角色=${role}、啟用=${Boolean(isActive)}${body.password ? '、重設密碼' : ''}）`,
        before,
        after,
      )
      return json(serializeUser(updated!))
    }

    if (path === '/auth/audit-logs' && method === 'GET') {
      if (user.role !== 'admin') return err('權限不足（僅管理員可存取）', 403)
      const limit = Math.min(Number(url.searchParams.get('limit') || 100), 500)
      const uname = url.searchParams.get('username')?.trim()
      const action = url.searchParams.get('action')?.trim()
      const dateFrom = url.searchParams.get('date_from')?.trim()
      const dateTo = url.searchParams.get('date_to')?.trim()

      const conds: string[] = []
      const binds: unknown[] = []
      if (uname && uname !== 'all') {
        conds.push('username = ?')
        binds.push(uname)
      }
      if (action && action !== 'all') {
        conds.push('action LIKE ?')
        binds.push(`%${action}%`)
      }
      if (dateFrom) {
        const isoFrom = dateFrom.includes('T') ? dateFrom : `${dateFrom}T00:00:00.000Z`
        conds.push('created_at >= ?')
        binds.push(isoFrom)
      }
      if (dateTo) {
        const isoTo = dateTo.includes('T') ? dateTo : `${dateTo}T23:59:59.999Z`
        conds.push('created_at <= ?')
        binds.push(isoTo)
      }
      const where = conds.length ? `WHERE ${conds.join(' AND ')}` : ''
      const res = await db
        .prepare(`SELECT * FROM audit_logs ${where} ORDER BY id DESC LIMIT ?`)
        .bind(...binds, limit)
        .all<Record<string, unknown>>()
      return json(
        res.results.map((r) => ({
          ...r,
          before_data: typeof r.before_data === 'string' && r.before_data ? JSON.parse(r.before_data) : null,
          after_data: typeof r.after_data === 'string' && r.after_data ? JSON.parse(r.after_data) : null,
        })),
      )
    }

    // 4. Dashboard Stats
    if (path === '/dashboard/stats' && method === 'GET') {
      const [total, needsHuman, humanActive, aiActive, urgent, docs, tbls] = await Promise.all([
        db.prepare('SELECT COUNT(*) as c FROM conversations').first<{ c: number }>(),
        db.prepare("SELECT COUNT(*) as c FROM conversations WHERE status = 'needs_human'").first<{ c: number }>(),
        db.prepare("SELECT COUNT(*) as c FROM conversations WHERE status = 'human_active'").first<{ c: number }>(),
        db.prepare("SELECT COUNT(*) as c FROM conversations WHERE status = 'ai_active'").first<{ c: number }>(),
        db.prepare("SELECT COUNT(*) as c FROM conversations WHERE status = 'needs_human' AND priority = 'urgent'").first<{ c: number }>(),
        db.prepare('SELECT COUNT(*) as c FROM knowledge_docs WHERE is_enabled = 1').first<{ c: number }>(),
        db.prepare('SELECT COUNT(*) as c FROM dynamic_tables').first<{ c: number }>(),
      ])
      let pendingAppointments = 0
      const apptTbl = await db.prepare("SELECT id FROM dynamic_tables WHERE slug = 'appointments'").first<{ id: number }>()
      if (apptTbl) {
        const rows = await db.prepare('SELECT data FROM dynamic_rows WHERE table_id = ?').bind(apptTbl.id).all<{ data: string }>()
        pendingAppointments = rows.results.filter((r) => JSON.parse(r.data || '{}').confirm_status === '待櫃檯確認').length
      }
      const aiCfg = await getAISettings(db)
      return json({
        total_conversations: total?.c || 0,
        needs_human: needsHuman?.c || 0,
        human_active: humanActive?.c || 0,
        ai_active: aiActive?.c || 0,
        urgent_count: urgent?.c || 0,
        pending_appointments: pendingAppointments,
        knowledge_docs: docs?.c || 0,
        tables_count: tbls?.c || 0,
        ai_provider: aiCfg.provider || 'demo',
        clinic_name: aiCfg.clinic_name || '沐晴牙醫診所',
      })
    }

    // 5. Dynamic Tables & Rows
    if (path === '/tables' && method === 'GET') {
      const tbls = await db.prepare('SELECT * FROM dynamic_tables ORDER BY id ASC').all<Record<string, unknown>>()
      const out = []
      for (const t of tbls.results) {
        const cnt = await db.prepare('SELECT COUNT(*) as c FROM dynamic_rows WHERE table_id = ?').bind(t.id).first<{ c: number }>()
        out.push({
          ...t,
          columns_schema: JSON.parse(String(t.columns_schema || '[]')),
          is_system: Boolean(t.is_system),
          ai_readable: Boolean(t.ai_readable),
          row_count: cnt?.c || 0,
        })
      }
      return json(out)
    }

    if (path === '/tables' && method === 'POST') {
      if (user.role !== 'admin') return err('僅管理員可建立自訂資料表', 403)
      const body = (await request.json()) as { slug: string; name: string; description?: string; columns_schema: unknown[]; ai_readable?: boolean }
      if (!/^[a-z0-9_]+$/.test(body.slug || '')) return err('slug 僅限小寫英文、數字與底線', 400)
      const dup = await db.prepare('SELECT id FROM dynamic_tables WHERE slug = ?').bind(body.slug).first()
      if (dup) return err('資料表代碼 (slug) 已存在', 400)
      const now = new Date().toISOString()
      const res = await db
        .prepare('INSERT INTO dynamic_tables (slug, name, description, columns_schema, is_system, ai_readable, created_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?)')
        .bind(body.slug, body.name, body.description || '', JSON.stringify(body.columns_schema || []), body.ai_readable === false ? 0 : 1, now, now)
        .run()
      await logAudit(
        db,
        user,
        'table.create',
        `table:${body.slug}`,
        `建立自訂資料表「${body.name}」`,
        null,
        { slug: body.slug, name: body.name, description: body.description || '', ai_readable: body.ai_readable !== false },
      )
      return json(
        {
          id: res.meta.last_row_id,
          slug: body.slug,
          name: body.name,
          description: body.description || '',
          columns_schema: body.columns_schema || [],
          is_system: false,
          ai_readable: body.ai_readable !== false,
          row_count: 0,
          updated_at: now,
        },
        201,
      )
    }

    const tblPatchMatch = path.match(/^\/tables\/(\d+)$/)
    if (tblPatchMatch && method === 'PATCH') {
      if (user.role !== 'admin') return err('僅管理員可修改資料表權限設定', 403)
      const tableId = Number(tblPatchMatch[1])
      const tbl = await db.prepare('SELECT * FROM dynamic_tables WHERE id = ?').bind(tableId).first<Record<string, unknown>>()
      if (!tbl) return err('找不到資料表', 404)
      const body = (await request.json()) as { name?: string; description?: string; ai_readable?: boolean }
      if (tbl.slug === 'appointments' && body.ai_readable === true) {
        return err('基於病患個資保護，「預約與回電登記表」不可開放給 AI 讀取', 400)
      }
      const now = new Date().toISOString()
      const name = body.name !== undefined ? body.name.trim() : String(tbl.name)
      const desc = body.description !== undefined ? body.description.trim() : String(tbl.description || '')
      const aiReadable = body.ai_readable !== undefined ? (body.ai_readable ? 1 : 0) : Number(tbl.ai_readable)
      const before = { name: tbl.name, description: tbl.description || '', ai_readable: Boolean(tbl.ai_readable) }
      await db
        .prepare('UPDATE dynamic_tables SET name = ?, description = ?, ai_readable = ?, updated_at = ? WHERE id = ?')
        .bind(name, desc, aiReadable, now, tableId)
        .run()
      await logAudit(
        db,
        user,
        'table.update',
        `table:${tbl.slug}`,
        `更新「${name}」AI可讀=${Boolean(aiReadable)}`,
        before,
        { name, description: desc, ai_readable: Boolean(aiReadable) },
      )
      const cnt = await db.prepare('SELECT COUNT(*) as c FROM dynamic_rows WHERE table_id = ?').bind(tableId).first<{ c: number }>()
      return json({
        ...tbl,
        name,
        description: desc,
        columns_schema: JSON.parse(String(tbl.columns_schema || '[]')),
        is_system: Boolean(tbl.is_system),
        ai_readable: Boolean(aiReadable),
        row_count: cnt?.c || 0,
        updated_at: now,
      })
    }

    const tblRowsMatch = path.match(/^\/tables\/(\d+)\/rows$/)
    if (tblRowsMatch) {
      const tableId = Number(tblRowsMatch[1])
      const tbl = await db.prepare('SELECT * FROM dynamic_tables WHERE id = ?').bind(tableId).first<Record<string, unknown>>()
      if (!tbl) return err('找不到資料表', 404)
      if (method === 'GET') {
        const res = await db.prepare('SELECT * FROM dynamic_rows WHERE table_id = ? ORDER BY id DESC').bind(tableId).all<Record<string, unknown>>()
        return json(res.results.map((r) => ({ ...r, data: JSON.parse(String(r.data || '{}')) })))
      }
      if (method === 'POST') {
        const canEdit = user.role === 'admin' || user.role === 'editor' || (user.role === 'agent' && tbl.slug === 'appointments')
        if (!canEdit) return err('您目前的角色無權限修改此資料表', 403)
        const body = (await request.json()) as { data: Record<string, unknown> }
        const now = new Date().toISOString()
        const ins = await db
          .prepare('INSERT INTO dynamic_rows (table_id, data, created_at, updated_at) VALUES (?, ?, ?, ?)')
          .bind(tableId, JSON.stringify(body.data || {}), now, now)
          .run()
        await logAudit(db, user, 'row.create', `table:${tbl.slug}#row:${ins.meta.last_row_id}`, `於「${tbl.name}」新增一筆資料`, null, body.data || {})
        return json({ id: ins.meta.last_row_id, table_id: tableId, data: body.data || {}, created_at: now, updated_at: now }, 201)
      }
    }

    const rowMatch = path.match(/^\/tables\/(\d+)\/rows\/(\d+)$/)
    if (rowMatch) {
      const tableId = Number(rowMatch[1])
      const rowId = Number(rowMatch[2])
      const tbl = await db.prepare('SELECT * FROM dynamic_tables WHERE id = ?').bind(tableId).first<Record<string, unknown>>()
      if (!tbl) return err('找不到資料表', 404)
      if (method === 'PUT') {
        const canEdit = user.role === 'admin' || user.role === 'editor' || (user.role === 'agent' && tbl.slug === 'appointments')
        if (!canEdit) return err('您目前的角色無權限修改此資料表', 403)
        const existingRow = await db.prepare('SELECT * FROM dynamic_rows WHERE id = ? AND table_id = ?').bind(rowId, tableId).first<Record<string, unknown>>()
        if (!existingRow) return err('找不到該筆資料', 404)
        const beforeRow = JSON.parse(String(existingRow.data || '{}')) as Record<string, unknown>
        const body = (await request.json()) as { data: Record<string, unknown> }
        const now = new Date().toISOString()
        await db.prepare('UPDATE dynamic_rows SET data = ?, updated_at = ? WHERE id = ? AND table_id = ?').bind(JSON.stringify(body.data || {}), now, rowId, tableId).run()
        const row = await db.prepare('SELECT * FROM dynamic_rows WHERE id = ?').bind(rowId).first<Record<string, unknown>>()
        await logAudit(db, user, 'row.update', `table:${tbl.slug}#row:${rowId}`, `更新「${tbl.name}」資料列 #${rowId}`, beforeRow, body.data || {})
        return json({ ...row, data: JSON.parse(String(row!.data || '{}')) })
      }
      if (method === 'DELETE') {
        if (user.role !== 'admin' && user.role !== 'editor') return err('權限不足', 403)
        const existingRow = await db.prepare('SELECT * FROM dynamic_rows WHERE id = ? AND table_id = ?').bind(rowId, tableId).first<Record<string, unknown>>()
        const beforeRow = existingRow ? (JSON.parse(String(existingRow.data || '{}')) as Record<string, unknown>) : null
        await db.prepare('DELETE FROM dynamic_rows WHERE id = ? AND table_id = ?').bind(rowId, tableId).run()
        await logAudit(db, user, 'row.delete', `table:${tbl.slug}#row:${rowId}`, `刪除「${tbl.name}」資料列 #${rowId}`, beforeRow, null)
        return json({ ok: true })
      }
    }

    const csvMatch = path.match(/^\/tables\/(\d+)\/export-csv$/)
    if (csvMatch && method === 'GET') {
      const tableId = Number(csvMatch[1])
      const tbl = await db.prepare('SELECT * FROM dynamic_tables WHERE id = ?').bind(tableId).first<Record<string, unknown>>()
      if (!tbl) return err('找不到資料表', 404)
      const cols = JSON.parse(String(tbl.columns_schema || '[]')) as Array<{ key: string; label: string }>
      const rowsRes = await db.prepare('SELECT data FROM dynamic_rows WHERE table_id = ? ORDER BY id ASC').bind(tableId).all<{ data: string }>()
      const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`
      const lines = [cols.map((c) => esc(c.label)).join(',')]
      for (const r of rowsRes.results) {
        const d = JSON.parse(r.data || '{}') as Record<string, unknown>
        lines.push(cols.map((c) => esc(d[c.key])).join(','))
      }
      return new Response('\ufeff' + lines.join('\r\n'), {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${tbl.slug}.csv"`,
        },
      })
    }

    // 6. Knowledge Docs
    if (path === '/knowledge' && method === 'GET') {
      const res = await db.prepare('SELECT * FROM knowledge_docs ORDER BY id DESC').all<Record<string, unknown>>()
      return json(res.results.map((d) => ({ ...d, is_enabled: Boolean(d.is_enabled) })))
    }

    if (path === '/knowledge' && method === 'POST') {
      if (user.role !== 'admin' && user.role !== 'editor') return err('權限不足', 403)
      const body = (await request.json()) as { title: string; category?: string; content: string; is_enabled?: boolean }
      const now = new Date().toISOString()
      const ins = await db
        .prepare('INSERT INTO knowledge_docs (title, category, content, is_enabled, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(body.title.trim(), (body.category || '衛教須知').trim(), body.content.trim(), body.is_enabled === false ? 0 : 1, now, now)
        .run()
      await logAudit(
        db,
        user,
        'knowledge.create',
        `doc:${ins.meta.last_row_id}`,
        `新增知識文件「${body.title}」`,
        null,
        { title: body.title.trim(), category: (body.category || '衛教須知').trim(), is_enabled: body.is_enabled !== false, content: body.content.trim() },
      )
      return json({ id: ins.meta.last_row_id, title: body.title.trim(), category: (body.category || '衛教須知').trim(), content: body.content.trim(), is_enabled: body.is_enabled !== false, created_at: now, updated_at: now }, 201)
    }

    if (path === '/knowledge/upload' && method === 'POST') {
      if (user.role !== 'admin' && user.role !== 'editor') return err('權限不足', 403)
      const fd = await request.formData()
      const file = fd.get('file') as File | null
      const category = String(fd.get('category') || '衛教須知')
      if (!file) return err('未提供檔案', 400)
      const text = await file.text()
      const title = (file.name || '未命名文件').replace(/\.[^.]+$/, '')
      const now = new Date().toISOString()
      const ins = await db
        .prepare('INSERT INTO knowledge_docs (title, category, content, is_enabled, created_at, updated_at) VALUES (?, ?, ?, 1, ?, ?)')
        .bind(title, category, text.trim(), now, now)
        .run()
      await logAudit(
        db,
        user,
        'knowledge.upload',
        `doc:${ins.meta.last_row_id}`,
        `匯入知識檔案「${file.name}」`,
        null,
        { title, category, is_enabled: true, content: text.trim() },
      )
      return json({ id: ins.meta.last_row_id, title, category, content: text.trim(), is_enabled: true, created_at: now, updated_at: now }, 201)
    }

    const docMatch = path.match(/^\/knowledge\/(\d+)$/)
    if (docMatch) {
      const docId = Number(docMatch[1])
      if (user.role !== 'admin' && user.role !== 'editor') return err('權限不足', 403)
      const doc = await db.prepare('SELECT * FROM knowledge_docs WHERE id = ?').bind(docId).first<Record<string, unknown>>()
      if (!doc) return err('找不到該知識文件', 404)
      if (method === 'PATCH') {
        const body = (await request.json()) as { title?: string; category?: string; content?: string; is_enabled?: boolean }
        const now = new Date().toISOString()
        const before = { title: doc.title, category: doc.category, is_enabled: Boolean(doc.is_enabled), content: doc.content }
        const title = body.title !== undefined ? body.title.trim() : String(doc.title)
        const category = body.category !== undefined ? body.category.trim() : String(doc.category)
        const content = body.content !== undefined ? body.content.trim() : String(doc.content)
        const isEnabled = body.is_enabled !== undefined ? (body.is_enabled ? 1 : 0) : Number(doc.is_enabled)
        await db.prepare('UPDATE knowledge_docs SET title = ?, category = ?, content = ?, is_enabled = ?, updated_at = ? WHERE id = ?').bind(title, category, content, isEnabled, now, docId).run()
        await logAudit(db, user, 'knowledge.update', `doc:${docId}`, `更新知識文件「${title}」`, before, { title, category, is_enabled: Boolean(isEnabled), content })
        return json({ id: docId, title, category, content, is_enabled: Boolean(isEnabled), created_at: doc.created_at, updated_at: now })
      }
      if (method === 'DELETE') {
        const before = { title: doc.title, category: doc.category, is_enabled: Boolean(doc.is_enabled), content: doc.content }
        await db.prepare('DELETE FROM knowledge_docs WHERE id = ?').bind(docId).run()
        await logAudit(db, user, 'knowledge.delete', `doc:${docId}`, `刪除知識文件「${doc.title}」`, before, null)
        return json({ ok: true })
      }
    }

    // 7. Conversations & Simulator
    if (path === '/conversations' && method === 'GET') {
      const st = url.searchParams.get('status')
      const ch = url.searchParams.get('channel')
      const conds: string[] = []
      const binds: unknown[] = []
      if (st && st !== 'all') { conds.push('status = ?'); binds.push(st) }
      if (ch && ch !== 'all') { conds.push('channel = ?'); binds.push(ch) }
      const where = conds.length ? `WHERE ${conds.join(' AND ')}` : ''
      const res = await db.prepare(`SELECT * FROM conversations ${where} ORDER BY last_message_at DESC`).bind(...binds).all<Record<string, unknown>>()
      return json(res.results.map(serializeConv))
    }

    const convDetailMatch = path.match(/^\/conversations\/(\d+)$/)
    if (convDetailMatch && method === 'GET') {
      const cid = Number(convDetailMatch[1])
      const conv = await db.prepare('SELECT * FROM conversations WHERE id = ?').bind(cid).first<Record<string, unknown>>()
      if (!conv) return err('找不到此對話', 404)
      const msgs = await db.prepare('SELECT * FROM messages WHERE conversation_id = ? ORDER BY id ASC').bind(cid).all<Record<string, unknown>>()
      return json({ ...serializeConv(conv), messages: msgs.results.map(serializeMsg) })
    }

    const convActionMatch = path.match(/^\/conversations\/(\d+)\/(reply|takeover|return-to-ai|resolve)$/)
    if (convActionMatch && method === 'POST') {
      const cid = Number(convActionMatch[1])
      const action = convActionMatch[2]
      const conv = await db.prepare('SELECT * FROM conversations WHERE id = ?').bind(cid).first<Record<string, unknown>>()
      if (!conv) return err('找不到此對話', 404)
      const now = new Date().toISOString()

      if (action === 'reply') {
        const body = (await request.json()) as { content: string }
        const text = (body.content || '').trim()
        if (!text) return err('回覆內容不可為空', 400)
        await db
          .prepare("UPDATE conversations SET status = 'human_active', assigned_agent_id = ?, assigned_agent_name = ?, unread_count = 0, last_message_preview = ?, last_message_at = ? WHERE id = ?")
          .bind(user.id, user.display_name, text.slice(0, 200), now, cid)
          .run()
        const ins = await db
          .prepare('INSERT INTO messages (conversation_id, sender_type, sender_name, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(cid, 'agent', user.display_name, text, JSON.stringify({ agent_id: user.id }), now)
          .run()
        const chCfg = await getChannelSettings(db)
        const extId = String(conv.external_user_id || '')
        if (conv.channel === 'line' && !extId.startsWith('sim_')) {
          await sendLineMessage(chCfg.line_channel_access_token || '', extId, text, null)
        } else if (conv.channel === 'facebook' && !extId.startsWith('sim_')) {
          await sendFbMessage(chCfg.fb_page_access_token || '', extId, text)
        }
        await logAudit(db, user, 'conversation.reply', `conv:${cid}`, `真人回覆病患 ${conv.patient_name}`)
        const fresh = await db.prepare('SELECT * FROM conversations WHERE id = ?').bind(cid).first<Record<string, unknown>>()
        const msg = await db.prepare('SELECT * FROM messages WHERE id = ?').bind(ins.meta.last_row_id).first<Record<string, unknown>>()
        return json({ conversation: serializeConv(fresh!), message: serializeMsg(msg!) })
      }

      if (action === 'takeover') {
        const before = { status: conv.status, assigned_agent_name: conv.assigned_agent_name }
        await db
          .prepare("UPDATE conversations SET status = 'human_active', assigned_agent_id = ?, assigned_agent_name = ?, unread_count = 0, last_message_at = ? WHERE id = ?")
          .bind(user.id, user.display_name, now, cid)
          .run()
        await db
          .prepare('INSERT INTO messages (conversation_id, sender_type, sender_name, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(cid, 'system', '系統通知', `${user.display_name} 已接手此對話（AI 自動回覆已靜音）。`, '{}', now)
          .run()
        await logAudit(db, user, 'conversation.takeover', `conv:${cid}`, `接手病患 ${conv.patient_name} 對話`, before, { status: 'human_active', assigned_agent_name: user.display_name })
      } else if (action === 'return-to-ai') {
        const before = { status: conv.status, assigned_agent_name: conv.assigned_agent_name }
        await db
          .prepare("UPDATE conversations SET status = 'ai_active', priority = 'normal', handoff_reason = '', assigned_agent_id = NULL, assigned_agent_name = NULL, unread_count = 0, last_message_at = ? WHERE id = ?")
          .bind(now, cid)
          .run()
        await db
          .prepare('INSERT INTO messages (conversation_id, sender_type, sender_name, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(cid, 'system', '系統通知', `${user.display_name} 已將對話交還給 AI 智能助理接手。`, '{}', now)
          .run()
        await logAudit(db, user, 'conversation.return_to_ai', `conv:${cid}`, `將病患 ${conv.patient_name} 交還 AI`, before, { status: 'ai_active', assigned_agent_name: null })
      } else if (action === 'resolve') {
        const before = { status: conv.status, assigned_agent_name: conv.assigned_agent_name }
        await db
          .prepare("UPDATE conversations SET status = 'resolved', priority = 'normal', unread_count = 0, intake_state = '{}', last_message_at = ? WHERE id = ?")
          .bind(now, cid)
          .run()
        await db
          .prepare('INSERT INTO messages (conversation_id, sender_type, sender_name, content, meta, created_at) VALUES (?, ?, ?, ?, ?, ?)')
          .bind(cid, 'system', '系統通知', `${user.display_name} 已標記此對話結案（病患下次發訊時將重新由 AI 服務）。`, '{}', now)
          .run()
        await logAudit(db, user, 'conversation.resolve', `conv:${cid}`, `結案病患 ${conv.patient_name} 對話`, before, { status: 'resolved' })
      }

      const fresh = await db.prepare('SELECT * FROM conversations WHERE id = ?').bind(cid).first<Record<string, unknown>>()
      return json({ conversation: serializeConv(fresh!) })
    }

    if (path === '/simulator/send' && method === 'POST') {
      const body = (await request.json()) as { channel?: string; external_user_id?: string; patient_name?: string; content: string }
      if (!body.content?.trim()) return err('訊息不可為空', 400)
      const res = await processInbound(
        db,
        body.channel || 'line',
        body.external_user_id || 'sim_patient_01',
        body.patient_name || '王小明',
        body.content.trim(),
        null,
      )
      return json(res)
    }

    // 8. Admin-only Settings
    if (path === '/settings/ai') {
      if (user.role !== 'admin') return err('僅管理員可存取 AI 設定', 403)
      if (method === 'GET') {
        const cfg = await getAISettings(db)
        return json({
          ...cfg,
          gemini_api_key_masked: maskSecret(String(cfg.gemini_api_key || '')),
          openai_api_key_masked: maskSecret(String(cfg.openai_api_key || '')),
          gemini_api_key: '',
          openai_api_key: '',
        })
      }
      if (method === 'PUT') {
        const current = await getAISettings(db)
        const body = (await request.json()) as Record<string, unknown>
        if (!body.gemini_api_key) body.gemini_api_key = current.gemini_api_key || ''
        if (!body.openai_api_key) body.openai_api_key = current.openai_api_key || ''
        await db
          .prepare('INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)')
          .bind('ai_settings', JSON.stringify(body), new Date().toISOString())
          .run()
        const safeAi = (obj: Record<string, unknown>) =>
          Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, k.includes('api_key') ? maskSecret(String(v || '')) : v]))
        await logAudit(db, user, 'settings.ai.update', 'system:ai_settings', `更新 AI 設定（模式：${body.provider}）`, safeAi(current), safeAi(body))
        return json({ ok: true, provider: body.provider })
      }
    }

    if (path === '/settings/channels') {
      if (user.role !== 'admin') return err('僅管理員可存取渠道金鑰', 403)
      if (method === 'GET') {
        const cfg = await getChannelSettings(db)
        return json({
          fb_verify_token: cfg.fb_verify_token || '',
          line_channel_secret_masked: maskSecret(cfg.line_channel_secret || ''),
          line_channel_access_token_masked: maskSecret(cfg.line_channel_access_token || ''),
          fb_app_secret_masked: maskSecret(cfg.fb_app_secret || ''),
          fb_page_access_token_masked: maskSecret(cfg.fb_page_access_token || ''),
        })
      }
      if (method === 'PUT') {
        const current = await getChannelSettings(db)
        const body = (await request.json()) as Record<string, string>
        for (const k of ['line_channel_secret', 'line_channel_access_token', 'fb_app_secret', 'fb_page_access_token']) {
          if (!body[k]) body[k] = current[k] || ''
        }
        await db
          .prepare('INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)')
          .bind('channel_settings', JSON.stringify(body), new Date().toISOString())
          .run()
        const safeCh = (obj: Record<string, string>) =>
          Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, k === 'fb_verify_token' ? v : maskSecret(String(v || ''))]))
        await logAudit(db, user, 'settings.channels.update', 'system:channel_settings', '更新 LINE / FB Webhook 串接金鑰', safeCh(current), safeCh(body))
        return json({ ok: true })
      }
    }

    return err('Not Found', 404)
  } catch (e) {
    const msg = e instanceof Error ? e.message : 'Internal Server Error'
    return err(msg, 500)
  }
}
