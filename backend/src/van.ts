// van.ts — van sales: the driver sells from stock loaded into the van, not
// from orders placed before.
//
//   - Morning: the warehouse loads a driver's van (loadVan). The goods leave the
//     warehouse's stock (on_hand, a 'pick' movement with ref_type 'van'); normal
//     orders can't take them. Loading again the same day adds to the open load.
//   - At the shop: the driver sells from it (sellFromVan). One transaction makes
//     the order (already delivered, orders.van_load_id), issues the tax invoice,
//     books the cash against it (above what is due: shop credit), counts the
//     empties and, for a final consumer, the fiscal receipt — what a delivery
//     does. Prices are the shop's own and the promotions of the sale's day.
//     A sale made without signal syncs later with the moment it happened (the
//     shop got a delivery note at the door); the invoice is issued then, with
//     that day as the date of supply, in the one gapless invoice series.
//   - Evening: the driver presses "Back at the warehouse" (markBack) and the
//     warehouse counts what came back (checkVan): it goes back into stock (a
//     'return' movement). What it counts short is recorded as missing and
//     reported; the driver is not charged. A sale made offline before the count
//     still syncs: it takes from what was missing.
//
// In the van now = loaded − sold − counted (van_load_lines; sold from the
// van's orders). Never below 0 (integrity.ts checks it).
import type { Auth, Row } from './types.ts'
import { db } from './db.ts'
import { badRequest, conflict, money, notFound, orderCode, uid, unprocessable } from './util.ts'
import { logActivity, orderEvent } from './events.ts'
import { countryOf } from './countries.ts'
import { localToday } from './delivery.ts'
import { linePriceFor } from './shop-prices.ts'
import type { ShopPrice } from './shop-prices.ts'
import type { Promo } from './promotions.ts'
import { activePromos } from './routes/promotions.ts'
import { shopPricesOf } from './routes/shop-prices.ts'
import { issueInvoice } from './fiscal-docs.ts'
import { applyPayment } from './payments.ts'
import { creditOverpaid } from './shop-credit.ts'
import { emptiesAtDelivery } from './empties.ts'
import { issueReceipt } from './fiscal-receipts.ts'

export interface VanLine {
  product_id: string
  sku: string
  name: string
  category: string | null
  unit: string | null
  returnable: boolean
  loaded: number
  sold: number
  /** Counted back by the warehouse (null until the count). */
  counted: number | null
  /** Still in the van (0 once counted). */
  in_van: number
  /** Not sold and not counted back (only once counted). */
  missing: number
  /** For the driver's prices only (GET /van/mine): the catalog price with VAT and its rate. */
  list_price?: number
  vat_rate?: number
}

export interface VanLoad {
  id: string
  driver_user_id: string
  driver_name: string
  status: 'open' | 'back' | 'checked'
  loaded_at: string
  loaded_by_name: string | null
  back_at: string | null
  checked_at: string | null
  checked_by_name: string | null
  lines: VanLine[]
  /** Units in the van now, and missing after the count. */
  in_van: number
  missing: number
}

/** Units of a load line sold so far: the van's orders. */
const SOLD = `(SELECT TOTAL(ol.qty) FROM order_lines ol JOIN orders o ON o.id = ol.order_id WHERE o.van_load_id = l.load_id AND ol.product_id = l.product_id)`

const loadRow = (workspaceId: string, id: string) => db.prepare<[string, string], Row>(`
  SELECT v.*, u.name AS driver_name, ul.name AS loaded_by_name, uc.name AS checked_by_name FROM van_loads v
  JOIN users u ON u.id = v.driver_user_id LEFT JOIN users ul ON ul.id = v.loaded_by LEFT JOIN users uc ON uc.id = v.checked_by
  WHERE v.id = ? AND v.workspace_id = ?`).get(id, workspaceId)

function shape(v: Row, withPrices: boolean): VanLoad {
  const rows = db.prepare<[string], Row>(`
    SELECT l.product_id, l.qty AS loaded, l.counted, ${SOLD} AS sold,
           p.sku, p.name, p.category, p.unit, p.returnable, p.sale_price, p.vat_rate
    FROM van_load_lines l JOIN products p ON p.id = l.product_id WHERE l.load_id = ? ORDER BY p.category, p.name`).all(v.id)
  const checked = v.status === 'checked'
  const lines: VanLine[] = rows.map((r) => {
    const left = Math.max(0, r.loaded - r.sold - (r.counted ?? 0))
    return {
      product_id: r.product_id, sku: r.sku, name: r.name, category: r.category ?? null, unit: r.unit ?? null, returnable: !!r.returnable,
      loaded: r.loaded, sold: r.sold, counted: r.counted ?? null, in_van: checked ? 0 : left, missing: checked ? left : 0,
      ...(withPrices ? { list_price: r.sale_price, vat_rate: r.vat_rate } : {}),
    }
  })
  return {
    id: v.id, driver_user_id: v.driver_user_id, driver_name: v.driver_name, status: v.status,
    loaded_at: v.loaded_at, loaded_by_name: v.loaded_by_name ?? null, back_at: v.back_at ?? null,
    checked_at: v.checked_at ?? null, checked_by_name: v.checked_by_name ?? null, lines,
    in_van: lines.reduce((s, l) => s + l.in_van, 0), missing: lines.reduce((s, l) => s + l.missing, 0),
  }
}

/** One load of this workspace, as the warehouse sees it (no prices). */
export function vanLoad(workspaceId: string, id: string): VanLoad | null {
  const v = loadRow(workspaceId, id)
  return v ? shape(v, false) : null
}

/** The driver's load that isn't counted yet (open, or back at the warehouse). */
function currentLoadRow(workspaceId: string, driverId: string) {
  return db.prepare<[string, string], Row>("SELECT * FROM van_loads WHERE workspace_id = ? AND driver_user_id = ? AND status != 'checked' ORDER BY loaded_at DESC LIMIT 1")
    .get(workspaceId, driverId)
}

/**
 * The loads the warehouse works with: every one not counted yet, and those
 * counted in the last `days` days (newest first).
 */
export function vanLoads(workspaceId: string, days = 14): VanLoad[] {
  return db.prepare<[string, string], Row>(`
    SELECT v.*, u.name AS driver_name, ul.name AS loaded_by_name, uc.name AS checked_by_name FROM van_loads v
    JOIN users u ON u.id = v.driver_user_id LEFT JOIN users ul ON ul.id = v.loaded_by LEFT JOIN users uc ON uc.id = v.checked_by
    WHERE v.workspace_id = ? AND (v.status != 'checked' OR v.checked_at >= datetime('now', ?))
    ORDER BY v.status = 'checked', v.loaded_at DESC`).all(workspaceId, `-${days} days`).map((v) => shape(v, false))
}

/**
 * What the driver's phone keeps to sell from the van, also without signal: the
 * load with prices, the promotions and every shop's agreed prices. `overLimit`:
 * the shops already at or over their credit limit, without any amounts (drivers
 * don't see shops' money), so "pay later" warns.
 */
export function myVan(auth: Auth): { load: VanLoad | null; pricing: { promotions: Promo[]; shopPrices: (ShopPrice & { businessId: string })[]; overLimit: string[] } | null } {
  const v = currentLoadRow(auth.workspaceId, auth.userId)
  if (!v) return { load: null, pricing: null }
  const load = shape(loadRow(auth.workspaceId, v.id)!, true)
  const ids = new Set(load.lines.map((l) => l.product_id))
  // Only the rules that can price what is in this van: its products', and whole-catalog ones.
  const shopPrices = db.prepare<[string], Row>('SELECT id, business_id, product_id, kind, value, ends_on FROM shop_prices WHERE workspace_id = ?').all(auth.workspaceId)
    .filter((r) => !r.product_id || ids.has(r.product_id))
    .map((r) => ({ id: r.id, businessId: r.business_id, productId: r.product_id || null, kind: r.kind, value: r.value, endsOn: r.ends_on || null }))
  const overLimit = db.prepare<[string], { id: string }>('SELECT id FROM businesses WHERE workspace_id = ? AND deleted_at IS NULL AND credit_limit > 0 AND balance >= credit_limit')
    .all(auth.workspaceId).map((r) => r.id)
  return { load, pricing: { promotions: activePromos(auth.workspaceId), shopPrices, overLimit } }
}

/** { productId: qty } from [{ productId, qty }], whole positive quantities only. */
function merge(raw: unknown): Map<string, number> {
  const out = new Map<string, number>()
  for (const l of Array.isArray(raw) ? raw : []) {
    const qty = Number(l?.qty)
    if (!l?.productId || !Number.isInteger(qty) || qty <= 0) continue
    out.set(String(l.productId), (out.get(String(l.productId)) || 0) + qty)
  }
  return out
}

/** The warehouse loads a driver's van; again the same day adds to the open load. Call inside tx(). */
export function loadVan(auth: Auth, driverId: unknown, rawLines: unknown): string {
  const driver = db.prepare<[string, string], { id: string; name: string }>(`
    SELECT u.id, u.name FROM workspace_members wm JOIN users u ON u.id = wm.user_id
    WHERE wm.workspace_id = ? AND wm.user_id = ? AND wm.role_key = 'driver' AND wm.status != 'disabled'`).get(auth.workspaceId, String(driverId ?? ''))
  if (!driver) throw badRequest('unknown driver')
  const want = merge(rawLines)
  if (!want.size) throw badRequest('load at least one product')
  const current = currentLoadRow(auth.workspaceId, driver.id)
  if (current?.status === 'back') throw conflict('VAN_NOT_COUNTED', 'count what came back on this van before loading it again')
  const shortages = []
  const products: { p: Row; qty: number }[] = []
  for (const [pid, qty] of want) {
    const p = db.prepare<[string, string], Row>('SELECT * FROM products WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(pid, auth.workspaceId)
    if (!p || !p.active) { shortages.push({ product_id: pid, requested: qty, available: 0, reason: 'unavailable' }); continue }
    const available = p.on_hand - p.reserved
    if (available < qty) shortages.push({ product_id: pid, sku: p.sku, requested: qty, available })
    products.push({ p, qty })
  }
  if (shortages.length) throw conflict('STOCK_SHORTAGE', 'one or more lines exceed available stock', { shortages })

  const loadId = current?.id ?? uid()
  if (!current) db.prepare('INSERT INTO van_loads (id, workspace_id, driver_user_id, loaded_by) VALUES (?, ?, ?, ?)').run(loadId, auth.workspaceId, driver.id, auth.userId)
  const line = db.prepare('INSERT INTO van_load_lines (id, load_id, product_id, qty) VALUES (?, ?, ?, ?) ON CONFLICT (load_id, product_id) DO UPDATE SET qty = qty + excluded.qty')
  const out = db.prepare("UPDATE products SET on_hand = on_hand - ?, updated_at = datetime('now') WHERE id = ?")
  const mv = db.prepare(`
    INSERT INTO inventory_movements (id, workspace_id, product_id, kind, on_hand_delta, ref_type, ref_id, performed_by, note)
    VALUES (?, ?, ?, 'pick', ?, 'van', ?, ?, ?)`)
  for (const { p, qty } of products) {
    line.run(uid(), loadId, p.id, qty)
    out.run(qty, p.id)
    mv.run(uid(), auth.workspaceId, p.id, -qty, loadId, auth.userId, `loaded on the van (${driver.name})`)
  }
  const units = products.reduce((s, x) => s + x.qty, 0)
  logActivity(auth, {
    kind: 'stock.van_loaded', severity: 'ok',
    message: current ? `Van of ${driver.name} topped up: ${units} more items` : `Van of ${driver.name} loaded: ${units} items`,
    ref: { type: 'van_load', id: loadId },
  })
  return loadId
}

/** The driver is back at the warehouse: the van waits for the count. */
export function markBack(auth: Auth): string {
  const v = currentLoadRow(auth.workspaceId, auth.userId)
  if (!v) throw notFound('your van has no load')
  if (v.status === 'open') {
    db.prepare("UPDATE van_loads SET status = 'back', back_at = datetime('now') WHERE id = ?").run(v.id)
    logActivity(auth, { kind: 'stock.van_back', message: `${auth.name} is back at the warehouse: the van waits for the count`, ref: { type: 'van_load', id: v.id } })
  }
  return v.id
}

/**
 * The warehouse counted what came back (`counts`: { productId: n }, missing = all
 * that should be there). It goes back into stock; what is short is missing.
 * Call inside tx().
 */
export function checkVan(auth: Auth, loadId: string, rawCounts: unknown): VanLoad {
  const v = loadRow(auth.workspaceId, loadId)
  if (!v) throw notFound('van load not found')
  if (v.status === 'checked') throw conflict('ALREADY_CHECKED', 'this van was already counted')
  const load = shape(v, false)
  const counts = (rawCounts && typeof rawCounts === 'object' ? rawCounts : {}) as Record<string, unknown>
  const plan = load.lines.map((l) => {
    const raw = counts[l.product_id]
    const n = raw == null || raw === '' ? l.in_van : Number(raw)
    if (!Number.isInteger(n) || n < 0 || n > l.in_van) throw badRequest(`enter a count from 0 to ${l.in_van} for ${l.name}`, { product_id: l.product_id, max: l.in_van })
    return { l, n }
  })
  const setCount = db.prepare('UPDATE van_load_lines SET counted = ? WHERE load_id = ? AND product_id = ?')
  const back = db.prepare("UPDATE products SET on_hand = on_hand + ?, updated_at = datetime('now') WHERE id = ?")
  const mv = db.prepare(`
    INSERT INTO inventory_movements (id, workspace_id, product_id, kind, on_hand_delta, ref_type, ref_id, performed_by, note)
    VALUES (?, ?, ?, 'return', ?, 'van', ?, ?, ?)`)
  for (const { l, n } of plan) {
    setCount.run(n, v.id, l.product_id)
    if (n > 0) { back.run(n, l.product_id); mv.run(uid(), auth.workspaceId, l.product_id, n, v.id, auth.userId, `back from the van (${v.driver_name})`) }
  }
  db.prepare("UPDATE van_loads SET status = 'checked', checked_by = ?, checked_at = datetime('now') WHERE id = ?").run(auth.userId, v.id)
  const short = plan.filter(({ l, n }) => n < l.in_van)
  const missing = short.reduce((s, { l, n }) => s + l.in_van - n, 0)
  const backUnits = plan.reduce((s, { n }) => s + n, 0)
  const shortList = short.map(({ l, n }) => `${l.in_van - n} × ${l.name}`).join(', ')
  logActivity(auth, {
    kind: 'stock.van_checked', severity: missing ? 'warning' : 'ok',
    message: missing
      ? `Van of ${v.driver_name} counted: ${backUnits} items back in stock — ${missing} missing (${shortList})`
      : `Van of ${v.driver_name} counted: ${backUnits} items back in stock`,
    ref: { type: 'van_load', id: v.id },
  })
  return shape(loadRow(auth.workspaceId, v.id)!, false)
}

export interface VanSaleBody {
  loadId?: unknown; businessId?: unknown; lines?: unknown; cash?: unknown
  emptiesReturned?: unknown; signedByName?: unknown; notes?: unknown
  /** When it was sold (ISO): a sale recorded without signal syncs later. */
  at?: unknown
}

/** How long a sale recorded without signal may take to sync. */
const OFFLINE_DAYS = 7
const sqlTime = (ms: number) => new Date(ms).toISOString().replace('T', ' ').slice(0, 19)

/**
 * A sale from the driver's own van: the order (delivered), its invoice, the cash,
 * empties and receipt, in one go. Returns the order and invoice ids. Call inside tx().
 */
export function sellFromVan(auth: Auth, b: VanSaleBody): { orderId: string; invoiceId: string } {
  const atMs = b.at ? Date.parse(String(b.at)) : NaN
  const offline = Number.isFinite(atMs) && atMs <= Date.now() + 60_000 && Date.now() - atMs < OFFLINE_DAYS * 86400_000
  const at = sqlTime(offline ? atMs : Date.now())
  const tz = countryOf(auth.workspaceId).timeZone
  const day = localToday(new Date(`${at.replace(' ', 'T')}Z`), tz)

  const v = db.prepare<[string, string, string], Row>('SELECT * FROM van_loads WHERE id = ? AND workspace_id = ? AND driver_user_id = ?')
    .get(String(b.loadId ?? ''), auth.workspaceId, auth.userId)
  if (!v) throw notFound('van load not found')
  // Counted already: only a sale made before the count (it synced late) still goes in.
  if (v.status === 'checked' && !(v.checked_at && at < v.checked_at)) throw unprocessable('VAN_CLOSED', 'this van was already counted at the warehouse')
  const biz = db.prepare<[string, string], Row>('SELECT * FROM businesses WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(String(b.businessId ?? ''), auth.workspaceId)
  if (!biz) throw badRequest('unknown business')
  const want = merge(b.lines)
  if (!want.size) throw badRequest('a sale needs at least one product')
  const cash = money(Number(b.cash) || 0)
  if (!Number.isFinite(cash) || cash < 0) throw badRequest('cash must be an amount')

  const inVan = new Map(db.prepare<[string], Row>(`
    SELECT p.*, l.product_id, l.qty - ${SOLD} - COALESCE(l.counted, 0) AS remaining
    FROM van_load_lines l JOIN products p ON p.id = l.product_id WHERE l.load_id = ?`).all(v.id).map((r) => [r.product_id as string, r]))
  const shortages = []
  for (const [pid, qty] of want) {
    const p = inVan.get(pid)
    if (!p || p.remaining < qty) shortages.push({ product_id: pid, sku: p?.sku ?? null, requested: qty, available: Math.max(0, p?.remaining ?? 0) })
  }
  if (shortages.length) throw conflict('VAN_SHORTAGE', 'there is not that much in the van', { shortages })

  // Priced like any order of this shop, on the day of the sale (routes/orders.ts → insertOrder).
  const promos = activePromos(auth.workspaceId)
  const rules = shopPricesOf(auth.workspaceId, biz.id)
  let subtotal = 0, vatTotal = 0, total = 0
  const lines = [...want].map(([pid, qty]) => {
    const p = inVan.get(pid)!
    const priced = linePriceFor(promos, rules, { productId: p.id, category: p.category, list: p.sale_price, qty }, { tier: biz.tier, date: day })
    const lineTotal = money(priced.unit * qty)
    const sub = lineTotal / (1 + p.vat_rate / 100)
    subtotal += sub; vatTotal += lineTotal - sub; total += lineTotal
    return { p, qty, priced, lineTotal }
  })

  const orderId = uid()
  const code = orderCode(auth.workspaceId)
  const notes = typeof b.notes === 'string' ? b.notes.trim().slice(0, 500) || null : null
  db.prepare(`
    INSERT INTO orders (id, workspace_id, code, business_id, channel, priority, stage, notes, subtotal, vat_total, total, delivery_date, van_load_id,
      placed_at, approved_by, approved_at, invoiced_by, invoiced_at, picked_by, picked_at, driver_user_id, delivered_at)
    VALUES (?, ?, ?, ?, 'Manual', 'Normal', 'delivered', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(orderId, auth.workspaceId, code, biz.id, notes, money(subtotal), money(vatTotal), money(total), day, v.id,
    at, auth.userId, at, auth.userId, at, auth.userId, at, auth.userId, at)
  const insLine = db.prepare(`
    INSERT INTO order_lines (id, order_id, product_id, sku, name_at_purchase, qty, unit_price, vat_rate, line_total, list_price, discount_pct, promotion_id, shop_price_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
  for (const { p, qty, priced, lineTotal } of lines) {
    insLine.run(uid(), orderId, p.id, p.sku, p.name, qty, priced.unit, p.vat_rate, lineTotal, p.sale_price, priced.discountPct, priced.promo?.id ?? null, priced.rule?.id ?? null)
  }
  const order = db.prepare<[string], Row>('SELECT * FROM orders WHERE id = ?').get(orderId)!

  // The tax invoice: the next number of the one series; the sale's day is the date of supply when it synced later.
  const issued = issueInvoice(auth, order)
  db.prepare('UPDATE businesses SET balance = balance + ? WHERE id = ?').run(order.total, biz.id)
  const signedBy = String(b.signedByName ?? '').trim().slice(0, 120) || 'Signed on delivery'
  db.prepare("INSERT INTO deliveries (order_id, signed_by_name, notes, exception, delivered_by) VALUES (?, ?, ?, 'none', ?)").run(orderId, signedBy, notes, auth.userId)
  // Cash at the door pays the invoice; above what is due it is the shop's credit (as at a delivery).
  if (cash > 0) {
    const inv = db.prepare<[string], Row>('SELECT * FROM invoices WHERE id = ?').get(issued.id)!
    const paid = Math.min(cash, money(inv.total))
    if (paid > 0) applyPayment(auth, inv, paid, 'cash', `${code} · van sale`, { orderId, on: day })
    if (cash - paid > 0.004) creditOverpaid(auth, order, money(cash - paid), day)
  }
  orderEvent(orderId, auth, { kind: 'van_sale', toStage: 'delivered', payload: { invoice_code: issued.code, total: money(total), ...(offline ? { sold_at: at } : {}) } })
  logActivity(auth, {
    kind: 'order.van_sale', severity: 'ok',
    message: `Van sale ${code} to ${biz.name} — €${money(total).toFixed(2)} (invoice ${issued.code})`,
    ref: { type: 'order', id: orderId, code },
  })
  emptiesAtDelivery(auth, order, b.emptiesReturned)
  if (biz.kind === 'consumer') issueReceipt(auth, order, cash)
  return { orderId, invoiceId: issued.id }
}
