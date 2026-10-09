// routes/fiscal.ts — fiscal receipts for sales to final consumers
// (fiscal-receipts.ts): list them, read one with its QR, cancel one with a
// cancellation receipt. Shops that are consumers see their own.
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { IdParams, JsonBody, Row } from '../types.ts'
import { db, tx } from '../db.ts'
import { badRequest, notFound, unprocessable } from '../util.ts'
import { authenticate, requirePerm } from '../auth.ts'
import { cancelReceipt, flushReceipts, receiptCode } from '../fiscal-receipts.ts'
import { salesBook } from '../sales-book.ts'

const finView = requirePerm('fin.view')
async function finViewOrOwn(req: FastifyRequest) {
  authenticate(req)
  if (req.auth.memberType === 'client_user') return
  return finView(req)
}

const shape = (r: Row) => ({
  id: r.id, code: receiptCode(r.number), number: r.number, daily_no: r.daily_no, kind: r.kind, order_id: r.order_id, business_id: r.business_id,
  issued_at: r.issued_at, total: r.total, mode: r.mode, status: r.status, nuikf: r.nuikf, qr: r.qr,
  attempts: r.attempts, last_error: r.last_error, cancelled_by: r.cancelled_by, ref_receipt_id: r.ref_receipt_id,
  receipt: JSON.parse(r.payload_json),
})

export default async function fiscalRoutes(app: FastifyInstance) {
  // The sales book for a period (sales-book.ts): ?from=YYYY-MM-DD&to=YYYY-MM-DD, or ?month=YYYY-MM.
  app.get<{ Querystring: { from?: string; to?: string; month?: string } }>('/fiscal/sales-book', { preHandler: requirePerm('fin.vat') }, async (req) => {
    const q = req.query
    const iso = /^\d{4}-\d{2}-\d{2}$/
    let from = q.from, to = q.to
    if (q.month) {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(q.month)) throw badRequest('month must be YYYY-MM')
      const [y, m] = q.month.split('-').map(Number)
      from = `${q.month}-01`
      to = `${q.month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
    }
    if (!from || !to || !iso.test(from) || !iso.test(to) || from > to) throw badRequest('give month=YYYY-MM, or from and to as YYYY-MM-DD')
    return { salesBook: salesBook(req.auth.workspaceId, from, to) }
  })

  app.get<{ Querystring: { orderId?: string } }>('/fiscal/receipts', { preHandler: finViewOrOwn }, async (req) => {
    const own = req.auth.memberType === 'client_user'
    const where = ['workspace_id = ?', ...(own ? ['business_id = ?'] : []), ...(req.query.orderId ? ['(order_id = ? OR ref_receipt_id IN (SELECT id FROM fiscal_receipts WHERE order_id = ?))'] : [])]
    const args = [req.auth.workspaceId, ...(own ? [req.auth.businessId] : []), ...(req.query.orderId ? [req.query.orderId, req.query.orderId] : [])]
    return { receipts: db.prepare(`SELECT * FROM fiscal_receipts WHERE ${where.join(' AND ')} ORDER BY number DESC LIMIT 500`).all(...args).map(shape) }
  })

  app.get<{ Params: IdParams }>('/fiscal/receipts/:id', { preHandler: finViewOrOwn }, async (req) => {
    const r = db.prepare('SELECT * FROM fiscal_receipts WHERE id = ? AND workspace_id = ?').get(req.params.id, req.auth.workspaceId)
    if (!r || (req.auth.memberType === 'client_user' && r.business_id !== req.auth.businessId)) throw notFound('receipt not found')
    return { receipt: shape(r) }
  })

  app.post<{ Params: IdParams; Body: JsonBody }>('/fiscal/receipts/:id/cancel', { preHandler: requirePerm('fin.invoice') }, async (req) => {
    const r = db.prepare('SELECT * FROM fiscal_receipts WHERE id = ? AND workspace_id = ?').get(req.params.id, req.auth.workspaceId)
    if (!r) throw notFound('receipt not found')
    if (r.kind !== 'regular') throw unprocessable('WRONG_KIND', 'only a regular receipt can be cancelled')
    if (r.cancelled_by) throw unprocessable('ALREADY_CANCELLED', 'this receipt is already cancelled')
    const reason = String(req.body?.reason ?? '').trim().slice(0, 200)
    if (reason.length < 3) throw unprocessable('REASON_REQUIRED', 'say why the receipt is being cancelled')
    const id = tx(() => cancelReceipt(req.auth, r, reason))
    flushReceipts(req.auth.workspaceId)
    return { receipt: shape(db.prepare('SELECT * FROM fiscal_receipts WHERE id = ?').get(id)!) }
  })
}
