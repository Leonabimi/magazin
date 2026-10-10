// routes/returns.ts — goods given back at delivery (returns.ts).
//   GET  /returns[?open=1][&month=YYYY-MM | &from=&to=]   newest first; a shop sees only its own
//   POST /returns/:id/receive  { qty }   the warehouse checked the truck (inv.receive)
// Returns are recorded with the delivery itself (POST /orders/:id/deliver → returns).
import type { FastifyInstance } from 'fastify'
import type { IdParams, JsonBody } from '../types.ts'
import { tx } from '../db.ts'
import { requirePerm } from '../auth.ts'
import { listReturns, receiveReturn } from '../returns.ts'
import { periodOf } from '../sales-book.ts'

type Query = { Querystring: { open?: string; month?: string; from?: string; to?: string; businessId?: string } }

export default async function returnRoutes(app: FastifyInstance) {
  app.get<Query>('/returns', { preHandler: requirePerm('ord.view') }, async (req) => {
    const q = req.query
    const open = q.open === '1' || q.open === 'true'
    const period = open || (!q.month && !q.from && !q.to) ? {} : periodOf(q)
    const shop = req.auth.memberType === 'client_user' ? (req.auth.businessId || 'none') : (q.businessId || null)
    return { returns: listReturns(req.auth.workspaceId, { businessId: shop, open, ...period }) }
  })

  app.post<{ Params: IdParams; Body: JsonBody }>('/returns/:id/receive', { preHandler: requirePerm('inv.receive') }, async (req) => {
    tx(() => receiveReturn(req.auth, req.params.id, req.body?.qty))
    return { ok: true }
  })
}
