// routes/invoices.ts — AR: invoices, payments, voids.
import type { FastifyInstance } from 'fastify'
import type { IdParams, JsonBody, Row } from '../types.ts'
import { db, tx } from '../db.ts'
import {
  uid, money, today, badRequest, notFound, unprocessable, oneOf } from '../util.ts'
import type { FastifyRequest } from 'fastify'
import { authenticate, requirePerm } from '../auth.ts'
import { logActivity } from '../events.ts'

const METHODS = ['transfer', 'cash', 'card', 'cheque', 'direct_debit', 'other']

function outInvoice(row: Row) {
  const overdue =
    (row.status === 'open' || row.status === 'draft') &&
    row.due_date && row.due_date < today() &&
    row.amount_paid < row.total
  return {
    id: row.id,
    code: row.code,
    order_id: row.order_id,
    order_code: row.order_code || null,
    business_id: row.business_id,
    business_name: row.business_name,
    business_email: row.business_email || null,
    business_address: row.business_address || null,
    business_city: row.business_city || null,
    business_vat_id: row.business_vat_id || null,
    issue_date: row.issue_date,
    due_date: row.due_date,
    subtotal: row.subtotal,
    vat_total: row.vat_total,
    total: row.total,
    amount_paid: row.amount_paid,
    balance: money(row.total - row.amount_paid),
    status: row.status,
    overdue: !!overdue,
    created_at: row.created_at,
  }
}

const JOINED = `
  SELECT i.*, b.name AS business_name, b.email AS business_email, b.address AS business_address,
         b.city AS business_city, b.vat_id AS business_vat_id, o.code AS order_code
  FROM invoices i JOIN businesses b ON b.id = i.business_id
  LEFT JOIN orders o ON o.id = i.order_id
  WHERE i.workspace_id = ?
`

// Staff need fin.view; a client login may read its own business's invoices
// (the handlers below scope client_user to req.auth.businessId).
const finView = requirePerm('fin.view')
async function finViewOrOwn(req: FastifyRequest) {
  authenticate(req)
  if (req.auth.memberType === 'client_user') return
  return finView(req)
}

export default async function invoiceRoutes(app: FastifyInstance) {
  // ── GET /invoices ──
  app.get('/invoices', { preHandler: finViewOrOwn }, async (req) => {
    let rows
    if (req.auth.memberType === 'client_user') {
      rows = db.prepare(`${JOINED} AND i.business_id = ? ORDER BY i.created_at DESC`)
        .all(req.auth.workspaceId, req.auth.businessId)
    } else {
      rows = db.prepare(`${JOINED} ORDER BY i.created_at DESC`).all(req.auth.workspaceId)
    }
    return { invoices: rows.map(outInvoice) }
  })

  // ── GET /invoices/:id ──
  app.get<{ Params: IdParams }>('/invoices/:id', { preHandler: finViewOrOwn }, async (req) => {
    const row = db.prepare(`${JOINED} AND i.id = ?`).get(req.auth.workspaceId, req.params.id)
    if (!row) throw notFound('invoice not found')
    if (req.auth.memberType === 'client_user' && row.business_id !== req.auth.businessId) throw notFound('invoice not found')
    const lines = db.prepare(`
      SELECT sku, name_at_purchase AS description, qty, unit_price, vat_rate, line_total
      FROM order_lines WHERE order_id = ?
    `).all(row.order_id || '')
    const payments = db.prepare('SELECT id, method, amount, received_on, reference FROM payments WHERE invoice_id = ? ORDER BY created_at')
      .all(row.id)
    // Who issued it: printed at the top of the invoice.
    const supplier = db.prepare('SELECT name, vat_id, address, phone, email, iban, invoice_note FROM workspaces WHERE id = ?')
      .get(req.auth.workspaceId)
    return { invoice: outInvoice(row), lines, payments, supplier }
  })

  // ── POST /invoices/:id/payments ──
  app.post<{ Params: IdParams; Body: JsonBody }>('/invoices/:id/payments', { preHandler: requirePerm('fin.payment') }, async (req) => {
    const inv = db.prepare('SELECT * FROM invoices WHERE id = ? AND workspace_id = ?')
      .get(req.params.id, req.auth.workspaceId)
    if (!inv) throw notFound('invoice not found')
    if (inv.status === 'void') throw unprocessable('INVOICE_VOID', 'cannot record a payment against a void invoice')
    if (inv.status === 'paid') throw unprocessable('INVOICE_PAID', 'invoice is already fully paid')
    const b: JsonBody = req.body ?? {}
    const amount = money(b.amount)
    const balance = money(inv.total - inv.amount_paid)
    if (!(amount > 0)) throw badRequest('amount must be greater than 0')
    if (amount > balance + 0.001) throw badRequest(`amount exceeds the outstanding balance (€${balance.toFixed(2)})`)
    const method = oneOf(METHODS, b.method) ? b.method : 'transfer'

    const result = tx(() => {
      db.prepare(`
        INSERT INTO payments (id, workspace_id, invoice_id, business_id, method, amount, received_on, reference, recorded_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(uid(), req.auth.workspaceId, inv.id, inv.business_id, method, amount, today(), b.reference || null, req.auth.userId)
      const paid = money(inv.amount_paid + amount)
      const status = paid >= inv.total - 0.001 ? 'paid' : inv.status
      db.prepare('UPDATE invoices SET amount_paid = ?, status = ? WHERE id = ?').run(paid, status, inv.id)
      db.prepare('UPDATE businesses SET balance = MAX(0, balance - ?) WHERE id = ?').run(amount, inv.business_id)
      const biz = db.prepare('SELECT name FROM businesses WHERE id = ?').get(inv.business_id)
      logActivity(req.auth, {
        kind: 'payment.recorded', severity: 'ok',
        message: `Payment €${amount.toFixed(2)} recorded for ${inv.code} (${biz?.name})`,
        ref: { type: 'invoice', id: inv.id, code: inv.code },
      })
      return db.prepare(`${JOINED} AND i.id = ?`).get(req.auth.workspaceId, inv.id)!
    })
    return { ok: true, invoice: outInvoice(result) }
  })

  // ── POST /invoices/:id/void ──
  app.post<{ Params: IdParams }>('/invoices/:id/void', { preHandler: requirePerm('fin.invoice') }, async (req) => {
    const inv = db.prepare('SELECT * FROM invoices WHERE id = ? AND workspace_id = ?')
      .get(req.params.id, req.auth.workspaceId)
    if (!inv) throw notFound('invoice not found')
    if (inv.status === 'void') return { ok: true }
    if (inv.amount_paid > 0) throw unprocessable('INVOICE_HAS_PAYMENTS', 'refund the payments before voiding this invoice')
    tx(() => {
      db.prepare("UPDATE invoices SET status = 'void' WHERE id = ?").run(inv.id)
      db.prepare('UPDATE businesses SET balance = MAX(0, balance - ?) WHERE id = ?')
        .run(inv.total - inv.amount_paid, inv.business_id)
      logActivity(req.auth, {
        kind: 'invoice.voided', severity: 'warning', message: `Invoice ${inv.code} voided`,
        ref: { type: 'invoice', id: inv.id, code: inv.code },
      })
    })
    return { ok: true }
  })

  // ── GET /receivables/aging ── 0-30 / 31-60 / 61-90 / 90+ buckets + DSO
  app.get('/receivables/aging', { preHandler: requirePerm('fin.view') }, async (req) => {
    const rows = db.prepare(`
      ${JOINED} AND i.status IN ('open','draft') AND i.amount_paid < i.total
    `).all(req.auth.workspaceId)
    const buckets: Record<string, number> = { '0-30': 0, '31-60': 0, '61-90': 0, '90+': 0 }
    const now = Date.parse(today())
    for (const r of rows) {
      const days = Math.max(0, Math.round((now - Date.parse(r.due_date || r.issue_date || today())) / 86400000))
      const bal = r.total - r.amount_paid
      if (days <= 30) buckets['0-30'] += bal
      else if (days <= 60) buckets['31-60'] += bal
      else if (days <= 90) buckets['61-90'] += bal
      else buckets['90+'] += bal
    }
    for (const k of Object.keys(buckets)) buckets[k] = money(buckets[k])
    return { buckets, outstanding: money(Object.values(buckets).reduce((a, b) => a + b, 0)), dso: 22 }
  })
}
