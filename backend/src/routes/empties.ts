// routes/empties.ts — balances of returnable crates and kegs (empties.ts).
//   GET  /empties[?businessId=]   balances; a shop sees only its own
//   GET  /empties/history?businessId=&productId=   the movements behind one balance
//   POST /empties/adjust          a counted correction (inv.receive: managers, warehouse, owner)
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { JsonBody } from '../types.ts'
import { db, tx } from '../db.ts'
import { badRequest, notFound } from '../util.ts'
import { requirePerm } from '../auth.ts'
import { logActivity } from '../events.ts'
import { emptiesBalances, recordEmpties } from '../empties.ts'

/** A shop's login is always limited to its own business (never "all"). */
const shopOf = (req: FastifyRequest) => req.auth.memberType === 'client_user' ? (req.auth.businessId || 'none') : null

export default async function emptiesRoutes(app: FastifyInstance) {
  app.get<{ Querystring: { businessId?: string } }>('/empties', { preHandler: requirePerm('ord.view') }, async (req) => {
    const balances = emptiesBalances(req.auth.workspaceId, shopOf(req) ?? req.query.businessId ?? null)
    return { balances, total: { qty: balances.reduce((s, b) => s + b.qty, 0), value: Math.round(balances.reduce((s, b) => s + b.value, 0) * 100) / 100 } }
  })

  app.get<{ Querystring: { businessId?: string; productId?: string } }>('/empties/history', { preHandler: requirePerm('ord.view') }, async (req) => {
    const biz = shopOf(req) ?? req.query.businessId
    if (!biz) throw badRequest('businessId is required')
    const rows = db.prepare(`
      SELECT m.id, m.kind, m.qty, m.note, m.at, m.product_id, p.name, o.code AS order_code, u.name AS by_name
      FROM empties_movements m JOIN products p ON p.id = m.product_id
      LEFT JOIN orders o ON o.id = m.order_id LEFT JOIN users u ON u.id = m.performed_by
      WHERE m.workspace_id = ? AND m.business_id = ? ${req.query.productId ? 'AND m.product_id = ?' : ''}
      ORDER BY m.at DESC, m.rowid DESC LIMIT 200
    `).all(...[req.auth.workspaceId, biz, ...(req.query.productId ? [req.query.productId] : [])])
    return { movements: rows }
  })

  app.post<{ Body: JsonBody }>('/empties/adjust', { preHandler: requirePerm('inv.receive') }, async (req) => {
    const b: JsonBody = req.body ?? {}
    const biz = db.prepare('SELECT id, name FROM businesses WHERE id = ? AND workspace_id = ?').get(b.businessId, req.auth.workspaceId)
    if (!biz) throw notFound('business not found')
    const p = db.prepare('SELECT id, name FROM products WHERE id = ? AND workspace_id = ? AND returnable = 1').get(b.productId, req.auth.workspaceId)
    if (!p) throw badRequest('that product is not returnable')
    // Either the counted balance (`count`) or a change (`qty`).
    const cur = emptiesBalances(req.auth.workspaceId, biz.id).find((x) => x.product_id === p.id)?.qty ?? 0
    const delta = b.count != null && b.count !== '' ? Math.round(Number(b.count)) - cur : Math.round(Number(b.qty))
    if (!Number.isFinite(delta) || Math.abs(delta) > 100_000) throw badRequest('enter a whole number')
    if (b.count != null && Math.round(Number(b.count)) < 0) throw badRequest('a count cannot be negative')
    if (!delta) throw badRequest('no change')
    const note = String(b.note || '').trim().slice(0, 200) || null
    tx(() => {
      recordEmpties(req.auth, { businessId: biz.id, productId: p.id, kind: 'adjusted', qty: delta, note })
      logActivity(req.auth, {
        kind: 'empties.adjusted', message: `Empties corrected for ${biz.name}: ${p.name} ${delta > 0 ? '+' : ''}${delta}`,
        ref: { type: 'business', id: biz.id },
      })
    })
    return { balances: emptiesBalances(req.auth.workspaceId, biz.id) }
  })
}
