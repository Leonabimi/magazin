// flow/20-integrity.spec.js — after everything the run did through the UI, the
// stored numbers must still agree with each other: the backend's own
// `npm run db:check` (integrity.ts), and the invariants of ARCHITECTURE.md §4
// read back here independently: stock = its movements = open orders, shop
// balances = open invoices, numbers without gaps, every stage on the timeline,
// no row pointing into another company, the fiscal register intact.
import { test, expect, api, get, list, state, dbCheck, sql, sql1, money } from './lib.js'

test.describe.configure({ mode: 'serial' })

test('npm run db:check: the data agrees with itself', () => {
  const r = dbCheck()
  expect(r.out).toContain('data OK')
  expect(r.ok, r.out).toBe(true)
})

test('stock: on hand and reserved are their movements; nothing is held without an open order', () => {
  const ws = state().owner.workspaceId
  const rows = sql(`SELECT p.sku, p.on_hand, p.reserved,
      (SELECT TOTAL(on_hand_delta) FROM inventory_movements m WHERE m.product_id = p.id) moved,
      (SELECT TOTAL(reserved_delta) FROM inventory_movements m WHERE m.product_id = p.id) held_moves,
      (SELECT TOTAL(l.qty) FROM order_lines l JOIN orders o ON o.id = l.order_id WHERE l.product_id = p.id AND o.stage IN ('pending','approved','picking')) open
    FROM products p WHERE p.workspace_id = ? AND p.deleted_at IS NULL`, ws)
  expect(rows).toHaveLength(10)
  for (const r of rows) {
    expect(r.on_hand, r.sku).toBe(r.moved)
    expect(r.reserved, r.sku).toBe(r.held_moves)
    expect(r.reserved, r.sku).toBe(r.open)
    expect(r.on_hand, r.sku).toBeGreaterThanOrEqual(0)
  }
})

test('money: balances are the open invoices; invoices are their payments and credits', async () => {
  const ws = state().owner.workspaceId
  for (const b of sql('SELECT id, name, balance FROM businesses WHERE workspace_id = ?', ws)) {
    const due = sql1(`SELECT TOTAL(MAX(0, total - amount_paid - amount_credited)) d FROM invoices WHERE business_id = ? AND status NOT IN ('void','draft')`, b.id).d
    expect(money(b.balance), b.name).toBe(money(due))
  }
  for (const i of sql('SELECT id, code, total, amount_paid, amount_credited, status FROM invoices WHERE workspace_id = ?', ws)) {
    const paid = sql1('SELECT TOTAL(amount) s FROM payments WHERE invoice_id = ? AND undone_at IS NULL', i.id).s
    expect(money(i.amount_paid), i.code).toBe(money(paid))
    if (i.status === 'paid') expect(money(i.amount_paid + i.amount_credited), i.code).toBeGreaterThanOrEqual(i.total - 0.01)
  }
  // Every order's total is its lines.
  for (const o of sql('SELECT id, code, total FROM orders WHERE workspace_id = ?', ws)) {
    const lines = sql1('SELECT TOTAL(line_total) t FROM order_lines WHERE order_id = ?', o.id).t
    expect(money(o.total), o.code).toBe(money(lines))
  }
})

test('numbers: invoices and credit notes run without gaps; every order has its timeline', () => {
  const ws = state().owner.workspaceId
  for (const [table, prefix] of [['invoices', 'INV'], ['credit_notes', 'CN']]) {
    const codes = sql(`SELECT code FROM ${table} WHERE workspace_id = ? ORDER BY code`, ws).map((r) => r.code)
    expect(codes.length, table).toBeGreaterThan(0)
    const nums = codes.map((c) => Number(c.split('-').pop()))
    expect(nums, `${prefix} numbers`).toEqual(nums.map((_, k) => k + 1))
    for (const c of codes) expect(c).toMatch(new RegExp(`^${prefix}-\\d{4}-\\d{5}$`))
  }
  for (const o of sql('SELECT id, code, stage, van_load_id FROM orders WHERE workspace_id = ?', ws)) {
    const kinds = sql('SELECT kind FROM order_events WHERE order_id = ?', o.id).map((r) => r.kind)
    // A van sale is sold and delivered in one step.
    expect(kinds, o.code).toContain(o.van_load_id ? 'van_sale' : 'placed')
    if (o.stage === 'delivered') {
      if (!o.van_load_id) expect(kinds, o.code).toContain('delivered')
      expect(sql1('SELECT COUNT(*) n FROM deliveries WHERE order_id = ?', o.id).n, o.code).toBe(1)
    }
    if (o.stage === 'cancelled') expect(kinds.some((k) => k.includes('cancel')), o.code).toBe(true)
  }
})

test('tenancy: no row points into another company', () => {
  const checks = [
    'SELECT COUNT(*) n FROM order_lines l JOIN orders o ON o.id = l.order_id JOIN products p ON p.id = l.product_id WHERE p.workspace_id != o.workspace_id',
    'SELECT COUNT(*) n FROM orders o JOIN businesses b ON b.id = o.business_id WHERE b.workspace_id != o.workspace_id',
    'SELECT COUNT(*) n FROM invoices i JOIN orders o ON o.id = i.order_id WHERE i.workspace_id != o.workspace_id',
    'SELECT COUNT(*) n FROM payments p JOIN invoices i ON i.id = p.invoice_id WHERE p.workspace_id != i.workspace_id',
    'SELECT COUNT(*) n FROM inventory_movements m JOIN products p ON p.id = m.product_id WHERE m.workspace_id != p.workspace_id',
    "SELECT COUNT(*) n FROM workspace_members wm JOIN businesses b ON b.id = wm.business_id WHERE wm.member_type = 'client_user' AND b.workspace_id != wm.workspace_id",
  ]
  for (const q of checks) expect(sql1(q).n, q).toBe(0)
})

test('the fiscal register verifies, and the workspace summary is what the day did', async () => {
  const tok = (await api(null, 'POST', '/auth/login', { email: state().owner.email, password: state().owner.password, portal: 'owner' })).body.token
  const j = (await get(tok, '/fiscal/journal')).journal
  expect(j.ok).toBe(true)
  expect(j.problems).toEqual([])
  const invoices = await list(tok, '/invoices')
  const cns = await list(tok, '/credit-notes')
  // Sealed documents: every invoice, credit note and fiscal receipt.
  const receipts = await list(tok, '/fiscal/receipts')
  expect(j.documents).toBe(invoices.length + cns.length + receipts.length)
  const summary = {
    products: (await list(tok, '/products')).length,
    shops: (await list(tok, '/businesses')).length,
    orders: (await list(tok, '/orders')).length,
    invoices: invoices.length,
    creditNotes: cns.length,
    receipts: receipts.length,
  }
  console.log('Dardania after the run:', JSON.stringify(summary))
  // 10 invoices from the day's orders and van sales, one from the phone order, one from the push
  // test, and two from the corners (one cancelled, so its credit note).
  expect(summary).toMatchObject({ products: 10, shops: 5, invoices: 14, creditNotes: 5, receipts: 3 })
})

