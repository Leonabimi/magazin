// integrity.ts — checks that the stored numbers agree with each other, per
// workspace: the invariants of ARCHITECTURE.md §4 read back from the database.
// Nothing here changes data; every problem is reported with the row it is
// about. Run it with `npm run db:check` (db-check.ts), or call checkIntegrity()
// from a test after a sequence of API calls.
import { db } from './db.ts'
import { verifyJournal } from './fiscal-docs.ts'
import { money } from './util.ts'

export interface Problem { workspace: string; check: string; ref: string; detail: string }

const OPEN = "('pending','approved','picking')"
const near = (a: number, b: number) => Math.abs(a - b) < 0.011

/** Every problem found, for one workspace or all of them. An empty list means the data is consistent. */
export function checkIntegrity(workspaceId?: string): Problem[] {
  const out: Problem[] = []
  const wss = (workspaceId ? [{ id: workspaceId }] : db.prepare('SELECT id FROM workspaces').all()) as { id: string }[]
  for (const { id: ws } of wss) {
    const add = (check: string, ref: string, detail: string) => out.push({ workspace: ws, check, ref, detail })

    // Stock: reserved = what open orders hold; on_hand and reserved = the sum of their movements.
    for (const p of db.prepare(`
      SELECT p.id, p.sku, p.on_hand, p.reserved,
        (SELECT TOTAL(l.qty) FROM order_lines l JOIN orders o ON o.id = l.order_id
          WHERE o.workspace_id = p.workspace_id AND l.product_id = p.id AND o.stage IN ${OPEN}) AS held,
        (SELECT TOTAL(on_hand_delta) FROM inventory_movements m WHERE m.product_id = p.id) AS moved_on_hand,
        (SELECT TOTAL(reserved_delta) FROM inventory_movements m WHERE m.product_id = p.id) AS moved_reserved
      FROM products p WHERE p.workspace_id = ?`).all(ws) as { id: string; sku: string; on_hand: number; reserved: number; held: number; moved_on_hand: number; moved_reserved: number }[]) {
      if (p.on_hand < 0 || p.reserved < 0) add('stock.negative', p.sku, `on_hand ${p.on_hand}, reserved ${p.reserved}`)
      if (p.reserved !== p.held) add('stock.reserved', p.sku, `reserved ${p.reserved}, open orders hold ${p.held}`)
      if (p.on_hand !== p.moved_on_hand) add('stock.ledger', p.sku, `on_hand ${p.on_hand}, movements add up to ${p.moved_on_hand}`)
      if (p.reserved !== p.moved_reserved) add('stock.ledger', p.sku, `reserved ${p.reserved}, movements add up to ${p.moved_reserved}`)
    }

    // Orders: totals = their lines.
    for (const o of db.prepare(`
      SELECT o.code, o.total, (SELECT TOTAL(line_total) FROM order_lines l WHERE l.order_id = o.id) AS lines
      FROM orders o WHERE o.workspace_id = ?`).all(ws) as { code: string; total: number; lines: number }[]) {
      if (!near(o.total, o.lines)) add('order.total', o.code, `total ${o.total}, lines add up to ${money(o.lines)}`)
    }

    // Invoices: amount_paid = their payments (not those undone); whatever was paid and credited beyond the
    // total became the shop's credit from this invoice (a return after paying), never lost.
    for (const i of db.prepare(`
      SELECT i.code, i.status, i.total, i.amount_paid, i.amount_credited,
        (SELECT TOTAL(amount) FROM payments p WHERE p.invoice_id = i.id AND p.undone_at IS NULL) AS paid,
        (SELECT TOTAL(amount) FROM shop_credits sc WHERE sc.invoice_id = i.id AND sc.kind = 'return') AS returned_credit
      FROM invoices i WHERE i.workspace_id = ?`).all(ws) as { code: string; status: string; total: number; amount_paid: number; amount_credited: number; paid: number; returned_credit: number }[]) {
      if (!near(i.amount_paid, i.paid)) add('invoice.paid', i.code, `amount_paid ${i.amount_paid}, payments add up to ${money(i.paid)}`)
      const excess = money(i.amount_paid + i.amount_credited - i.total)
      if (i.status !== 'void' && excess > 0.011 && !near(excess, i.returned_credit)) add('invoice.overpaid', i.code, `paid ${i.amount_paid} + credited ${i.amount_credited} is ${excess} over the total, but the shop got ${money(i.returned_credit)} credit for it`)
    }

    // A shop's balance = what its open invoices still ask for.
    for (const b of db.prepare(`
      SELECT b.code, b.name, b.balance,
        (SELECT TOTAL(MAX(0, i.total - i.amount_paid - i.amount_credited)) FROM invoices i
          WHERE i.business_id = b.id AND i.status NOT IN ('void','draft')) AS due
      FROM businesses b WHERE b.workspace_id = ?`).all(ws) as { code: string; name: string; balance: number; due: number }[]) {
      if (!near(b.balance, b.due)) add('business.balance', `${b.code} ${b.name}`, `balance ${money(b.balance)}, open invoices ask for ${money(b.due)}`)
      if (b.balance < -0.004) add('business.balance', `${b.code} ${b.name}`, `negative balance ${b.balance}`)
    }

    // Van stock (van.ts): what was sold and counted back never adds up to more than was loaded.
    for (const l of db.prepare(`
      SELECT p.sku, v.id AS load_id, l.qty, l.counted,
        (SELECT TOTAL(ol.qty) FROM order_lines ol JOIN orders o ON o.id = ol.order_id WHERE o.van_load_id = l.load_id AND ol.product_id = l.product_id) AS sold
      FROM van_load_lines l JOIN van_loads v ON v.id = l.load_id JOIN products p ON p.id = l.product_id
      WHERE v.workspace_id = ?`).all(ws) as { sku: string; load_id: string; qty: number; counted: number | null; sold: number }[]) {
      if (l.sold + (l.counted ?? 0) > l.qty) add('van.stock', `${l.sku} (van ${l.load_id.slice(0, 8)})`, `loaded ${l.qty}, sold ${l.sold}, counted back ${l.counted ?? 0}`)
    }

    // Shop credit never below 0.
    for (const c of db.prepare(`
      SELECT b.code, b.name, TOTAL(sc.amount) AS credit FROM shop_credits sc JOIN businesses b ON b.id = sc.business_id
      WHERE sc.workspace_id = ? GROUP BY sc.business_id HAVING TOTAL(sc.amount) < -0.004`).all(ws) as { code: string; name: string; credit: number }[]) {
      add('credit.negative', `${c.code} ${c.name}`, `shop credit adds up to ${money(c.credit)}`)
    }

    // Nothing points into another workspace.
    const cross: [string, string][] = [
      ['order → shop', 'SELECT o.code AS ref FROM orders o JOIN businesses b ON b.id = o.business_id WHERE o.workspace_id = ? AND b.workspace_id != o.workspace_id'],
      ['order line → product', 'SELECT o.code AS ref FROM order_lines l JOIN orders o ON o.id = l.order_id JOIN products p ON p.id = l.product_id WHERE o.workspace_id = ? AND p.workspace_id != o.workspace_id'],
      ['invoice → shop', 'SELECT i.code AS ref FROM invoices i JOIN businesses b ON b.id = i.business_id WHERE i.workspace_id = ? AND b.workspace_id != i.workspace_id'],
      ['invoice → order', 'SELECT i.code AS ref FROM invoices i JOIN orders o ON o.id = i.order_id WHERE i.workspace_id = ? AND o.workspace_id != i.workspace_id'],
      ['payment → invoice', 'SELECT p.id AS ref FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE p.workspace_id = ? AND i.workspace_id != p.workspace_id'],
      ['movement → product', 'SELECT m.id AS ref FROM inventory_movements m JOIN products p ON p.id = m.product_id WHERE m.workspace_id = ? AND p.workspace_id != m.workspace_id'],
      ['shop login → shop', "SELECT wm.id AS ref FROM workspace_members wm JOIN businesses b ON b.id = wm.business_id WHERE wm.workspace_id = ? AND b.workspace_id != wm.workspace_id"],
      ['standing order → shop', 'SELECT s.id AS ref FROM standing_orders s JOIN businesses b ON b.id = s.business_id WHERE s.workspace_id = ? AND b.workspace_id != s.workspace_id'],
      ['shop credit → shop', 'SELECT sc.id AS ref FROM shop_credits sc JOIN businesses b ON b.id = sc.business_id WHERE sc.workspace_id = ? AND b.workspace_id != sc.workspace_id'],
      ['van load line → product', 'SELECT l.id AS ref FROM van_load_lines l JOIN van_loads v ON v.id = l.load_id JOIN products p ON p.id = l.product_id WHERE v.workspace_id = ? AND p.workspace_id != v.workspace_id'],
    ]
    for (const [check, sql] of cross) for (const r of db.prepare(sql).all(ws) as { ref: string }[]) add('tenancy', r.ref, check)

    // The fiscal register: every issued document unchanged since it was sealed.
    const j = verifyJournal(ws)
    for (const p of j.problems) add('fiscal.register', '', p)
  }
  return out
}
