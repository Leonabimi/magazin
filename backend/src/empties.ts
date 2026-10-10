// empties.ts — returnable packaging: the crates and kegs a shop holds.
//
// Beer and water go out in crates that come back empty, kegs likewise. A
// product marked `returnable` counts each unit delivered as one container
// the shop now holds; the driver counts what the shop gives back at the door
// (POST /orders/:id/deliver → emptiesReturned), and a count in the shop or the
// yard can correct a balance (POST /empties/adjust). Every change is a row in
// empties_movements; the balance is their sum, per shop and product, and
// `deposit` turns it into what those empties are worth.
//
// It is a count, not money: nothing here is invoiced (deposits on invoices
// would change their tax content, see docs/FISCAL.md).
import type { Actor, Row } from './types.ts'
import { db } from './db.ts'
import { uid } from './util.ts'
import { returnedByProduct } from './returns.ts'

export interface EmptiesBalance {
  business_id: string
  business_name: string
  product_id: string
  sku: string
  name: string
  deposit: number
  qty: number
  value: number
}

const insert = db.prepare(`
  INSERT INTO empties_movements (id, workspace_id, business_id, product_id, order_id, kind, qty, note, performed_by)
  VALUES (@id, @ws, @biz, @product, @order, @kind, @qty, @note, @by)
`)

export function recordEmpties(auth: Actor, m: { businessId: string; productId: string; orderId?: string | null; kind: 'delivered' | 'returned' | 'adjusted'; qty: number; note?: string | null }) {
  if (!m.qty) return
  insert.run({ id: uid(), ws: auth.workspaceId, biz: m.businessId, product: m.productId, order: m.orderId ?? null, kind: m.kind, qty: m.qty, note: m.note ?? null, by: auth.userId || null })
}

/**
 * At delivery: every returnable unit on the order goes out in a container,
 * and `returned` ({ productId: qty }) is what the shop handed back. Returned
 * empties are only counted for returnable products of this workspace.
 * Call inside the delivery's tx().
 */
export function emptiesAtDelivery(auth: Actor, order: Row, returned: unknown) {
  const lines = db.prepare<[string], { product_id: string; qty: number }>(`
    SELECT l.product_id, SUM(l.qty) AS qty FROM order_lines l JOIN products p ON p.id = l.product_id
    WHERE l.order_id = ? AND p.returnable = 1 GROUP BY l.product_id
  `).all(order.id)
  // Units the shop gave back at the door (returns.ts) never left in its crates.
  const back = returnedByProduct(order.id)
  for (const l of lines) recordEmpties(auth, { businessId: order.business_id, productId: l.product_id, orderId: order.id, kind: 'delivered', qty: l.qty - (back.get(l.product_id) ?? 0) })
  if (!returned || typeof returned !== 'object') return
  const ok = db.prepare<[string, string], { id: string }>('SELECT id FROM products WHERE id = ? AND workspace_id = ? AND returnable = 1')
  for (const [productId, raw] of Object.entries(returned as Record<string, unknown>)) {
    const qty = Math.round(Number(raw) || 0)
    if (qty > 0 && qty <= 100_000 && ok.get(productId, auth.workspaceId)) {
      recordEmpties(auth, { businessId: order.business_id, productId, orderId: order.id, kind: 'returned', qty: -qty })
    }
  }
}

/** Balances that aren't zero, per shop and product; one shop's when `businessId` is given. */
export function emptiesBalances(workspaceId: string, businessId?: string | null): EmptiesBalance[] {
  const rows = db.prepare<unknown[], Omit<EmptiesBalance, 'value'>>(`
    SELECT m.business_id, b.name AS business_name, m.product_id, p.sku, p.name, p.deposit, SUM(m.qty) AS qty
    FROM empties_movements m JOIN products p ON p.id = m.product_id JOIN businesses b ON b.id = m.business_id
    WHERE m.workspace_id = ? ${businessId ? 'AND m.business_id = ?' : ''}
    GROUP BY m.business_id, m.product_id HAVING SUM(m.qty) <> 0
    ORDER BY b.name, p.name
  `).all(...(businessId ? [workspaceId, businessId] : [workspaceId]))
  return rows.map((r) => ({ ...r, value: Math.round(r.qty * r.deposit * 100) / 100 }))
}
