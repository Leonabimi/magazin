// payments.ts — recording money received against an invoice. Used by
// POST /invoices/:id/payments (finance) and by a delivery where the driver
// collected cash (POST /orders/:id/deliver → cashCollected; `atDelivery` names
// the order and the day, which the driver's cash count uses, cash.ts). Dates are
// the workspace's own (Kosovo time), not UTC. Call inside tx().
import { db } from './db.ts'
import { logActivity } from './events.ts'
import { money, uid } from './util.ts'
import { countryOf } from './countries.ts'
import { localToday } from './delivery.ts'
import type { Actor, Row } from './types.ts'

export function applyPayment(auth: Actor, inv: Row, amount: number, method: string, reference: string | null,
  atDelivery?: { orderId: string; on: string }) {
  db.prepare(`
    INSERT INTO payments (id, workspace_id, invoice_id, business_id, method, amount, received_on, reference, recorded_by, order_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(uid(), auth.workspaceId, inv.id, inv.business_id, method, amount, atDelivery?.on ?? localToday(new Date(), countryOf(auth.workspaceId).timeZone), reference, auth.userId || null, atDelivery?.orderId ?? null)
  const paid = money(inv.amount_paid + amount)
  const status = paid + (inv.amount_credited || 0) >= inv.total - 0.001 ? 'paid' : inv.status
  db.prepare('UPDATE invoices SET amount_paid = ?, status = ? WHERE id = ?').run(paid, status, inv.id)
  db.prepare('UPDATE businesses SET balance = MAX(0, balance - ?) WHERE id = ?').run(amount, inv.business_id)
  const biz = db.prepare('SELECT name FROM businesses WHERE id = ?').get(inv.business_id)
  logActivity(auth, {
    kind: 'payment.recorded', severity: 'ok',
    message: `Payment €${amount.toFixed(2)} recorded for ${inv.code} (${biz?.name})`,
    ref: { type: 'invoice', id: inv.id, code: inv.code },
  })
}
