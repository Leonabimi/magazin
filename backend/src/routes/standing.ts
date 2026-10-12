// routes/standing.ts — standing orders: "every Monday and Thursday, these
// lines". A shop sets one up for itself (or staff with ord.create do it for
// the shop); runStandingOrders() then places a pending order for each matching
// delivery day, as soon as that day is the next one a new order can arrive on
// (delivery.ts). The order is an ordinary pending order, so the shop can still
// change it (PATCH /orders/:id) before the cut-off and staff approve it as usual.
//
// When stock is short, the order is placed with what is available and the run
// is marked 'partial'; when nothing is available, or the shop is on hold, the
// day is 'skipped'. Either way the team sees a warning in the activity feed.
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Actor, IdParams, JsonBody, Row } from '../types.ts'
import { db, tx } from '../db.ts'
import { uid, badRequest, notFound } from '../util.ts'
import { requirePerm } from '../auth.ts'
import { logActivity } from '../events.ts'
import { countryOf } from '../countries.ts'
import { deliveryDates, parseDays } from '../delivery.ts'
import { deliveryRules } from './workspace.ts'
import { buildOrder, insertOrder } from './orders.ts'

interface Line { productId: string; qty: number }

const isoWeekday = (date: string) => new Date(date + 'T12:00:00Z').getUTCDay() || 7

/** What the app shows: the lines with product names, and the next day it will order for. */
function shape(r: Row) {
  const lines: Line[] = JSON.parse(r.lines)
  // Only this workspace's products: a line naming any other id shows as removed.
  const names = db.prepare<[string, string], { id: string; sku: string; name: string; sale_price: number }>('SELECT id, sku, name, sale_price FROM products WHERE id = ? AND workspace_id = ?')
  const days = parseDays(r.days)
  const next = deliveryDates(deliveryRules(r.workspace_id), new Date(), countryOf(r.workspace_id).timeZone, 14).find((d) => days.includes(isoWeekday(d))) ?? null
  const last = db.prepare<[string], { delivery_date: string; status: string; order_id: string | null }>(
    'SELECT delivery_date, status, order_id FROM standing_order_runs WHERE standing_order_id = ? ORDER BY delivery_date DESC LIMIT 1').get(r.id)
  return {
    id: r.id, business_id: r.business_id, business_name: r.business_name, days, notes: r.notes || '', active: !!r.active,
    lines: lines.map((l) => { const p = names.get(l.productId, r.workspace_id); return { productId: l.productId, qty: l.qty, sku: p?.sku ?? null, name: p?.name ?? '(removed product)', price: p?.sale_price ?? 0 } }),
    next_delivery: r.active ? next : null,
    last_run: last ?? null,
    created_at: r.created_at,
  }
}

const SELECT = 'SELECT s.*, b.name AS business_name FROM standing_orders s JOIN businesses b ON b.id = s.business_id'

function cleanLines(raw: unknown): Line[] {
  const merged = new Map<string, number>()
  for (const l of Array.isArray(raw) ? raw : []) {
    const qty = Math.round(Number(l?.qty) || 0)
    if (typeof l?.productId === 'string' && qty > 0) merged.set(l.productId, (merged.get(l.productId) || 0) + qty)
  }
  return [...merged].map(([productId, qty]) => ({ productId, qty }))
}

/** Do all these lines name live products of this workspace? */
function knownProducts(lines: Line[], workspaceId: string): boolean {
  const known = db.prepare('SELECT COUNT(*) AS n FROM products WHERE workspace_id = ? AND deleted_at IS NULL AND id IN (' + lines.map(() => '?').join(',') + ')')
    .get(workspaceId, ...lines.map((l) => l.productId)) as { n: number }
  return known.n === lines.length
}

function cleanDays(raw: unknown, workspaceId: string): string {
  const days = Array.isArray(raw) ? [...new Set(raw.map(Number))].filter((d) => Number.isInteger(d) && d >= 1 && d <= 7).sort() : []
  if (!days.length) throw badRequest('pick at least one day')
  const allowed = deliveryRules(workspaceId).days
  const off = days.filter((d) => !allowed.includes(d))
  if (off.length) throw badRequest('the supplier does not deliver on one of those days', { allowed })
  return days.join(',')
}

function load(req: FastifyRequest<{ Params: IdParams }>) {
  const r = db.prepare(`${SELECT} WHERE s.id = ? AND s.workspace_id = ?`).get(req.params.id, req.auth.workspaceId)
  if (!r || (req.auth.memberType === 'client_user' && r.business_id !== req.auth.businessId)) throw notFound('standing order not found')
  return r
}

export default async function standingRoutes(app: FastifyInstance) {
  app.get<{ Querystring: { businessId?: string } }>('/standing-orders', { preHandler: requirePerm('ord.view') }, async (req) => {
    const biz = req.auth.memberType === 'client_user' ? req.auth.businessId : req.query.businessId
    const rows = biz
      ? db.prepare(`${SELECT} WHERE s.workspace_id = ? AND s.business_id = ? ORDER BY s.created_at`).all(req.auth.workspaceId, biz)
      : db.prepare(`${SELECT} WHERE s.workspace_id = ? ORDER BY b.name, s.created_at`).all(req.auth.workspaceId)
    return { standingOrders: rows.map(shape) }
  })

  app.post<{ Body: JsonBody }>('/standing-orders', { preHandler: requirePerm('ord.create') }, async (req) => {
    const b: JsonBody = req.body ?? {}
    const businessId = req.auth.memberType === 'client_user' ? req.auth.businessId : b.businessId
    const biz = db.prepare('SELECT id, name FROM businesses WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(businessId, req.auth.workspaceId)
    if (!biz) throw badRequest('unknown business')
    const lines = cleanLines(b.lines)
    if (!lines.length) throw badRequest('a standing order needs at least one line')
    if (!knownProducts(lines, req.auth.workspaceId)) throw badRequest('unknown product in the lines')
    const id = uid()
    db.prepare('INSERT INTO standing_orders (id, workspace_id, business_id, days, lines, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .run(id, req.auth.workspaceId, biz.id, cleanDays(b.days, req.auth.workspaceId), JSON.stringify(lines), String(b.notes ?? '').trim().slice(0, 500) || null, req.auth.userId)
    logActivity(req.auth, { kind: 'standing.created', message: `Standing order set up for ${biz.name}`, ref: { type: 'standing_order', id } })
    return { standingOrder: shape(db.prepare(`${SELECT} WHERE s.id = ?`).get(id)!) }
  })

  app.patch<{ Params: IdParams; Body: JsonBody }>('/standing-orders/:id', { preHandler: requirePerm('ord.create') }, async (req) => {
    const r = load(req)
    const b: JsonBody = req.body ?? {}
    const set: Record<string, unknown> = {}
    if (b.days !== undefined) set.days = cleanDays(b.days, req.auth.workspaceId)
    if (b.lines !== undefined) {
      const lines = cleanLines(b.lines)
      if (!lines.length) throw badRequest('a standing order needs at least one line')
      // Another workspace's product id answers like any id from elsewhere: not found.
      if (!knownProducts(lines, req.auth.workspaceId)) throw notFound('product not found')
      set.lines = JSON.stringify(lines)
    }
    if (b.active !== undefined) set.active = b.active ? 1 : 0
    if (b.notes !== undefined) set.notes = String(b.notes ?? '').trim().slice(0, 500) || null
    const cols = Object.keys(set)
    if (cols.length) {
      db.prepare(`UPDATE standing_orders SET ${cols.map((c) => `${c} = @${c}`).join(', ')}, updated_at = datetime('now') WHERE id = @id`).run({ ...set, id: r.id })
      if (b.active !== undefined) logActivity(req.auth, { kind: 'standing.updated', message: `Standing order for ${r.business_name} ${b.active ? 'resumed' : 'paused'}`, ref: { type: 'standing_order', id: r.id } })
    }
    return { standingOrder: shape(db.prepare(`${SELECT} WHERE s.id = ?`).get(r.id)!) }
  })

  app.delete<{ Params: IdParams }>('/standing-orders/:id', { preHandler: requirePerm('ord.create') }, async (req) => {
    const r = load(req)
    db.prepare('DELETE FROM standing_orders WHERE id = ?').run(r.id)
    logActivity(req.auth, { kind: 'standing.deleted', message: `Standing order for ${r.business_name} stopped`, ref: { type: 'standing_order', id: r.id } })
    return { ok: true }
  })
}

/** Place the orders that are due. Safe to call as often as you like: each
 *  standing order is handled once per delivery day. Returns what it did. */
export function runStandingOrders(now: Date = new Date()) {
  const done: { standingOrderId: string; deliveryDate: string; status: string; orderCode?: string }[] = []
  const due = db.prepare(`${SELECT} WHERE s.active = 1 AND b.deleted_at IS NULL`).all()
  const ran = db.prepare('SELECT 1 FROM standing_order_runs WHERE standing_order_id = ? AND delivery_date = ?')
  const record = db.prepare('INSERT INTO standing_order_runs (standing_order_id, delivery_date, order_id, status, detail) VALUES (?, ?, ?, ?, ?)')
  for (const so of due) {
    const next = deliveryDates(deliveryRules(so.workspace_id), now, countryOf(so.workspace_id).timeZone, 1)[0]
    if (!next || !parseDays(so.days).includes(isoWeekday(next)) || ran.get(so.id, next)) continue
    const actor: Actor = { workspaceId: so.workspace_id, name: 'Standing order' }
    const biz = db.prepare('SELECT * FROM businesses WHERE id = ?').get(so.business_id)!
    tx(() => {
      if (biz.status !== 'active') {
        record.run(so.id, next, null, 'skipped', `shop is ${biz.status}`)
        logActivity(actor, { kind: 'standing.skipped', severity: 'warning', message: `Standing order for ${biz.name} skipped — the shop is ${biz.status === 'on_hold' ? 'on hold' : biz.status}` })
        done.push({ standingOrderId: so.id, deliveryDate: next, status: 'skipped' })
        return
      }
      // Take what is in stock; note what isn't.
      const want: Line[] = JSON.parse(so.lines)
      const merged = new Map<string, number>()
      const short: string[] = []
      for (const l of want) {
        const p = db.prepare('SELECT name, on_hand, reserved, active FROM products WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(l.productId, so.workspace_id)
        const can = p && p.active ? Math.max(0, Math.min(l.qty, p.on_hand - p.reserved)) : 0
        if (can > 0) merged.set(l.productId, can)
        if (can < l.qty) short.push(`${p?.name ?? 'a removed product'} (${can}/${l.qty})`)
      }
      if (!merged.size) {
        record.run(so.id, next, null, 'skipped', `nothing in stock: ${short.join(', ')}`)
        logActivity(actor, { kind: 'standing.skipped', severity: 'warning', message: `Standing order for ${biz.name} skipped — nothing in stock (${short.join(', ')})` })
        done.push({ standingOrderId: so.id, deliveryDate: next, status: 'skipped' })
        return
      }
      const notes = [so.notes, short.length ? `Short: ${short.join(', ')}` : null].filter(Boolean).join(' · ') || null
      const orderId = insertOrder(actor, biz, merged, { channel: 'Portal', priority: 'Normal', notes, deliveryDate: next, standingOrderId: so.id })
      const status = short.length ? 'partial' : 'placed'
      record.run(so.id, next, orderId, status, short.length ? `short: ${short.join(', ')}` : null)
      if (short.length) logActivity(actor, { kind: 'standing.partial', severity: 'warning', message: `Standing order for ${biz.name} placed without ${short.join(', ')} — not enough stock` })
      done.push({ standingOrderId: so.id, deliveryDate: next, status, orderCode: buildOrder(orderId)?.code })
    })
  }
  return done
}

/** Check every 5 minutes while the server runs (and once at start). */
export function scheduleStandingOrders(log: (m: string) => void) {
  const run = () => {
    try {
      for (const d of runStandingOrders()) log(`standing order ${d.standingOrderId} → ${d.status} for ${d.deliveryDate}${d.orderCode ? ` (${d.orderCode})` : ''}`)
    } catch (e) { log(`standing orders failed: ${(e as Error).message}`) }
  }
  run()
  setInterval(run, 5 * 60_000).unref()
}
