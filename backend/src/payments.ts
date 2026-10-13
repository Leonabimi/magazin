// payments.ts — recording money received against an invoice. Used by
// POST /invoices/:id/payments (finance) and by a delivery where the driver
// collected cash (POST /orders/:id/deliver → cashCollected; `atDelivery` names
// the order and the day, which the driver's cash count uses, cash.ts). Dates are
// the workspace's own (Kosovo time), not UTC. What the order still owes changes,
// so the order gets an event (`paid`): the apps' delta sync (GET /orders?since=)
// then brings it back, and a driver's "To collect" is current. Call inside tx().
//
// A payment booked by mistake is undone (undoPayment), never deleted: the row
// stays, marked undone with the reason, and stops counting. The invoice owes
// the money again; shop credit used for it comes back. Who may undo what is
// undoBlock(): Finance on the day it was recorded, the Owner later; door cash
// until Finance counts that driver's day. Not cash printed on a fiscal receipt
// (cancel the receipt) and not a payment on a cancelled invoice (what was paid
// on it is shop credit already).
import { db } from './db.ts'
import { logActivity, orderEvent } from './events.ts'
import { badRequest, conflict, money, uid, unprocessable } from './util.ts'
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
  // A delivery writes its own event ('delivered') in the same transaction.
  if (inv.order_id && !atDelivery) orderEvent(inv.order_id, auth, { kind: 'paid', payload: { invoice: inv.code, amount: money(amount), method } })
}

/** Who undoes: the Owner has no same-day limit. */
export type Undoer = Actor & { memberType: string }

/** A payment as undoPayment() reads it: the row, its invoice's status and code. */
export type PaymentRow = Row & { invoice_status: string | null; invoice_code: string | null }

export function paymentOf(workspaceId: string, paymentId: string): PaymentRow | undefined {
  return db.prepare<[string, string], PaymentRow>(`
    SELECT p.*, i.status AS invoice_status, i.code AS invoice_code FROM payments p
    LEFT JOIN invoices i ON i.id = p.invoice_id
    WHERE p.id = ? AND p.workspace_id = ?
  `).get(paymentId, workspaceId)
}

/** The workspace's day of a UTC 'YYYY-MM-DD HH:MM:SS' timestamp. */
const dayOf = (utc: string, tz: string) => localToday(new Date(`${utc.replace(' ', 'T')}Z`), tz)

/**
 * Why this person can't undo this payment, as the error code the app shows, or
 * null when they can:
 *   ALREADY_UNDONE   it was undone before;
 *   NOT_ON_INVOICE   cash above what was due at a delivery (shop credit: corrected there instead);
 *   INVOICE_VOID     the invoice was cancelled: what was paid on it is shop credit already;
 *   RECEIPT_PRINTED  door cash printed on a fiscal receipt: cancel the receipt instead;
 *   CASH_COUNTED     door cash of a driver's day that Finance has counted;
 *   UNDO_TOO_LATE    recorded before today: only the Owner can undo it.
 */
export function undoBlock(auth: Undoer, p: PaymentRow): string | null {
  if (p.undone_at) return 'ALREADY_UNDONE'
  if (!p.invoice_id) return 'NOT_ON_INVOICE'
  if (p.invoice_status === 'void') return 'INVOICE_VOID'
  const door = p.method === 'cash' && !!p.order_id
  if (door) {
    const receipt = db.prepare("SELECT 1 FROM fiscal_receipts WHERE workspace_id = ? AND order_id = ? AND kind = 'regular' AND cancelled_by IS NULL")
      .get(auth.workspaceId, p.order_id)
    if (receipt) return 'RECEIPT_PRINTED'
    const counted = db.prepare('SELECT 1 FROM cash_handovers WHERE workspace_id = ? AND driver_user_id = ? AND day = ? AND confirmed_at IS NOT NULL')
      .get(auth.workspaceId, p.recorded_by, p.received_on)
    return counted ? 'CASH_COUNTED' : null
  }
  if (auth.memberType === 'owner') return null
  const tz = countryOf(auth.workspaceId).timeZone
  return dayOf(p.created_at, tz) === localToday(new Date(), tz) ? null : 'UNDO_TOO_LATE'
}

const BLOCKED: Record<string, [number, string]> = {
  ALREADY_UNDONE: [409, 'this payment was already undone'],
  NOT_ON_INVOICE: [422, 'this cash is not on an invoice: correct it in the shop credit'],
  INVOICE_VOID: [422, 'the invoice was cancelled: what was paid on it is shop credit'],
  RECEIPT_PRINTED: [422, 'this cash is on a fiscal receipt: cancel the receipt instead'],
  CASH_COUNTED: [422, "Finance already counted this driver's cash for that day"],
  UNDO_TOO_LATE: [422, 'only the Owner can undo a payment after the day it was recorded'],
}

/**
 * Undo a payment booked by mistake. The row stays, marked undone; the invoice
 * owes the amount again (paid → open) and so does the shop. A payment from shop
 * credit gives that credit back (an 'unapplied' row). Door cash leaves the
 * driver's day (cash.ts skips undone rows). Call inside tx().
 */
export function undoPayment(auth: Undoer, p: PaymentRow, rawReason: unknown) {
  const reason = String(rawReason ?? '').trim().slice(0, 300)
  const blocked = undoBlock(auth, p)
  if (blocked) {
    const [status, message] = BLOCKED[blocked]
    throw status === 409 ? conflict(blocked, message) : unprocessable(blocked, message)
  }
  if (reason.length < 3) throw badRequest('say why the payment is being undone')
  const tz = countryOf(auth.workspaceId).timeZone
  const on = localToday(new Date(), tz)
  const amount = money(p.amount)
  db.prepare("UPDATE payments SET undone_at = datetime('now'), undone_on = ?, undone_by = ?, undo_reason = ? WHERE id = ?")
    .run(on, auth.userId || null, reason, p.id)
  const inv = db.prepare('SELECT * FROM invoices WHERE id = ?').get(p.invoice_id)!
  const paid = Math.max(0, money(inv.amount_paid - amount))
  const status = inv.status === 'paid' && paid + (inv.amount_credited || 0) < inv.total - 0.001 ? 'open' : inv.status
  db.prepare('UPDATE invoices SET amount_paid = ?, status = ? WHERE id = ?').run(paid, status, inv.id)
  db.prepare('UPDATE businesses SET balance = balance + ? WHERE id = ?').run(amount, p.business_id)
  if (p.method === 'credit') {
    db.prepare(`
      INSERT INTO shop_credits (id, workspace_id, business_id, amount, kind, invoice_id, payment_id, note, on_date, created_by)
      VALUES (?, ?, ?, ?, 'unapplied', ?, ?, ?, ?, ?)
    `).run(uid(), auth.workspaceId, p.business_id, amount, inv.id, p.id, reason, on, auth.userId ?? null)
  }
  const biz = db.prepare('SELECT name FROM businesses WHERE id = ?').get(p.business_id)
  logActivity(auth, {
    kind: 'payment.undone', severity: 'warning',
    message: p.method === 'credit'
      ? `Payment €${amount.toFixed(2)} from shop credit on ${inv.code} (${biz?.name}) undone, the credit is back: ${reason}`
      : `Payment €${amount.toFixed(2)} on ${inv.code} (${biz?.name}) undone: ${reason}`,
    ref: { type: 'invoice', id: inv.id, code: inv.code },
  })
  if (inv.order_id) orderEvent(inv.order_id, auth, { kind: 'payment_undone', payload: { invoice: inv.code, amount, method: p.method, reason } })
}
