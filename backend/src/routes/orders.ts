// routes/orders.ts — the order pipeline:
//   pending → approved → picking → delivery → delivered   (+ cancelled)
// One endpoint per transition. Stock side-effects are server-side and
// gated by transition, never by which caller hit the route.
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Actor, IdParams, JsonBody, Row } from '../types.ts'
import { db, tx } from '../db.ts'
import {
  uid, money, orderCode, ApiError,
  badRequest, notFound, conflict, unprocessable, oneOf } from '../util.ts'
import { requirePerm } from '../auth.ts'
import { logActivity, orderEvent } from '../events.ts'
import { autoAssignDriver } from '../dispatch.ts'
import { applyPayment } from '../payments.ts'
import { countryOf } from '../countries.ts'
import { deliveryDates, localToday } from '../delivery.ts'
import { deliveryRules } from './workspace.ts'
import { activePromos } from './promotions.ts'
import { linePriceFor } from '../shop-prices.ts'
import { shopPricesOf } from './shop-prices.ts'
import { invoiceCancelledSql, issueCreditNote, issueInvoice } from '../fiscal-docs.ts'
import { flushReceipts, issueReceipt } from '../fiscal-receipts.ts'
import { emptiesAtDelivery } from '../empties.ts'
import { recordReturns, returnedQtySql } from '../returns.ts'
import { creditOverpaid } from '../shop-credit.ts'

const iso = (s: string | null | undefined) => (s ? String(s).replace(' ', 'T') + 'Z' : s)

// ── Build the wire shape the frontend's adaptOrder() expects ────────────
// amount_due: what is still to pay on the order's invoice (null before invoicing),
// so the driver sees what to collect at the door. invoice_cancelled: a credit note
// cancelled its invoice, and a line's `returned`: units given back at delivery;
// revenue counts neither (src/prototype/margin.ts → soldLines).
const ORDER_SELECT = `
  SELECT o.*, b.name AS business_name, b.city, b.color, b.tier, u.name AS driver_name,
    (SELECT MAX(0, i.total - i.amount_paid - i.amount_credited) FROM invoices i WHERE i.order_id = o.id AND i.status != 'void' LIMIT 1) AS amount_due,
    ${invoiceCancelledSql('o')} AS invoice_cancelled
  FROM orders o
  JOIN businesses b ON b.id = o.business_id
  LEFT JOIN users u ON u.id = o.driver_user_id`
const LINE_COLS = `order_id, sku, name_at_purchase AS name, qty, unit_price AS price, vat_rate, COALESCE(list_price, unit_price) AS list_price, discount_pct,
  ${returnedQtySql('order_lines')} AS returned`
const orderByIdStmt = db.prepare<[string], Row>(`${ORDER_SELECT} WHERE o.id = ?`)
const linesByOrderStmt = db.prepare<[string], Row>(`SELECT ${LINE_COLS} FROM order_lines WHERE order_id = ?`)

function shapeOrder(o: Row, rawLines: Row[]) {
  const lines = rawLines.map(({ order_id: _, ...l }) => l)
  return {
    id: o.id,
    code: o.code,
    business_id: o.business_id,
    business_name: o.business_name,
    city: o.city,
    color: o.color,
    tier: o.tier,
    channel: o.channel,
    priority: o.priority,
    stage: o.stage,
    notes: o.notes || '',
    subtotal: o.subtotal,
    vat_total: o.vat_total,
    total: o.total,
    amount_due: o.amount_due == null ? null : money(o.amount_due),
    invoice_cancelled: !!o.invoice_cancelled,
    item_count: lines.reduce((s, l) => s + l.qty, 0),
    placed_at: iso(o.placed_at),
    delivery_date: o.delivery_date || null,
    standing_order_id: o.standing_order_id || null,
    van_load_id: o.van_load_id || null,
    approved_at: iso(o.approved_at),
    invoiced_at: iso(o.invoiced_at),
    picked_at: iso(o.picked_at),
    delivered_at: iso(o.delivered_at),
    driver_user_id: o.driver_user_id,
    driver_name: o.driver_name,
    lines,
  }
}


function buildOrder(id: string) {
  const o = orderByIdStmt.get(id)
  return o ? shapeOrder(o, linesByOrderStmt.all(id)) : null
}

export interface NewOrder {
  channel: string; priority: string; notes: string | null; deliveryDate: string | null
  /** Refuse totals under this (shops ordering themselves); 0 = no minimum. */
  minOrder?: number
  /** Set when a standing order created it (routes/standing.ts). */
  standingOrderId?: string | null
}

/** Insert a pending order and reserve its stock. Call inside tx(): it throws
 *  STOCK_SHORTAGE / BELOW_MINIMUM and the transaction rolls back. */
export function insertOrder(actor: Actor, biz: Row, merged: Map<string, number>, o: NewOrder): string {
  const products = []
  const shortages = []
  for (const [pid, qty] of merged) {
    const p = db.prepare('SELECT * FROM products WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(pid, actor.workspaceId)
    if (!p || !p.active) { shortages.push({ product_id: pid, requested: qty, available: 0, reason: 'unavailable' }); continue }
    const available = p.on_hand - p.reserved
    if (available < qty) shortages.push({ product_id: pid, sku: p.sku, requested: qty, available })
    products.push({ p, qty })
  }
  if (shortages.length) throw conflict('STOCK_SHORTAGE', 'one or more lines exceed available stock', { shortages })

  // Volume discounts: each line gets its best promotion for this shop's tier, today,
  // unless the shop's own price is cheaper (shop-prices.ts); they never add up.
  const promos = activePromos(actor.workspaceId)
  const shopRules = shopPricesOf(actor.workspaceId, biz.id)
  const today = localToday(new Date(), countryOf(actor.workspaceId).timeZone)
  let subtotal = 0
  let vatTotal = 0
  let total = 0
  const lineRows = products.map(({ p, qty }) => {
    const priced = linePriceFor(promos, shopRules, { productId: p.id, category: p.category, list: p.sale_price, qty }, { tier: biz.tier, date: today })
    const unit = priced.unit
    const lineTotal = money(unit * qty) // prices are VAT-inclusive
    const sub = lineTotal / (1 + p.vat_rate / 100)
    subtotal += sub
    vatTotal += lineTotal - sub
    total += lineTotal
    return { id: uid(), product_id: p.id, sku: p.sku, name: p.name, qty, unit_price: unit, vat_rate: p.vat_rate, line_total: lineTotal,
      list_price: p.sale_price, discount_pct: priced.discountPct,
      promotion_id: priced.promo?.id ?? null, shop_price_id: priced.rule?.id ?? null }
  })
  if (o.minOrder && o.minOrder > 0 && money(total) < o.minOrder)
    throw unprocessable('BELOW_MINIMUM', `the minimum order is €${o.minOrder.toFixed(2)}`, { minimum: o.minOrder, total: money(total) })

  const orderId = uid()
  const code = orderCode(actor.workspaceId)
  db.prepare(`
    INSERT INTO orders (id, workspace_id, code, business_id, channel, priority, stage, notes, subtotal, vat_total, total, delivery_date, standing_order_id)
    VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?)
  `).run(orderId, actor.workspaceId, code, biz.id, o.channel, o.priority, o.notes, money(subtotal), money(vatTotal), money(total), o.deliveryDate, o.standingOrderId ?? null)

  const insLine = db.prepare(`
    INSERT INTO order_lines (id, order_id, product_id, sku, name_at_purchase, qty, unit_price, vat_rate, line_total, list_price, discount_pct, promotion_id, shop_price_id)
    VALUES (@id, @order_id, @product_id, @sku, @name, @qty, @unit_price, @vat_rate, @line_total, @list_price, @discount_pct, @promotion_id, @shop_price_id)
  `)
  const bumpReserved = db.prepare('UPDATE products SET reserved = reserved + ? WHERE id = ?')
  const insMove = db.prepare(`
    INSERT INTO inventory_movements (id, workspace_id, product_id, kind, reserved_delta, ref_type, ref_id, performed_by)
    VALUES (?, ?, ?, 'reserve', ?, 'order', ?, ?)
  `)
  for (const lr of lineRows) {
    insLine.run({ ...lr, order_id: orderId })
    bumpReserved.run(lr.qty, lr.product_id)
    insMove.run(uid(), actor.workspaceId, lr.product_id, lr.qty, orderId, actor.userId ?? null)
  }

  orderEvent(orderId, actor, { kind: 'placed', toStage: 'pending', payload: { total: money(total), ...(o.standingOrderId ? { standing_order_id: o.standingOrderId } : {}) } })
  logActivity(actor, {
    kind: 'order.placed',
    message: `Order ${code} placed by ${biz.name}${o.standingOrderId ? ' (standing order)' : ''} — €${money(total).toFixed(2)}`,
    severity: 'ok', ref: { type: 'order', id: orderId, code },
  })
  return orderId
}

// Closed orders older than this stay out of the default list (it is reloaded
// often and cached on phones); ?all=1 returns everything.
const CLOSED_WINDOW_DAYS = 400

/**
 * Orders for GET /orders in two queries (rows + all their lines).
 * since: only orders with an event at or after that time (delta sync).
 */
function listOrders(wsId: string, businessId: string | null, { since, all }: { since?: string | null; all?: boolean }) {
  const where = ['o.workspace_id = ?']
  const args: unknown[] = [wsId]
  if (businessId) { where.push('o.business_id = ?'); args.push(businessId) }
  if (since) {
    where.push('o.id IN (SELECT order_id FROM order_events WHERE at >= ?)')
    args.push(since)
  } else if (!all) {
    where.push(`(o.stage NOT IN ('delivered', 'cancelled') OR o.placed_at >= datetime('now', '-${CLOSED_WINDOW_DAYS} days'))`)
  }
  const cond = where.join(' AND ')
  const rows = db.prepare(`${ORDER_SELECT} WHERE ${cond} ORDER BY o.placed_at ASC`).all(...args)
  const byOrder = new Map<string, Row[]>()
  for (const l of db.prepare(`SELECT ${LINE_COLS} FROM order_lines WHERE order_id IN (SELECT o.id FROM orders o WHERE ${cond})`).all(...args)) {
    const list = byOrder.get(l.order_id as string)
    if (list) list.push(l); else byOrder.set(l.order_id as string, [l])
  }
  return rows.map((o) => shapeOrder(o, byOrder.get(o.id as string) || []))
}

function loadOrder(req: FastifyRequest<{ Params: IdParams }>) {
  const o = db.prepare('SELECT * FROM orders WHERE id = ? AND workspace_id = ?')
    .get(req.params.id, req.auth.workspaceId)
  if (!o) throw notFound('order not found')
  if (req.auth.memberType === 'client_user' && o.business_id !== req.auth.businessId) {
    throw notFound('order not found')
  }
  return o
}

function assertStage(o: Row, expected: string) {
  if (o.stage !== expected) {
    // details.stage: where the order is now (the app says "already delivered" / "cancelled").
    throw unprocessable('WRONG_STAGE', `order is "${o.stage}", expected "${expected}"`, { stage: o.stage, expected })
  }
}

export default async function orderRoutes(app: FastifyInstance) {
  // ── GET /orders ──
  // ?since=<cursor from the last response> → only orders changed since then
  // (every order write adds an order_event). ?all=1 → no 400-day window.
  app.get<{ Querystring: { since?: string; all?: string } }>('/orders', { preHandler: requirePerm('ord.view') }, async (req) => {
    const since = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(req.query.since || '') ? req.query.since! : null
    // One second of overlap: an event written in this same second shows up again next time (merged by id).
    const cursor = db.prepare<[], { t: string }>("SELECT datetime('now', '-1 second') AS t").get()!.t
    const businessId = req.auth.memberType === 'client_user' ? req.auth.businessId : null
    const orders = listOrders(req.auth.workspaceId, businessId, { since, all: req.query.all === '1' })
    return { orders, cursor, delta: !!since }
  })

  // ── GET /orders/:id ──
  app.get<{ Params: IdParams }>('/orders/:id', { preHandler: requirePerm('ord.view') }, async (req) => {
    const o = loadOrder(req)
    const events = db.prepare('SELECT * FROM order_events WHERE order_id = ? ORDER BY at').all(o.id)
    return { order: buildOrder(o.id), events: events.map((e) => ({ ...e, at: iso(e.at) })) }
  })

  // ── POST /orders ── place an order (reserves stock atomically)
  app.post<{ Body: JsonBody }>('/orders', { preHandler: requirePerm('ord.create') }, async (req) => {
    const b: JsonBody = req.body ?? {}
    let businessId = b.businessId
    if (req.auth.memberType === 'client_user') businessId = req.auth.businessId
    if (!businessId) throw badRequest('businessId is required')

    const biz = db.prepare('SELECT * FROM businesses WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL')
      .get(businessId, req.auth.workspaceId)
    if (!biz) throw badRequest('unknown business')

    const rawLines = Array.isArray(b.lines) ? b.lines : []
    const merged = new Map()
    for (const l of rawLines) {
      const qty = Math.round(Number(l.qty) || 0)
      if (!l.productId || qty <= 0) continue
      merged.set(l.productId, (merged.get(l.productId) || 0) + qty)
    }
    if (merged.size === 0) throw badRequest('order must have at least one line with qty > 0')

    // Idempotency: replay the stored response if this key was already used, by
    // this same login: a key sent by another shop (or staff member) in the
    // workspace must never hand them someone else's order.
    const rawKey = req.headers['idempotency-key']
    const idemKey = typeof rawKey === 'string' && rawKey ? rawKey : null
    if (idemKey && idemKey.length > 200) throw badRequest('Idempotency-Key is too long')
    const idemScope = `order.place:${req.auth.memberId}`
    if (idemKey) {
      const prior = db.prepare(
        'SELECT response FROM idempotency_keys WHERE workspace_id = ? AND key = ? AND scope = ?',
      ).get(req.auth.workspaceId, idemKey, idemScope)
      if (prior) return JSON.parse(prior.response)
    }

    // When it arrives: a shop picks one of the next delivery dates; staff
    // taking an order by phone may promise any day from today on.
    const isClient = req.auth.memberType === 'client_user'
    const rules = deliveryRules(req.auth.workspaceId)
    const tz = countryOf(req.auth.workspaceId).timeZone
    const options = deliveryDates(rules, new Date(), tz, 10)
    let deliveryDate = options[0] ?? null
    if (b.deliveryDate != null && b.deliveryDate !== '') {
      const d = String(b.deliveryDate)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d))) throw badRequest('deliveryDate must be YYYY-MM-DD')
      if (isClient ? !options.includes(d) : d < localToday(new Date(), tz))
        throw unprocessable('DELIVERY_DATE', 'that day is not available for delivery', { options })
      deliveryDate = d
    }

    const result = tx(() => {
      const channel = oneOf(['Portal', 'Phone', 'Email', 'Manual'], b.channel) ? b.channel : (isClient ? 'Portal' : 'Manual')
      const priority = oneOf(['Low', 'Normal', 'High'], b.priority) ? b.priority : 'Normal'
      const notes = typeof b.notes === 'string' ? b.notes.trim().slice(0, 500) || null : null
      const orderId = insertOrder(req.auth, biz, merged, { channel, priority, notes, deliveryDate, minOrder: isClient ? rules.minOrder : 0 })
      return { order: buildOrder(orderId) }
    })

    if (idemKey) {
      db.prepare('INSERT OR IGNORE INTO idempotency_keys (key, workspace_id, scope, response) VALUES (?, ?, ?, ?)')
        .run(idemKey, req.auth.workspaceId, idemScope, JSON.stringify(result))
    }
    return result
  })

  // ── PATCH /orders/:id ── change lines, delivery day or note before invoicing
  // A shop may change its own order while it waits for approval; staff with
  // ord.create may change it until it is invoiced (after that the invoice is
  // fixed). The stock reservation moves by the difference only. Lines already
  // on the order keep the price they were ordered at; new products take
  // today's price.
  app.patch<{ Params: IdParams; Body: JsonBody }>('/orders/:id', { preHandler: requirePerm('ord.create') }, async (req) => {
    const o = loadOrder(req)
    const b: JsonBody = req.body ?? {}
    const isClient = req.auth.memberType === 'client_user'
    const editable = isClient ? ['pending'] : ['pending', 'approved']
    if (!editable.includes(o.stage)) {
      throw unprocessable('WRONG_STAGE', isClient ? 'this order is already approved — call your supplier to change it' : `a ${o.stage} order can no longer be changed`)
    }
    const tz = countryOf(req.auth.workspaceId).timeZone
    const rules = deliveryRules(req.auth.workspaceId)
    let deliveryDate: string | undefined
    if (b.deliveryDate !== undefined) {
      const d = String(b.deliveryDate || '')
      const options = deliveryDates(rules, new Date(), tz, 10)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || Number.isNaN(Date.parse(d))) throw badRequest('deliveryDate must be YYYY-MM-DD')
      if (d !== o.delivery_date && (isClient ? !options.includes(d) : d < localToday(new Date(), tz)))
        throw unprocessable('DELIVERY_DATE', 'that day is not available for delivery', { options })
      deliveryDate = d
    }

    const result = tx(() => {
      const before = db.prepare('SELECT * FROM order_lines WHERE order_id = ?').all(o.id)
      let changes: { sku: string; from: number; to: number }[] = []
      if (Array.isArray(b.lines)) {
        const want = new Map<string, number>()
        for (const l of b.lines) {
          const qty = Math.round(Number(l.qty) || 0)
          if (!l.productId || qty < 0) continue
          want.set(l.productId, (want.get(l.productId) || 0) + qty)
        }
        for (const [pid, q] of want) if (q === 0) want.delete(pid)
        if (want.size === 0) throw badRequest('an order needs at least one line — cancel it instead')
        const had = new Map(before.map((l) => [l.product_id, l]))
        const shortages = []
        const rows = []
        for (const [pid, qty] of want) {
          const p = db.prepare('SELECT * FROM products WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(pid, req.auth.workspaceId)
          const old = had.get(pid)
          if (!p || (!p.active && !old)) { shortages.push({ product_id: pid, requested: qty, available: 0, reason: 'unavailable' }); continue }
          const extra = qty - (old?.qty || 0)
          const available = p.on_hand - p.reserved
          if (extra > 0 && available < extra) shortages.push({ product_id: pid, sku: p.sku, requested: qty, available: available + (old?.qty || 0) })
          rows.push({ p, qty, old })
        }
        if (shortages.length) throw conflict('STOCK_SHORTAGE', 'one or more lines exceed available stock', { shortages })

        const bump = db.prepare('UPDATE products SET reserved = MAX(0, reserved + ?) WHERE id = ?')
        const mv = db.prepare(`
          INSERT INTO inventory_movements (id, workspace_id, product_id, kind, reserved_delta, ref_type, ref_id, performed_by, note)
          VALUES (?, ?, ?, ?, ?, 'order', ?, ?, 'order changed')
        `)
        const move = (pid: string, delta: number) => {
          if (!delta) return
          bump.run(delta, pid)
          mv.run(uid(), req.auth.workspaceId, pid, delta > 0 ? 'reserve' : 'release', delta, o.id, req.auth.userId)
        }
        for (const l of before) if (!want.has(l.product_id)) { move(l.product_id, -l.qty); changes.push({ sku: l.sku, from: l.qty, to: 0 }) }
        for (const { p, qty, old } of rows) {
          move(p.id, qty - (old?.qty || 0))
          if (qty !== (old?.qty || 0)) changes.push({ sku: p.sku, from: old?.qty || 0, to: qty })
        }

        db.prepare('DELETE FROM order_lines WHERE order_id = ?').run(o.id)
        const ins = db.prepare(`
          INSERT INTO order_lines (id, order_id, product_id, sku, name_at_purchase, qty, unit_price, vat_rate, line_total, list_price, discount_pct, promotion_id, shop_price_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        // A line whose quantity didn't change keeps exactly the price it was placed
        // at (a shop price that ended or was added since doesn't touch it). A changed
        // or new line is priced again from its list price: the volume discount follows
        // the new quantity, and the shop's own price applies when it is cheaper.
        const promos = activePromos(req.auth.workspaceId)
        const shopRules = shopPricesOf(req.auth.workspaceId, o.business_id)
        const biz = db.prepare('SELECT tier FROM businesses WHERE id = ?').get(o.business_id)
        const today = localToday(new Date(), tz)
        let subtotal = 0, vatTotal = 0, total = 0
        for (const { p, qty, old } of rows) {
          const list = old ? (old.list_price ?? old.unit_price) : p.sale_price
          const kept = old && old.qty === qty
          const priced = kept
            ? { unit: old.unit_price, discountPct: old.discount_pct ?? 0, promo: old.promotion_id ? { id: old.promotion_id } : null, rule: old.shop_price_id ? { id: old.shop_price_id } : null }
            : linePriceFor(promos, shopRules, { productId: p.id, category: p.category, list, qty }, { tier: biz?.tier, date: today })
          const price = priced.unit
          const vat = old ? old.vat_rate : p.vat_rate
          const lineTotal = kept ? old.line_total : money(price * qty)
          const sub = lineTotal / (1 + vat / 100)
          subtotal += sub; vatTotal += lineTotal - sub; total += lineTotal
          ins.run(uid(), o.id, p.id, old ? old.sku : p.sku, old ? old.name_at_purchase : p.name, qty, price, vat, lineTotal, list, priced.discountPct,
            priced.promo?.id ?? null, priced.rule?.id ?? null)
        }
        if (isClient && rules.minOrder > 0 && money(total) < rules.minOrder)
          throw unprocessable('BELOW_MINIMUM', `the minimum order is €${rules.minOrder.toFixed(2)}`, { minimum: rules.minOrder, total: money(total) })
        db.prepare('UPDATE orders SET subtotal = ?, vat_total = ?, total = ? WHERE id = ?').run(money(subtotal), money(vatTotal), money(total), o.id)
      }
      if (deliveryDate !== undefined) db.prepare('UPDATE orders SET delivery_date = ? WHERE id = ?').run(deliveryDate, o.id)
      if (b.notes !== undefined) db.prepare('UPDATE orders SET notes = ? WHERE id = ?').run(String(b.notes ?? '').trim().slice(0, 500) || null, o.id)

      const after = db.prepare('SELECT total, delivery_date FROM orders WHERE id = ?').get(o.id)!
      changes = changes.slice(0, 20)
      orderEvent(o.id, req.auth, { kind: 'edited', fromStage: o.stage, toStage: o.stage, payload: { changes, total_before: o.total, total: after.total, delivery_date: after.delivery_date } })
      logActivity(req.auth, {
        kind: 'order.edited',
        message: Math.abs(after.total - o.total) > 0.004
          ? `Order ${o.code} changed — €${o.total.toFixed(2)} → €${after.total.toFixed(2)}`
          : `Order ${o.code} changed`,
        ref: { type: 'order', id: o.id, code: o.code },
      })
      return { order: buildOrder(o.id) }
    })
    return result
  })

  // ── POST /orders/:id/approve ── pending → approved
  app.post<{ Params: IdParams }>('/orders/:id/approve', { preHandler: requirePerm('ord.approve') }, async (req) => {
    const o = loadOrder(req)
    assertStage(o, 'pending')
    tx(() => {
      db.prepare("UPDATE orders SET stage = 'approved', approved_by = ?, approved_at = datetime('now') WHERE id = ?")
        .run(req.auth.userId, o.id)
      orderEvent(o.id, req.auth, { kind: 'approved', fromStage: 'pending', toStage: 'approved' })
      logActivity(req.auth, {
        kind: 'order.approved', message: `Order ${o.code} approved`,
        ref: { type: 'order', id: o.id, code: o.code },
      })
    })
    return { order: buildOrder(o.id) }
  })

  // ── POST /orders/:id/invoice ── approved → picking (+ creates invoice)
  app.post<{ Params: IdParams }>('/orders/:id/invoice', { preHandler: requirePerm('fin.invoice') }, async (req) => {
    const o = loadOrder(req)
    assertStage(o, 'approved')
    const invoice = tx(() => {
      const biz = db.prepare('SELECT * FROM businesses WHERE id = ?').get(o.business_id)!
      const inv = issueInvoice(req.auth, o) // sequential number, frozen parties, sealed (fiscal-docs.ts)
      db.prepare('UPDATE businesses SET balance = balance + ? WHERE id = ?').run(o.total, o.business_id)
      db.prepare("UPDATE orders SET stage = 'picking', invoiced_by = ?, invoiced_at = datetime('now') WHERE id = ?")
        .run(req.auth.userId, o.id)
      orderEvent(o.id, req.auth, { kind: 'invoiced', fromStage: 'approved', toStage: 'picking', payload: { invoice_code: inv.code } })
      logActivity(req.auth, {
        kind: 'order.invoiced', message: `Invoice ${inv.code} issued for ${biz.name} — €${o.total.toFixed(2)}`,
        ref: { type: 'invoice', id: inv.id, code: inv.code },
      })
      return inv
    })
    return { order: buildOrder(o.id), invoice }
  })

  // ── POST /orders/:id/pick ── picking → delivery (decrements physical stock, assigns a driver)
  app.post<{ Params: IdParams }>('/orders/:id/pick', { preHandler: requirePerm('inv.adjust') }, async (req) => {
    const o = loadOrder(req)
    assertStage(o, 'picking')
    tx(() => {
      const lines = db.prepare('SELECT * FROM order_lines WHERE order_id = ?').all(o.id)
      const dec = db.prepare('UPDATE products SET on_hand = MAX(0, on_hand - ?), reserved = MAX(0, reserved - ?) WHERE id = ?')
      const mv = db.prepare(`
        INSERT INTO inventory_movements (id, workspace_id, product_id, kind, on_hand_delta, reserved_delta, ref_type, ref_id, performed_by)
        VALUES (?, ?, ?, 'pick', ?, ?, 'order', ?, ?)
      `)
      for (const l of lines) {
        dec.run(l.qty, l.qty, l.product_id)
        mv.run(uid(), req.auth.workspaceId, l.product_id, -l.qty, -l.qty, o.id, req.auth.userId)
      }
      db.prepare("UPDATE orders SET stage = 'delivery', picked_by = ?, picked_at = datetime('now') WHERE id = ?")
        .run(req.auth.userId, o.id)
      orderEvent(o.id, req.auth, { kind: 'picked', fromStage: 'picking', toStage: 'delivery' })
      logActivity(req.auth, {
        kind: 'order.picked', message: `Order ${o.code} picked & packed`,
        ref: { type: 'order', id: o.id, code: o.code },
      })
      // The zone's driver, else the least busy one (dispatch.ts); the Owner can change it.
      if (!o.driver_user_id) autoAssignDriver(req.auth, o)
    })
    return { order: buildOrder(o.id) }
  })

  // ── POST /orders/:id/assign-driver ── stays at "delivery", sets or changes the driver.
  // log.assign is the Owner's alone: drivers are given automatically at /pick.
  app.post<{ Params: IdParams; Body: JsonBody }>('/orders/:id/assign-driver', { preHandler: requirePerm('log.assign') }, async (req) => {
    const o = loadOrder(req)
    if (!oneOf(['delivery'], o.stage)) {
      throw unprocessable('WRONG_STAGE', 'order must be picked (stage "delivery") before a driver is assigned')
    }
    const driverUserId = req.body?.driverUserId
    const drv = db.prepare(`
      SELECT u.id, u.name FROM workspace_members wm JOIN users u ON u.id = wm.user_id
      WHERE wm.workspace_id = ? AND wm.user_id = ? AND wm.role_key = 'driver' AND wm.status != 'disabled'
    `).get(req.auth.workspaceId, driverUserId)
    if (!drv) throw badRequest('unknown driver')
    if (drv.id === o.driver_user_id) return { order: buildOrder(o.id) }   // already theirs: nothing to record
    const before = o.driver_user_id ? db.prepare('SELECT name FROM users WHERE id = ?').get(o.driver_user_id)?.name : null
    tx(() => {
      db.prepare('UPDATE orders SET driver_user_id = ? WHERE id = ?').run(drv.id, o.id)
      orderEvent(o.id, req.auth, { kind: 'driver_assigned', payload: before ? { driver: drv.name, from: before } : { driver: drv.name } })
      logActivity(req.auth, {
        kind: 'order.dispatched', message: before ? `Order ${o.code} moved from ${before} to ${drv.name}` : `Order ${o.code} assigned to ${drv.name}`,
        ref: { type: 'order', id: o.id, code: o.code },
      })
    })
    return { order: buildOrder(o.id) }
  })

  // ── POST /orders/:id/deliver ── delivery → delivered
  app.post<{ Params: IdParams; Body: JsonBody }>('/orders/:id/deliver', { preHandler: requirePerm('log.view') }, async (req) => {
    const o = loadOrder(req)
    const body: JsonBody = req.body ?? {}
    // A delivery recorded offline on the phone syncs later with the moment it
    // actually happened; accept that time if it's within the last 3 days.
    const at = body.deliveredAt ? Date.parse(String(body.deliveredAt)) : NaN
    const deliveredAt = Number.isFinite(at) && at <= Date.now() + 60_000 && Date.now() - at < 3 * 86400_000
      ? new Date(at).toISOString().replace('T', ' ').slice(0, 19)
      : null
    // The same delivery sent again by the person who recorded it (the answer was
    // lost on a bad connection, or the phone's outbox retried): it is done, and
    // nothing changes. Delivered by someone else, or cancelled: WRONG_STAGE.
    if (o.stage === 'delivered' && deliveredAt && o.delivered_at === deliveredAt && o.driver_user_id === req.auth.userId) {
      return { order: buildOrder(o.id) }
    }
    assertStage(o, 'delivery')
    // A driver confirms only their own stops; only the Owner (log.assign) gives them
    // out, and may mark any one done. An order no driver has yet goes to whoever delivers it.
    if (o.driver_user_id && o.driver_user_id !== req.auth.userId && !req.auth.perms.has('log.assign')) {
      throw new ApiError(403, 'NOT_YOUR_DELIVERY', "this delivery is another driver's")
    }
    const cash = money(Number(body.cashCollected) || 0)
    if (!Number.isFinite(cash)) throw badRequest('cashCollected must be an amount')
    tx(() => {
      const driver = o.driver_user_id || req.auth.userId
      db.prepare("UPDATE orders SET stage = 'delivered', driver_user_id = ?, delivered_at = COALESCE(?, datetime('now')) WHERE id = ?")
        .run(driver, deliveredAt, o.id)
      db.prepare(`
        INSERT INTO deliveries (order_id, signed_by_name, notes, exception, delivered_by)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT (order_id) DO UPDATE SET
          signed_by_name = excluded.signed_by_name, notes = excluded.notes,
          exception = excluded.exception, delivered_at = datetime('now')
      `).run(o.id, body.signedByName || 'Signed on delivery', body.notes || null,
        oneOf(['none', 'damaged', 'refused', 'partial'], body.exception) ? body.exception : 'none', driver)
      // Goods the shop gave back are credited first (returns.ts), so the cash
      // below is paid against what the shop actually kept.
      recordReturns(req.auth, o, body.returns)
      // Cash the driver collected at the door pays this order's invoice, up to
      // what is still due; anything above that is the shop's credit (shop-credit.ts),
      // kept as a cash payment of this delivery so the driver's count includes it.
      if (cash > 0) {
        const inv = db.prepare("SELECT * FROM invoices WHERE order_id = ? AND status NOT IN ('void', 'paid')").get(o.id)
        const due = inv ? money(inv.total - inv.amount_paid - inv.amount_credited) : 0
        // On the day it was taken (an offline delivery syncs later), for the driver's cash count (cash.ts).
        const on = localToday(deliveredAt ? new Date(`${deliveredAt.replace(' ', 'T')}Z`) : new Date(), countryOf(req.auth.workspaceId).timeZone)
        const paid = inv && due > 0 ? Math.min(cash, due) : 0
        if (inv && paid > 0) applyPayment(req.auth, inv, paid, 'cash', `${o.code} · delivery`, { orderId: o.id, on })
        if (cash - paid > 0.004) creditOverpaid(req.auth, o, money(cash - paid), on)
      }
      orderEvent(o.id, req.auth, {
        kind: 'delivered', fromStage: 'delivery', toStage: 'delivered',
        payload: { signed_by: body.signedByName || 'Signed on delivery' },
      })
      logActivity(req.auth, {
        kind: 'order.delivered', message: `Order ${o.code} delivered`,
        severity: 'ok', ref: { type: 'order', id: o.id, code: o.code },
      })
      // Crates and kegs: the full ones go to the shop, the empties it gave back return (empties.ts).
      emptiesAtDelivery(req.auth, o, body.emptiesReturned)
      // A final consumer gets a fiscal receipt at the moment of supply (fiscal-receipts.ts).
      const kind = (db.prepare('SELECT kind FROM businesses WHERE id = ?').get(o.business_id) as { kind?: string })?.kind
      if (kind === 'consumer') issueReceipt(req.auth, o, cash)
    })
    flushReceipts(req.auth.workspaceId) // report it now; a failure stays queued and is retried
    return { order: buildOrder(o.id) }
  })

  // ── POST /orders/:id/cancel ── releases the stock reservation
  app.post<{ Params: IdParams; Body: JsonBody }>('/orders/:id/cancel', { preHandler: requirePerm('ord.approve') }, async (req) => {
    const o = loadOrder(req)
    // Only while the goods are still in the warehouse. After picking the stock
    // has left and the order holds no reservation, so "releasing" it would eat
    // into other orders' reservations; a refused delivery is a return, not a cancel.
    if (!['pending', 'approved', 'picking'].includes(o.stage)) {
      throw unprocessable('WRONG_STAGE', o.stage === 'delivery' ? 'this order is out for delivery — it can no longer be cancelled' : `cannot cancel a ${o.stage} order`)
    }
    const reason = String(req.body?.reason ?? '').trim().slice(0, 200) || 'cancelled'
    // An issued invoice is cancelled by a credit note, never deleted (fiscal-docs.ts).
    // What was already paid on it becomes the shop's credit (`credited`, shop-credit.ts).
    const inv = db.prepare("SELECT * FROM invoices WHERE order_id = ? AND status != 'void'").get(o.id)
    const credited = tx(() => {
      const cn = inv ? issueCreditNote(req.auth, inv, `order ${o.code} cancelled: ${reason}`) : null
      cancelInWarehouse(req.auth, o, reason)
      return cn?.toCredit ?? 0
    })
    return { order: buildOrder(o.id), credited }
  })
}

/** Cancel an order whose goods are still in the warehouse: release its stock
 *  reservation and close it. The caller deals with the invoice. Call inside tx(). */
export function cancelInWarehouse(actor: Actor, o: Row, reason: string) {
  const lines = db.prepare('SELECT * FROM order_lines WHERE order_id = ?').all(o.id)
  const rel = db.prepare('UPDATE products SET reserved = MAX(0, reserved - ?) WHERE id = ?')
  const mv = db.prepare(`
    INSERT INTO inventory_movements (id, workspace_id, product_id, kind, reserved_delta, ref_type, ref_id, performed_by)
    VALUES (?, ?, ?, 'release', ?, 'order', ?, ?)
  `)
  for (const l of lines) {
    rel.run(l.qty, l.product_id)
    mv.run(uid(), actor.workspaceId, l.product_id, -l.qty, o.id, actor.userId ?? null)
  }
  db.prepare("UPDATE orders SET stage = 'cancelled', cancelled_by = ?, cancelled_at = datetime('now'), cancel_reason = ? WHERE id = ?")
    .run(actor.userId ?? null, reason, o.id)
  orderEvent(o.id, actor, { kind: 'cancelled', fromStage: o.stage, toStage: 'cancelled' })
  logActivity(actor, {
    kind: 'order.cancelled', message: `Order ${o.code} cancelled`,
    severity: 'warning', ref: { type: 'order', id: o.id, code: o.code },
  })
}

export { buildOrder }
