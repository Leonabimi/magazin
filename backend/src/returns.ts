// returns.ts — goods a shop gives back at delivery.
//
// The driver records each returned line on the Proof tab (POST /orders/:id/deliver
// → returns: [{ sku, qty, reason }]). In the same transaction:
//   - a credit note covers the returned lines (fiscal-docs.ts →
//     issueReturnCreditNote), so the invoice, the shop's balance and the cash
//     the driver collects all match what the shop actually kept;
//   - each line waits in order_returns until the warehouse checks the truck
//     (POST /returns/:id/receive). Only then do refused or wrong goods go back
//     into stock; damaged or expired goods are a loss and never do. What the
//     warehouse counts short of what the driver recorded shows as missing.
import type { Actor, Row } from './types.ts'
import { db } from './db.ts'
import { badRequest, conflict, money, notFound, uid } from './util.ts'
import { logActivity, orderEvent } from './events.ts'
import { issueReturnCreditNote } from './fiscal-docs.ts'

export const REASONS = ['damaged', 'refused', 'wrong', 'expired'] as const
export type ReturnReason = typeof REASONS[number]
/** Refused or wrong goods are sellable again; damaged or expired are not. */
export const restocks = (reason: string) => reason === 'refused' || reason === 'wrong'

export interface ReturnRow {
  id: string
  order_id: string
  order_code: string
  business_id: string
  business_name: string
  product_id: string
  sku: string
  name: string
  qty: number
  unit_price: number
  value: number
  reason: ReturnReason
  restock: boolean
  credit_note_id: string | null
  credit_note_code: string | null
  recorded_at: string
  recorded_by_name: string | null
  received_qty: number | null
  received_at: string | null
  received_by_name: string | null
}

/**
 * Record what the shop gave back and credit it. `raw` is the delivery body's
 * `returns`; an empty or missing list does nothing. Returns the credited total.
 * Call inside the delivery's tx(), before cash is applied to the invoice.
 */
export function recordReturns(auth: Actor, order: Row, raw: unknown): number {
  if (raw == null) return 0
  if (!Array.isArray(raw)) throw badRequest('returns must be a list')
  const lines = db.prepare('SELECT * FROM order_lines WHERE order_id = ?').all(order.id) as Row[]
  const bySku = new Map(lines.map((l) => [l.sku, l]))
  const left = new Map(lines.map((l) => [l.sku, l.qty as number]))
  const items: { line: Row; qty: number; reason: ReturnReason }[] = []
  for (const r of raw as Row[]) {
    const qty = Number(r?.qty)
    if (!qty) continue
    const line = bySku.get(String(r?.sku))
    if (!line) throw badRequest(`${r?.sku} is not on this order`)
    if (!Number.isInteger(qty) || qty < 0) throw badRequest('a returned quantity is a whole number')
    if (!REASONS.includes(r?.reason)) throw badRequest(`reason must be one of ${REASONS.join(', ')}`)
    if (qty > left.get(line.sku)!) throw badRequest(`more ${line.name_at_purchase} returned than delivered`)
    left.set(line.sku, left.get(line.sku)! - qty)
    items.push({ line, qty, reason: r.reason })
  }
  if (!items.length) return 0

  const inv = db.prepare("SELECT * FROM invoices WHERE order_id = ? AND status != 'void' ORDER BY created_at DESC LIMIT 1").get(order.id) as Row | undefined
  let credit: { id: string; code: string; total: number } | null = null
  if (inv) {
    // One credit-note line per product, whatever the reasons.
    const perSku = new Map<string, { line: Row; qty: number }>()
    for (const it of items) perSku.set(it.line.sku, { line: it.line, qty: (perSku.get(it.line.sku)?.qty ?? 0) + it.qty })
    credit = issueReturnCreditNote(auth, inv, [...perSku.values()].map(({ line, qty }) => ({
      sku: line.sku, description: line.name_at_purchase, qty, unit_price: line.unit_price, vat_rate: line.vat_rate, discount_pct: line.discount_pct ?? 0,
    })), `Returned at delivery of ${order.code}`)
  }
  const ins = db.prepare(`
    INSERT INTO order_returns (id, workspace_id, order_id, business_id, product_id, sku, name, qty, unit_price, reason, credit_note_id, recorded_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)
  for (const it of items) {
    ins.run(uid(), auth.workspaceId, order.id, order.business_id, it.line.product_id, it.line.sku, it.line.name_at_purchase, it.qty, it.line.unit_price, it.reason, credit?.id ?? null, auth.userId || null)
  }
  const total = credit?.total ?? money(items.reduce((s, it) => s + it.line.unit_price * it.qty, 0))
  orderEvent(order.id, auth, { kind: 'returned', payload: { items: items.map((it) => ({ sku: it.line.sku, qty: it.qty, reason: it.reason })), credit_note: credit?.code ?? null, total } })
  logActivity(auth, {
    kind: 'order.returned', severity: 'warning',
    message: `Order ${order.code}: ${items.reduce((s, it) => s + it.qty, 0)} items returned at delivery — €${total.toFixed(2)}`,
    ref: { type: 'order', id: order.id, code: order.code },
  })
  return total
}

/** SQL for the units of an order line (table or alias `line`) the shop gave back at delivery. */
export const returnedQtySql = (line: string) =>
  `COALESCE((SELECT SUM(r.qty) FROM order_returns r WHERE r.order_id = ${line}.order_id AND r.product_id = ${line}.product_id), 0)`

/** Returned units per product on one order (for the empties count). */
export function returnedByProduct(orderId: string): Map<string, number> {
  const rows = db.prepare<[string], { product_id: string; qty: number }>('SELECT product_id, SUM(qty) AS qty FROM order_returns WHERE order_id = ? GROUP BY product_id').all(orderId)
  return new Map(rows.map((r) => [r.product_id, r.qty]))
}

/**
 * The warehouse checked what came back on the truck: `qty` of this line
 * arrived. Refused or wrong goods go back into stock. Call inside tx().
 */
export function receiveReturn(auth: Actor, id: string, rawQty: unknown) {
  const r = db.prepare('SELECT r.*, o.code AS order_code FROM order_returns r JOIN orders o ON o.id = r.order_id WHERE r.id = ? AND r.workspace_id = ?').get(id, auth.workspaceId) as Row | undefined
  if (!r) throw notFound('return not found')
  if (r.received_at) throw conflict('ALREADY_CHECKED', 'this return was already checked')
  const qty = rawQty == null || rawQty === '' ? r.qty : Number(rawQty)
  if (!Number.isInteger(qty) || qty < 0 || qty > r.qty) throw badRequest(`enter a count from 0 to ${r.qty}`)
  db.prepare("UPDATE order_returns SET received_qty = ?, received_by = ?, received_at = datetime('now') WHERE id = ?").run(qty, auth.userId || null, r.id)
  if (qty > 0 && restocks(r.reason)) {
    db.prepare("UPDATE products SET on_hand = on_hand + ?, updated_at = datetime('now') WHERE id = ? AND workspace_id = ?").run(qty, r.product_id, auth.workspaceId)
    db.prepare(`
      INSERT INTO inventory_movements (id, workspace_id, product_id, kind, on_hand_delta, reserved_delta, ref_type, ref_id, performed_by, note)
      VALUES (?, ?, ?, 'return', ?, 0, 'order', ?, ?, ?)
    `).run(uid(), auth.workspaceId, r.product_id, qty, r.order_id, auth.userId || null, `returned (${r.reason}) from ${r.order_code}`)
  }
  const missing = r.qty - qty
  logActivity(auth, {
    kind: 'return.checked', severity: missing ? 'warning' : 'ok',
    message: missing
      ? `Return checked for ${r.order_code}: ${qty} × ${r.name} ${restocks(r.reason) ? 'back in stock' : 'written off'} — ${missing} missing`
      : `Return checked for ${r.order_code}: ${qty} × ${r.name} ${restocks(r.reason) ? 'back in stock' : 'written off'}`,
    ref: { type: 'order', id: r.order_id, code: r.order_code },
  })
}

/** Returns newest first: those still waiting for the warehouse (`open`), or all in a period. */
export function listReturns(workspaceId: string, q: { businessId?: string | null; open?: boolean; from?: string; to?: string }): ReturnRow[] {
  const where = ['r.workspace_id = ?']
  const args: unknown[] = [workspaceId]
  if (q.businessId) { where.push('r.business_id = ?'); args.push(q.businessId) }
  if (q.open) where.push('r.received_at IS NULL')
  if (q.from) { where.push('date(r.recorded_at) >= ?'); args.push(q.from) }
  if (q.to) { where.push('date(r.recorded_at) <= ?'); args.push(q.to) }
  const rows = db.prepare(`
    SELECT r.*, o.code AS order_code, b.name AS business_name, cn.code AS credit_note_code,
           ub.name AS recorded_by_name, uw.name AS received_by_name
    FROM order_returns r JOIN orders o ON o.id = r.order_id JOIN businesses b ON b.id = r.business_id
    LEFT JOIN credit_notes cn ON cn.id = r.credit_note_id
    LEFT JOIN users ub ON ub.id = r.recorded_by LEFT JOIN users uw ON uw.id = r.received_by
    WHERE ${where.join(' AND ')}
    ORDER BY r.recorded_at DESC, r.rowid DESC LIMIT 1000
  `).all(...args) as Row[]
  return rows.map((r) => ({
    id: r.id, order_id: r.order_id, order_code: r.order_code, business_id: r.business_id, business_name: r.business_name,
    product_id: r.product_id, sku: r.sku, name: r.name, qty: r.qty, unit_price: r.unit_price, value: money(r.unit_price * r.qty),
    reason: r.reason, restock: restocks(r.reason), credit_note_id: r.credit_note_id, credit_note_code: r.credit_note_code,
    recorded_at: r.recorded_at, recorded_by_name: r.recorded_by_name,
    received_qty: r.received_qty, received_at: r.received_at, received_by_name: r.received_by_name,
  }))
}
