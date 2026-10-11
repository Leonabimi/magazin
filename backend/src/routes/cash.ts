// routes/cash.ts — drivers' door cash (cash.ts) and a shop's account statement (statement.ts).
//   GET  /cash/mine?day=                  the signed-in driver's cash that day (log.view)
//   POST /cash/mine/handover { day }      the driver hands it over (log.view)
//   GET  /cash/drivers?day= | ?month=     every driver-day (fin.view)
//   POST /cash/drivers/confirm { driverId, day, counted, note }   Finance counted it (fin.payment)
//   GET  /businesses/:id/statement?from=&to=   the kartela (fin.view, or the shop's own login)
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { IdParams, JsonBody } from '../types.ts'
import { tx } from '../db.ts'
import { badRequest, notFound } from '../util.ts'
import { countryOf } from '../countries.ts'
import { localToday } from '../delivery.ts'
import { authenticate, requirePerm } from '../auth.ts'
import { cashDays, cashPayments, confirmCash, declareCash } from '../cash.ts'
import { statementOf } from '../statement.ts'
import { periodOf } from '../sales-book.ts'

const DAY = /^\d{4}-\d{2}-\d{2}$/
/** Today where the workspace is (Kosovo time, not UTC). */
const todayIn = (workspaceId: string) => localToday(new Date(), countryOf(workspaceId).timeZone)
const dayOf = (v: unknown, workspaceId: string) => {
  const d = v == null || v === '' ? todayIn(workspaceId) : String(v)
  if (!DAY.test(d)) throw badRequest('day must be YYYY-MM-DD')
  return d
}

/** A shop's login reads its own statement; staff need fin.view. */
async function statementGuard(req: FastifyRequest) {
  authenticate(req)
  if (req.auth.memberType === 'client_user') return
  return requirePerm('fin.view')(req)
}

export default async function cashRoutes(app: FastifyInstance) {
  app.get<{ Querystring: { day?: string } }>('/cash/mine', { preHandler: requirePerm('log.view') }, async (req) => {
    const day = dayOf(req.query.day, req.auth.workspaceId)
    const payments = cashPayments(req.auth.workspaceId, req.auth.userId!, day)
    const mine = cashDays(req.auth.workspaceId, day, day, req.auth.userId!)[0] ?? null
    return { day, payments, total: mine?.total ?? 0, handover: mine }
  })

  app.post<{ Body: JsonBody }>('/cash/mine/handover', { preHandler: requirePerm('log.view') }, async (req) => {
    const day = dayOf(req.body?.day, req.auth.workspaceId)
    tx(() => declareCash(req.auth, day))
    return { handover: cashDays(req.auth.workspaceId, day, day, req.auth.userId!)[0] }
  })

  app.get<{ Querystring: { day?: string; month?: string; from?: string; to?: string } }>('/cash/drivers', { preHandler: requirePerm('fin.view') }, async (req) => {
    const q = req.query
    const { from, to } = q.month || q.from ? periodOf(q) : { from: dayOf(q.day, req.auth.workspaceId), to: dayOf(q.day, req.auth.workspaceId) }
    return { from, to, days: cashDays(req.auth.workspaceId, from, to) }
  })

  app.post<{ Body: JsonBody }>('/cash/drivers/confirm', { preHandler: requirePerm('fin.payment') }, async (req) => {
    const b: JsonBody = req.body ?? {}
    const day = dayOf(b.day, req.auth.workspaceId)
    tx(() => confirmCash(req.auth, String(b.driverId ?? ''), day, b.counted, b.note))
    return { day: cashDays(req.auth.workspaceId, day, day, String(b.driverId))[0] }
  })

  app.get<{ Params: IdParams; Querystring: { from?: string; to?: string } }>('/businesses/:id/statement', { preHandler: statementGuard }, async (req) => {
    if (req.auth.memberType === 'client_user' && req.params.id !== req.auth.businessId) throw notFound('business not found')
    const now = todayIn(req.auth.workspaceId)
    const from = req.query.from || `${now.slice(0, 4)}-01-01`
    const to = req.query.to || now
    if (!DAY.test(from) || !DAY.test(to) || from > to) throw badRequest('give from and to as YYYY-MM-DD')
    const s = statementOf(req.auth.workspaceId, req.params.id, from, to, now)
    if (!s) throw notFound('business not found')
    return { statement: s }
  })
}
