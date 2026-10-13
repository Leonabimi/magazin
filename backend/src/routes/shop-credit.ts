// routes/shop-credit.ts — a shop's credit: money the distributor owes it (shop-credit.ts).
//   GET  /businesses/:id/credit          { available, movements } (fin.view, or the shop's own login)
//   POST /businesses/:id/credit/refund   { amount, method: 'cash' | 'transfer', reference?, note? } (fin.payment)
//   POST /businesses/:id/credit/correct  { creditId, amount, note } door cash entered by mistake, taken back (fin.payment)
// Credit is used on an invoice through POST /invoices/:id/payments with method 'credit'.
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { IdParams, JsonBody } from '../types.ts'
import { db, tx } from '../db.ts'
import { badRequest, money, notFound, oneOf } from '../util.ts'
import { authenticate, requirePerm } from '../auth.ts'
import { correctOverpaid, creditOf, refundCredit } from '../shop-credit.ts'

/** A shop's login reads its own credit; staff need fin.view. */
async function creditGuard(req: FastifyRequest) {
  authenticate(req)
  if (req.auth.memberType === 'client_user') return
  return requirePerm('fin.view')(req)
}

/** The shop, in this workspace (a shop's login: only its own). A removed shop can still be paid back. */
function shopOf(req: FastifyRequest<{ Params: IdParams }>) {
  if (req.auth.memberType === 'client_user' && req.params.id !== req.auth.businessId) throw notFound('business not found')
  const b = db.prepare<[string, string], { id: string }>('SELECT id FROM businesses WHERE id = ? AND workspace_id = ?').get(req.params.id, req.auth.workspaceId)
  if (!b) throw notFound('business not found')
  return b
}

export default async function shopCreditRoutes(app: FastifyInstance) {
  app.get<{ Params: IdParams }>('/businesses/:id/credit', { preHandler: creditGuard }, async (req) => {
    const b = shopOf(req)
    return creditOf(req.auth.workspaceId, b.id, req.auth.memberType === 'client_user')
  })

  app.post<{ Params: IdParams; Body: JsonBody }>('/businesses/:id/credit/refund', { preHandler: requirePerm('fin.payment') }, async (req) => {
    const b = shopOf(req)
    const body: JsonBody = req.body ?? {}
    const amount = money(body.amount)
    if (!(amount > 0) || !Number.isFinite(amount)) throw badRequest('amount must be greater than 0')
    if (!oneOf(['cash', 'transfer'], body.method)) throw badRequest('method must be cash or transfer')
    const method = body.method
    const reference = String(body.reference ?? '').trim().slice(0, 100) || null
    const note = String(body.note ?? '').trim().slice(0, 200) || null
    tx(() => refundCredit(req.auth, b.id, amount, method, reference, note))
    return creditOf(req.auth.workspaceId, b.id, false)
  })

  app.post<{ Params: IdParams; Body: JsonBody }>('/businesses/:id/credit/correct', { preHandler: requirePerm('fin.payment') }, async (req) => {
    const b = shopOf(req)
    const body: JsonBody = req.body ?? {}
    const amount = money(body.amount)
    if (!(amount > 0) || !Number.isFinite(amount)) throw badRequest('amount must be greater than 0')
    const note = String(body.note ?? '').trim().slice(0, 200)
    tx(() => correctOverpaid(req.auth, b.id, String(body.creditId ?? ''), amount, note))
    return creditOf(req.auth.workspaceId, b.id, false)
  })
}
