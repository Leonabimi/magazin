// routes/purchases.ts — the purchase book (purchase-book.ts) and the month's
// VAT (sales VAT − purchase VAT). All need fin.vat (owner, finance).
//   GET    /purchases?month=YYYY-MM     the purchase book for the period
//   POST   /purchases                   one supplier invoice
//   DELETE /purchases/:id               remove one typed in by mistake
//   GET    /fiscal/vat?month=YYYY-MM    VAT on sales, VAT on purchases, VAT to pay
import type { FastifyInstance } from 'fastify'
import type { IdParams, JsonBody } from '../types.ts'
import { db } from '../db.ts'
import { money, notFound } from '../util.ts'
import { requirePerm } from '../auth.ts'
import { logActivity } from '../events.ts'
import { addPurchase, purchaseBook } from '../purchase-book.ts'
import { periodOf, salesBook } from '../sales-book.ts'

type Period = { Querystring: { month?: string; from?: string; to?: string } }

export default async function purchaseRoutes(app: FastifyInstance) {
  const guard = { preHandler: requirePerm('fin.vat') }

  app.get<Period>('/purchases', guard, async (req) => {
    const { from, to } = periodOf(req.query)
    return { purchaseBook: purchaseBook(req.auth.workspaceId, from, to) }
  })

  app.post<{ Body: JsonBody }>('/purchases', guard, async (req) => {
    const p = addPurchase(req.auth, req.body ?? {})
    logActivity(req.auth, { kind: 'purchase.added', message: `Purchase invoice ${p.number} from ${p.supplier} added — €${p.total.toFixed(2)}`, ref: { type: 'purchase', id: p.id } })
    return { purchase: p }
  })

  app.delete<{ Params: IdParams }>('/purchases/:id', guard, async (req) => {
    const r = db.prepare('SELECT id, number, supplier FROM purchase_invoices WHERE id = ? AND workspace_id = ? AND deleted_at IS NULL').get(req.params.id, req.auth.workspaceId)
    if (!r) throw notFound('purchase invoice not found')
    db.prepare("UPDATE purchase_invoices SET deleted_at = datetime('now') WHERE id = ?").run(r.id)
    logActivity(req.auth, { kind: 'purchase.removed', severity: 'warning', message: `Purchase invoice ${r.number} from ${r.supplier} removed`, ref: { type: 'purchase', id: r.id } })
    return { ok: true }
  })

  app.get<Period>('/fiscal/vat', guard, async (req) => {
    const { from, to } = periodOf(req.query)
    const s = salesBook(req.auth.workspaceId, from, to).totals, p = purchaseBook(req.auth.workspaceId, from, to).totals
    return { vat: { from, to, sales: s.vat, purchases: p.vat, payable: money(s.vat - p.vat), salesNet: s.net, purchasesNet: p.net } }
  })
}
