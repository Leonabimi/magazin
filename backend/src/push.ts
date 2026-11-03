// push.ts — notifications to phones while the app is closed.
//
// The phone app registers its push token (POST /push/devices). When an order
// moves (events.ts → orderPush), the people who act next get a notification in
// the language of their phone: a new order goes to the owner and managers, an
// approved one to finance, an invoiced one to the warehouse, a picked one to
// drivers (and "on its way" to the shop), a delivered one to the shop. A new
// promotion is announced once to the shops it applies to (announcePromotions).
//
// Off until configured — the app then keeps its in-app polling only:
//   Android  FCM_SERVICE_ACCOUNT   Firebase service-account JSON, or a path to it
//   iPhone   APNS_KEY (.p8 text or path), APNS_KEY_ID, APNS_TEAM_ID,
//            APNS_TOPIC (the app id), APNS_SANDBOX=1 for development builds
// See docs/MOBILE.md → Push notifications.

import { createSign, createPrivateKey } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { connect } from 'node:http2'
import { db } from './db.ts'
import { countryOf } from './countries.ts'
import { localToday } from './delivery.ts'

export type Platform = 'android' | 'ios'
export interface PushMessage { title: string; body: string; data: Record<string, string> }
/** Delivers one message; 'gone' means the token is dead and is forgotten. */
export type Transport = (platform: Platform, token: string, msg: PushMessage) => Promise<'ok' | 'gone' | 'error'>

// ── Configuration ─────────────────────────────────────────────────────────
const readSecret = (v: string | undefined) => (v && !v.trim().startsWith('{') && !v.includes('BEGIN') && existsSync(v) ? readFileSync(v, 'utf8') : v)

interface ServiceAccount { project_id: string; client_email: string; private_key: string }
function loadFcm(): ServiceAccount | null {
  const raw = readSecret(process.env.FCM_SERVICE_ACCOUNT)
  if (!raw) return null
  try {
    const sa = JSON.parse(raw)
    return sa.project_id && sa.client_email && sa.private_key ? sa : null
  } catch { console.warn('FCM_SERVICE_ACCOUNT is not valid JSON — Android push is off'); return null }
}
interface ApnsConfig { key: string; keyId: string; teamId: string; topic: string; host: string }
function loadApns(): ApnsConfig | null {
  const key = readSecret(process.env.APNS_KEY)
  const { APNS_KEY_ID: keyId, APNS_TEAM_ID: teamId, APNS_TOPIC: topic } = process.env
  if (!key || !keyId || !teamId || !topic) return null
  return { key, keyId, teamId, topic, host: process.env.APNS_SANDBOX === '1' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com' }
}
const fcm = loadFcm()
const apns = loadApns()

/** Which phone platforms this server can reach. */
export const pushPlatforms = (): Platform[] => [...(fcm ? ['android' as const] : []), ...(apns ? ['ios' as const] : [])]

// ── Transports ────────────────────────────────────────────────────────────
const b64url = (s: string | Buffer) => Buffer.from(s).toString('base64url')

let fcmToken: { value: string; exp: number } | null = null
async function fcmAccessToken(sa: ServiceAccount): Promise<string> {
  if (fcmToken && fcmToken.exp > Date.now() + 60_000) return fcmToken.value
  const now = Math.floor(Date.now() / 1000)
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  }))}`
  const sig = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url')
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
  })
  const j = await r.json() as { access_token?: string; expires_in?: number }
  if (!j.access_token) throw new Error(`FCM sign-in failed (${r.status})`)
  fcmToken = { value: j.access_token, exp: Date.now() + (j.expires_in ?? 3600) * 1000 }
  return fcmToken.value
}

async function sendFcm(sa: ServiceAccount, token: string, msg: PushMessage) {
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
    method: 'POST',
    headers: { authorization: `Bearer ${await fcmAccessToken(sa)}`, 'content-type': 'application/json' },
    body: JSON.stringify({ message: {
      token, data: msg.data,
      notification: { title: msg.title, body: msg.body },
      android: { priority: 'HIGH', notification: { channel_id: 'orders', tag: msg.data.orderId } },
    } }),
  })
  if (r.ok) return 'ok' as const
  const text = await r.text()
  return r.status === 404 || /UNREGISTERED|registration-token-not-registered/.test(text) ? 'gone' as const : 'error' as const
}

let apnsJwt: { value: string; at: number } | null = null
function apnsToken(c: ApnsConfig) {
  // Apple accepts a provider token for up to an hour; refresh after 50 minutes.
  if (apnsJwt && Date.now() - apnsJwt.at < 50 * 60_000) return apnsJwt.value
  const unsigned = `${b64url(JSON.stringify({ alg: 'ES256', kid: c.keyId }))}.${b64url(JSON.stringify({ iss: c.teamId, iat: Math.floor(Date.now() / 1000) }))}`
  const sig = createSign('SHA256').update(unsigned).sign({ key: createPrivateKey(c.key), dsaEncoding: 'ieee-p1363' }, 'base64url')
  apnsJwt = { value: `${unsigned}.${sig}`, at: Date.now() }
  return apnsJwt.value
}

function sendApns(c: ApnsConfig, token: string, msg: PushMessage): Promise<'ok' | 'gone' | 'error'> {
  return new Promise((resolve) => {
    const session = connect(c.host)
    session.on('error', () => resolve('error'))
    const req = session.request({
      ':method': 'POST', ':path': `/3/device/${token}`,
      authorization: `bearer ${apnsToken(c)}`, 'apns-topic': c.topic, 'apns-push-type': 'alert', 'apns-priority': '10',
      ...(msg.data.orderId ? { 'apns-collapse-id': msg.data.orderId.slice(0, 64) } : {}),
    })
    req.setTimeout(10_000, () => { req.close(); resolve('error') })
    let status = 0, reply = ''
    req.on('response', (h) => { status = Number(h[':status']) })
    req.on('data', (chunk) => { reply += chunk })
    req.on('end', () => {
      session.close()
      // 410 Unregistered, or 400 BadDeviceToken: the app was removed or the token is wrong.
      resolve(status === 200 ? 'ok' : status === 410 || /BadDeviceToken|Unregistered/.test(reply) ? 'gone' : 'error')
    })
    req.end(JSON.stringify({ aps: { alert: { title: msg.title, body: msg.body }, sound: 'default' }, ...msg.data }))
  })
}

/** Sends one message through Firebase or Apple; a platform without its keys is not tried. */
export const deliver: Transport = async (platform, token, msg) => {
  if (platform === 'android' && fcm) return sendFcm(fcm, token, msg)
  if (platform === 'ios' && apns) return sendApns(apns, token, msg)
  return 'error'
}
let transport: Transport = deliver
/** Tests replace the network with a recorder. */
export function setTransport(t: Transport, platforms?: Platform[]) { transport = t; if (platforms) testPlatforms = platforms }
let testPlatforms: Platform[] | null = null
const enabled = (p: Platform) => (testPlatforms ?? pushPlatforms()).includes(p)

// ── Devices ───────────────────────────────────────────────────────────────
export function registerDevice(userId: string, workspaceId: string, token: string, platform: Platform, lang: string) {
  db.prepare(`
    INSERT INTO push_devices (token, user_id, workspace_id, platform, lang) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (token) DO UPDATE SET user_id = excluded.user_id, workspace_id = excluded.workspace_id,
      platform = excluded.platform, lang = excluded.lang, updated_at = datetime('now')
  `).run(token, userId, workspaceId, platform, Object.hasOwn(TEXT, lang) ? lang : 'en')
}
export const forgetDevice = (token: string, userId: string) =>
  db.prepare('DELETE FROM push_devices WHERE token = ? AND user_id = ?').run(token, userId)
/** After a password change or reset, account deletion or removal from a workspace. */
export const forgetUserDevices = (userId: string, workspaceId?: string) => workspaceId
  ? db.prepare('DELETE FROM push_devices WHERE user_id = ? AND workspace_id = ?').run(userId, workspaceId)
  : db.prepare('DELETE FROM push_devices WHERE user_id = ?').run(userId)

// ── What to say, and to whom ──────────────────────────────────────────────
const TEXT = {
  en: {
    placed: 'New order to approve', approved: 'Order ready to invoice', invoiced: 'Order ready to pick',
    stop: 'New delivery stop', onWay: 'Order {code} is on its way', onWayBody: 'Track it under Live tracking.',
    delivered: 'Order {code} was delivered', deliveredBody: 'Thank you! The invoice is under Invoices.',
    deal: 'New deal: {name}', dealBody: '{pct}% off {target} from {qty} units', catalog: 'the whole catalog',
  },
  sq: {
    placed: 'Porosi e re për miratim', approved: 'Porosi gati për faturim', invoiced: 'Porosi gati për përgatitje',
    stop: 'Ndalesë e re dërgimi', onWay: 'Porosia {code} është në rrugë', onWayBody: 'Ndiqeni te Ndjekja live.',
    delivered: 'Porosia {code} u dorëzua', deliveredBody: 'Faleminderit! Fatura është te Faturat.',
    deal: 'Ofertë e re: {name}', dealBody: '{pct}% zbritje për {target} nga {qty} copë', catalog: 'gjithë katalogun',
  },
}
type Lang = keyof typeof TEXT
type Key = keyof typeof TEXT.en
const euro = (n: number, lang: Lang) => lang !== 'en'
  ? `${n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.')} €`
  : `€${n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`

interface OrderRow { id: string; code: string; stage: string; workspace_id: string; business_id: string; driver_user_id: string | null; total: number; biz: string }

// Who acts next, by event. Staff by role (as the app's task queues), shops by business.
const STAFF_FOR: Record<string, { roles: string[]; key: Key; stage: string }> = {
  placed: { roles: ['owner', 'manager'], key: 'placed', stage: 'pending' },
  approved: { roles: ['finance'], key: 'approved', stage: 'approved' },
  invoiced: { roles: ['warehouse'], key: 'invoiced', stage: 'picking' },
  picked: { roles: ['driver'], key: 'stop', stage: 'delivery' },
  driver_assigned: { roles: ['driver'], key: 'stop', stage: 'delivery' },
}
const CLIENT_FOR: Record<string, { key: Key; body: Key; stage: string }> = {
  picked: { key: 'onWay', body: 'onWayBody', stage: 'delivery' },
  delivered: { key: 'delivered', body: 'deliveredBody', stage: 'delivered' },
}

interface Device { token: string; platform: Platform; lang: Lang; user_id: string }

function recipients(o: OrderRow, kind: string, actorId: string | null): { device: Device; title: string; body: string }[] {
  const out: { device: Device; title: string; body: string }[] = []
  const staff = STAFF_FOR[kind]
  if (staff && o.stage === staff.stage) {
    let users: string[]
    if (staff.roles[0] === 'driver' && o.driver_user_id) users = [o.driver_user_id]
    else if (kind === 'driver_assigned') users = []
    else {
      users = db.prepare<unknown[], { user_id: string }>(`
        SELECT user_id FROM workspace_members WHERE workspace_id = ? AND status = 'active'
          AND (role_key IN (${staff.roles.map(() => '?').join(',')}) OR (member_type = 'owner' AND ?))
      `).all(o.workspace_id, ...staff.roles, staff.roles.includes('owner') ? 1 : 0).map((r) => r.user_id)
    }
    for (const d of devicesOf(users.filter((u) => u !== actorId), o.workspace_id)) {
      out.push({ device: d, title: TEXT[d.lang][staff.key], body: `${o.code} · ${o.biz} · ${euro(o.total, d.lang)}` })
    }
  }
  const client = CLIENT_FOR[kind]
  if (client && o.stage === client.stage) {
    const users = db.prepare<[string, string], { user_id: string }>(`
      SELECT user_id FROM workspace_members WHERE workspace_id = ? AND business_id = ? AND member_type = 'client_user' AND status = 'active'
    `).all(o.workspace_id, o.business_id).map((r) => r.user_id)
    for (const d of devicesOf(users.filter((u) => u !== actorId), o.workspace_id)) {
      out.push({ device: d, title: TEXT[d.lang][client.key].replace('{code}', o.code), body: TEXT[d.lang][client.body] })
    }
  }
  return out
}

function devicesOf(users: string[], workspaceId: string): Device[] {
  if (!users.length) return []
  return db.prepare<unknown[], Device>(`
    SELECT token, platform, lang, user_id FROM push_devices WHERE workspace_id = ? AND user_id IN (${users.map(() => '?').join(',')})
  `).all(workspaceId, ...users).filter((d) => enabled(d.platform))
    // A phone registered in a language the server no longer has reads English.
    .map((d) => (Object.hasOwn(TEXT, d.lang) ? d : { ...d, lang: 'en' }))
}

/** Sends the notifications for one order event. Resolves with how many were delivered. */
export async function sendOrderPush(orderId: string, kind: string, actorId: string | null): Promise<number> {
  const o = db.prepare<[string], OrderRow>(`
    SELECT o.id, o.code, o.stage, o.workspace_id, o.business_id, o.driver_user_id, o.total, b.name AS biz
    FROM orders o JOIN businesses b ON b.id = o.business_id WHERE o.id = ?
  `).get(orderId)
  if (!o) return 0
  let sent = 0
  for (const r of recipients(o, kind, actorId)) {
    const res = await transport(r.device.platform, r.device.token, { title: r.title, body: r.body, data: { orderId: o.id, code: o.code, stage: o.stage } })
    if (res === 'ok') sent++
    if (res === 'gone') db.prepare('DELETE FROM push_devices WHERE token = ?').run(r.device.token)
  }
  return sent
}

/** Called for every order event. Runs after the current transaction (setImmediate),
 *  and recipients() checks the order really reached that stage. */
export function orderPush(orderId: string, kind: string, actorId: string | null) {
  if (!(testPlatforms ?? pushPlatforms()).length || !(kind in STAFF_FOR || kind in CLIENT_FOR)) return
  setImmediate(() => { sendOrderPush(orderId, kind, actorId).catch((e) => console.warn(`push failed: ${e.message}`)) })
}

// ── Promotions ────────────────────────────────────────────────────────────
const fill = (s: string, v: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''))

/**
 * Tells shops about promotions that became live (active, within their dates)
 * and haven't been announced yet: once per promotion, to the shop logins of the
 * tiers it is for. Run after a promotion is saved and every few minutes (so one
 * starting on a later date is announced that day). Resolves with how many were delivered.
 */
export async function announcePromotions(workspaceId?: string): Promise<number> {
  if (!(testPlatforms ?? pushPlatforms()).length) return 0
  const due = db.prepare<unknown[], { id: string; workspace_id: string; name: string; discount_pct: number; min_qty: number; tiers: string; category: string | null; product: string | null }>(`
    SELECT pr.id, pr.workspace_id, pr.name, pr.discount_pct, pr.min_qty, pr.tiers, pr.category, p.name AS product
    FROM promotions pr LEFT JOIN products p ON p.id = pr.product_id
    WHERE pr.active = 1 AND pr.announced_at IS NULL ${workspaceId ? 'AND pr.workspace_id = ?' : ''}
  `).all(...(workspaceId ? [workspaceId] : []))
  let sent = 0
  for (const pr of due) {
    const today = localToday(new Date(), countryOf(pr.workspace_id).timeZone)
    const row = db.prepare<[string], { starts_on: string | null; ends_on: string | null }>('SELECT starts_on, ends_on FROM promotions WHERE id = ?').get(pr.id)!
    if ((row.starts_on && row.starts_on > today) || (row.ends_on && row.ends_on < today)) continue
    // Claim it first, so two runs can't both announce it.
    if (!db.prepare("UPDATE promotions SET announced_at = datetime('now') WHERE id = ? AND announced_at IS NULL").run(pr.id).changes) continue
    const tiers = pr.tiers ? pr.tiers.split(',').filter(Boolean) : []
    const users = db.prepare<unknown[], { user_id: string }>(`
      SELECT m.user_id FROM workspace_members m JOIN businesses b ON b.id = m.business_id
      WHERE m.workspace_id = ? AND m.member_type = 'client_user' AND m.status = 'active'
        ${tiers.length ? `AND b.tier IN (${tiers.map(() => '?').join(',')})` : ''}
    `).all(pr.workspace_id, ...tiers).map((r) => r.user_id)
    for (const d of devicesOf(users, pr.workspace_id)) {
      const tx = TEXT[d.lang]
      const msg = {
        title: fill(tx.deal, { name: pr.name }),
        body: fill(tx.dealBody, { pct: pr.discount_pct, qty: pr.min_qty, target: pr.product ?? pr.category ?? tx.catalog }),
        data: { promotionId: pr.id },
      }
      const res = await transport(d.platform, d.token, msg)
      if (res === 'ok') sent++
      if (res === 'gone') db.prepare('DELETE FROM push_devices WHERE token = ?').run(d.token)
    }
  }
  return sent
}

/** After a promotion is saved: announce it in the background if it is live now. */
export function promotionPush(workspaceId: string) {
  if (!(testPlatforms ?? pushPlatforms()).length) return
  setImmediate(() => { announcePromotions(workspaceId).catch((e) => console.warn(`promotion push failed: ${e.message}`)) })
}

/** Every 5 minutes, for promotions that start on a later date. */
export function schedulePromotionPush(log: (m: string) => void) {
  setInterval(() => { announcePromotions().then((n) => { if (n) log(`announced promotions to ${n} phones`) }).catch((e) => log(`promotion push failed: ${e.message}`)) }, 5 * 60_000).unref()
}
