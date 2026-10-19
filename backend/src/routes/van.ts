// routes/van.ts — van sales (van.ts).
//   GET  /van/mine                       the driver's van: load, prices, promotions (log.van)
//   POST /van/mine/back                  the driver is back at the warehouse (log.van)
//   POST /van/sales                      sell from the van: { loadId, businessId, lines, cash, emptiesReturned, signedByName, notes, at }
//                                        (log.van; Idempotency-Key makes a resend safe) → { order, invoice }
//   GET  /van/sales/:id/invoice          the printable invoice of one of the driver's own van sales (log.van)
//   GET  /van/loads                      loads not counted yet, and those counted in the last 14 days (inv.adjust or inv.receive)
//   POST /van/loads                      load a driver's van: { driverUserId, lines } (inv.adjust)
//   POST /van/loads/:id/check            the warehouse counted what came back: { counts: { productId: n } } (inv.receive)
import type { FastifyInstance } from 'fastify'
import type { IdParams, JsonBody } from '../types.ts'
import { db, tx } from '../db.ts'
import { badRequest, notFound } from '../util.ts'
import { requirePerm } from '../auth.ts'
import { checkVan, loadVan, markBack, myVan, sellFromVan, vanLoad, vanLoads } from '../van.ts'
import type { VanSaleBody } from '../van.ts'
import { buildOrder } from './orders.ts'
import { invoiceDetail } from './invoices.ts'
import { flushReceipts } from '../fiscal-receipts.ts'

export default async function vanRoutes(app: FastifyInstance) {
  app.get('/van/mine', { preHandler: requirePerm('log.van') }, async (req) => myVan(req.auth))

  app.post('/van/mine/back', { preHandler: requirePerm('log.van') }, async (req) => {
    const id = tx(() => markBack(req.auth))
    return { load: vanLoad(req.auth.workspaceId, id) }
  })

  app.post<{ Body: JsonBody }>('/van/sales', { preHandler: requirePerm('log.van') }, async (req) => {
    // The phone sends a key per sale: the same sale sent again (an answer lost, or
    // the offline queue retrying) replays the first answer, for this login only.
    const rawKey = req.headers['idempotency-key']
    const key = typeof rawKey === 'string' && rawKey ? rawKey : null
    if (key && key.length > 200) throw badRequest('Idempotency-Key is too long')
    const scope = `van.sell:${req.auth.memberId}`
    if (key) {
      const prior = db.prepare('SELECT response FROM idempotency_keys WHERE workspace_id = ? AND key = ? AND scope = ?').get(req.auth.workspaceId, key, scope)
      if (prior) return JSON.parse(prior.response)
    }
    const result = tx(() => {
      const { orderId, invoiceId } = sellFromVan(req.auth, (req.body ?? {}) as VanSaleBody)
      const out = { order: buildOrder(orderId), invoice: invoiceDetail(req.auth, invoiceId) }
      if (key) db.prepare('INSERT OR IGNORE INTO idempotency_keys (key, workspace_id, scope, response) VALUES (?, ?, ?, ?)').run(key, req.auth.workspaceId, scope, JSON.stringify(out))
      return out
    })
    flushReceipts(req.auth.workspaceId) // a consumer's receipt: report it now; a failure stays queued
    return result
  })

  app.get<{ Params: IdParams }>('/van/sales/:id/invoice', { preHandler: requirePerm('log.van') }, async (req) => {
    const o = db.prepare("SELECT id, driver_user_id FROM orders WHERE id = ? AND workspace_id = ? AND van_load_id IS NOT NULL").get(req.params.id, req.auth.workspaceId)
    if (!o || (req.auth.memberType !== 'owner' && o.driver_user_id !== req.auth.userId)) throw notFound('sale not found')
    const inv = db.prepare('SELECT id FROM invoices WHERE order_id = ? ORDER BY created_at DESC LIMIT 1').get(o.id)
    const out = inv ? invoiceDetail(req.auth, inv.id) : null
    if (!out) throw notFound('invoice not found')
    return out
  })

  app.get('/van/loads', { preHandler: requirePerm('inv.adjust', 'inv.receive') }, async (req) => ({ loads: vanLoads(req.auth.workspaceId) }))

  app.post<{ Body: JsonBody }>('/van/loads', { preHandler: requirePerm('inv.adjust') }, async (req) => {
    const id = tx(() => loadVan(req.auth, req.body?.driverUserId, req.body?.lines))
    return { load: vanLoad(req.auth.workspaceId, id) }
  })

  app.post<{ Params: IdParams; Body: JsonBody }>('/van/loads/:id/check', { preHandler: requirePerm('inv.receive') }, async (req) => {
    return { load: tx(() => checkVan(req.auth, req.params.id, req.body?.counts)) }
  })
}
