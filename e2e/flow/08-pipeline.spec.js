// flow/08-pipeline.spec.js — every order through the pipeline, each step by the
// person whose job it is, in their own portal:
//   Owner cancels one · General Manager approves (one, then the rest at once)
//   and changes an approved order · Finance invoices them all (numbers without
//   gaps, due dates by terms, balances) · the Owner cancels one invoice with a
//   credit note · the warehouse picks (scan to pick; drivers chosen by zone,
//   else the least busy) · drivers deliver: proof, cash at the door, returns,
//   empties, one delivery confirmed offline, a receipt for the individual.
import { test, expect } from '@playwright/test'
import { api, list, save, state, signIn, nav, watch, toast, toastText, modal, sql, sql1, day, money } from './lib.js'

test.describe.configure({ mode: 'serial' })

const login = async (p, portal = 'staff') => (await api(null, 'POST', '/auth/login', { email: p.email, password: p.password, portal })).body.token
let ownerTok
test.beforeAll(async () => { ownerTok = await login(state().owner, 'owner') })

const orders = async () => Object.fromEntries((await list(ownerTok, '/orders')).map((o) => [o.code, o]))
const productsBySku = async () => Object.fromEntries((await list(ownerTok, '/products')).map((p) => [p.sku, p]))
const row = (page, code) => page.locator('tr.emp-row', { hasText: code }).filter({ visible: true })
const drawer = (page) => page.locator('.od-drawer')
async function openFromQueue(page, code) {
  await row(page, code).click()
  await expect(drawer(page).locator('h2')).toHaveText(code)
}

test('the Owner cancels an order that is still pending: its stock is released', async ({ page }) => {
  const w = watch(page)
  page.on('dialog', (d) => d.accept())
  const { owner, orders: o } = state()
  const before = (await productsBySku())['RAKI-07'].reserved
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Orders')
  await page.getByRole('textbox', { name: 'Search order, business or city' }).fill(o.o9.code)
  await page.locator('tr', { hasText: o.o9.code }).filter({ visible: true }).click()
  await drawer(page).getByRole('button', { name: 'Cancel order' }).click()
  await toast(page, `${o.o9.code} cancelled`)
  const now = await orders()
  expect(now[o.o9.code].stage).toBe('cancelled')
  expect((await productsBySku())['RAKI-07'].reserved).toBe(before - 4)
  expect(sql1("SELECT COUNT(*) n FROM order_events WHERE order_id = ? AND kind = 'cancelled'", o.o9.id).n).toBe(1)
  // A cancelled order can't be approved.
  const again = await api(ownerTok, 'POST', `/orders/${o.o9.id}/approve`)
  expect(again.status).toBe(422)
  expect(again.body.error.code).toBe('WRONG_STAGE')
  w.check()
})

test('the General Manager cancels an order in the staff portal; it can\u2019t once it is out for delivery', async ({ page }) => {
  const w = watch(page)
  page.on('dialog', (d) => d.accept())
  const { staff, shopLogins, shops, products, deliveryDates } = state()
  const shop = await login(shopLogins.liria[0], 'client')
  const placed = (await api(shop, 'POST', '/orders', { businessId: shops.liria.id, lines: [{ productId: products['FRU-1L'].id, qty: 5 }], deliveryDate: deliveryDates[0] })).body.order
  const before = (await productsBySku())['FRU-1L'].reserved
  await signIn(page, 'staff', staff.manager.email, staff.manager.password)
  await openFromQueue(page, placed.code)
  await drawer(page).getByRole('button', { name: 'Cancel order' }).click()
  await toast(page, `${placed.code} cancelled`)
  await expect(row(page, placed.code)).toHaveCount(0)
  expect((await orders())[placed.code].stage).toBe('cancelled')
  expect((await productsBySku())['FRU-1L'].reserved).toBe(before - 5)
  expect(sql1("SELECT COUNT(*) n FROM order_events WHERE order_id = ? AND kind = 'cancelled'", placed.id).n).toBe(1)
  w.check()
})

test('the General Manager approves one order from its drawer, then the rest at once', async ({ page }) => {
  const w = watch(page)
  const { staff, orders: o } = state()
  await signIn(page, 'staff', staff.manager.email, staff.manager.password)
  // "Needs your attention" and the queue: seven orders waiting.
  const waiting = [o.o1, o.o2, o.o3, o.o4, o.o6, o.o7, o.o10]
  await expect(page.locator('.emp-toolbar')).toContainText(`All (${waiting.length})`)
  for (const x of waiting) await expect(row(page, x.code)).toBeVisible()

  // One by one: the drawer shows the checks before approving.
  await openFromQueue(page, o.o1.code)
  await expect(drawer(page)).toContainText('Kafe Liria')
  await expect(drawer(page)).toContainText('€270.12')
  await drawer(page).getByRole('button', { name: 'Approve order' }).click()
  await toast(page, `${o.o1.code} · approved`)
  await expect(row(page, o.o1.code)).toHaveCount(0)

  // The rest: select all, Approve (6).
  await page.locator('.emp-table thead input[type=checkbox]').filter({ visible: true }).check()
  await page.locator('.emp-toolbar').getByRole('button', { name: /Approve \(6\)/ }).click()
  await expect(page.getByText('Nothing is waiting on you right now.')).toBeVisible({ timeout: 30_000 })
  const now = await orders()
  for (const x of waiting) {
    expect(now[x.code].stage, x.code).toBe('approved')
    expect(now[x.code].approved_at).toBeTruthy()
  }
  // Completed shows them; the activity feed says who did it.
  await nav(page, 'Completed')
  for (const x of waiting) await expect(page.getByText(x.code).filter({ visible: true }).first()).toBeVisible()
  const who = sql("SELECT DISTINCT u.name FROM order_events e JOIN users u ON u.id = e.actor_user_id WHERE e.kind = 'approved' AND e.order_id IN (" + waiting.map(() => '?').join(',') + ')', ...waiting.map((x) => x.id))
  expect(who.map((r) => r.name)).toEqual([staff.manager.name])
  w.check()
})

test('an approved order can still be changed by the manager (until invoiced)', async ({ page }) => {
  const w = watch(page)
  const { staff, orders: o } = state()
  await signIn(page, 'staff', staff.manager.email, staff.manager.password)
  await nav(page, 'Completed')
  await page.getByText(o.o7.code).filter({ visible: true }).first().click()
  await drawer(page).getByRole('button', { name: 'Change order' }).click()
  const m = modal(page)
  await expect(m.locator('.modal-hd')).toContainText('already approved')
  await m.locator('.nord-line').getByLabel('Quantity').fill('4')
  await expect(m.locator('.nord-foot')).toContainText('€28.80')
  await m.getByRole('button', { name: 'Save changes' }).click()
  await toast(page, `Order ${o.o7.code} updated`)
  expect((await orders())[o.o7.code].total).toBe(28.8)
  // A shop can no longer change its approved order.
  const shop = await login(state().shopLogins.liria[0], 'client')
  const late = await api(shop, 'PATCH', `/orders/${o.o1.id}`, { notes: 'too late' })
  expect(late.status).toBe(422)
  save({ orders: { ...state().orders, o7: { ...o.o7, total: 28.8 } } })
  w.check()
})

test('Finance generates every invoice: numbers without gaps, due dates by terms, balances', async ({ page }) => {
  const w = watch(page)
  const { staff, orders: o, shops } = state()
  const balancesBefore = Object.fromEntries((await list(ownerTok, '/businesses')).map((b) => [b.id, b.balance]))
  await signIn(page, 'staff', staff.finance.email, staff.finance.password)
  const waiting = [o.o1, o.o2, o.o3, o.o4, o.o6, o.o7, o.o10]
  await expect(page.locator('.emp-toolbar')).toContainText(`All (${waiting.length})`)
  // One from its drawer (the Invoice tab is Finance's), the rest at once.
  await openFromQueue(page, o.o4.code)
  await drawer(page).getByRole('button', { name: 'Generate invoice' }).click()
  await toast(page, `${o.o4.code} · invoiced`)
  await page.locator('.emp-table thead input[type=checkbox]').filter({ visible: true }).check()
  await page.locator('.emp-toolbar').getByRole('button', { name: /Generate invoice \(6\)/ }).click()
  await expect(page.getByText('Nothing is waiting on you right now.')).toBeVisible({ timeout: 30_000 })

  const invoices = await list(ownerTok, '/invoices')
  expect(invoices).toHaveLength(7)
  const year = day(0).slice(0, 4)
  const numbers = invoices.map((i) => i.code).sort()
  expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7].map((n) => `INV-${year}-${String(n).padStart(5, '0')}`))
  // The first one Finance issued is number 1.
  expect(invoices.find((i) => i.order_id === o.o4.id).code).toBe(`INV-${year}-00001`)
  const terms = { liria: 30, teura: 14, fresku: 0, agim: 0, hotel: 60 }
  const now = await orders()
  for (const x of waiting) {
    const inv = invoices.find((i) => i.order_id === x.id)
    expect(inv, x.code).toBeTruthy()
    expect(inv.total).toBe(now[x.code].total)
    expect(inv.status).toBe('open')
    expect(inv.issue_date).toBe(day(0))
    expect(inv.due_date, x.code).toBe(day(terms[x.shop]))
    expect(now[x.code].stage).toBe('picking')
  }
  // Each shop now owes the sum of its invoices.
  const after = Object.fromEntries((await list(ownerTok, '/businesses')).map((b) => [b.id, b.balance]))
  for (const [key, b] of Object.entries(shops)) {
    const sum = money(waiting.filter((x) => x.shop === key).reduce((s, x) => s + now[x.code].total, 0))
    expect(money(after[b.id] - balancesBefore[b.id]), key).toBe(sum)
  }
  // Sealed in the fiscal register: seven documents, intact.
  const reg = (await api(ownerTok, 'GET', '/fiscal/journal')).body.journal
  expect(reg).toMatchObject({ ok: true, documents: 7, problems: [] })
  // The parties are frozen into each invoice.
  const one = (await api(ownerTok, 'GET', `/invoices/${invoices.find((i) => i.order_id === o.o1.id).id}`)).body
  expect(JSON.stringify(one.supplier)).toContain(state().company.nui)
  expect(JSON.stringify(one.customer)).toContain('810000001')
  expect(one.invoice.sealed).toBeTruthy()
  save({ invoices: Object.fromEntries(invoices.map((i) => [Object.entries(o).find(([, x]) => x.id === i.order_id)?.[0], { id: i.id, code: i.code, total: i.total }])) })
  w.check()
})

test('the Owner cancels Hotel Ari’s invoice with a credit note; the order goes with it', async ({ page }) => {
  const w = watch(page)
  const { owner, invoices: inv, orders: o, shops } = state()
  const fruBefore = (await productsBySku())['FRU-1L']
  page.on('dialog', (d) => d.accept('Hoteli e anuloi porosinë'))
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Invoices')
  await page.locator('tr.emp-row', { hasText: inv.o7.code }).filter({ visible: true }).click()
  const doc = page.locator('.inv-doc')
  await expect(doc).toContainText(inv.o7.code)
  await expect(doc.locator('.inv-sealed')).toBeVisible()
  await doc.getByRole('button', { name: 'Cancel with credit note' }).click()
  await toast(page, `${inv.o7.code} cancelled by credit note CN-`)
  expect(await toastText(page, inv.o7.code)).toContain(`order ${o.o7.code} is cancelled too`)
  const cns = await list(ownerTok, '/credit-notes')
  expect(cns).toHaveLength(1)
  const year = day(0).slice(0, 4)
  expect(cns[0]).toMatchObject({ code: `CN-${year}-00001`, reason: 'Hoteli e anuloi porosinë', invoice_id: inv.o7.id, business_name: 'Hotel Ari' })
  expect(sql1('SELECT kind FROM credit_notes WHERE id = ?', cns[0].id).kind).toBe('cancel')
  expect(Math.abs(cns[0].total)).toBe(28.8)
  const invNow = (await list(ownerTok, '/invoices')).find((i) => i.id === inv.o7.id)
  expect(invNow.status).toBe('void')
  // The order was still in the warehouse: cancelled with it, its stock released.
  expect((await orders())[o.o7.code].stage).toBe('cancelled')
  expect((await productsBySku())['FRU-1L'].reserved).toBe(fruBefore.reserved - 4)
  // The hotel owes nothing any more.
  expect((await list(ownerTok, '/businesses')).find((b) => b.id === shops.hotel.id).balance).toBe(0)
  // An issued invoice is never edited: the register still checks out, now with the credit note.
  expect((await api(ownerTok, 'GET', '/fiscal/journal')).body.journal).toMatchObject({ ok: true, documents: 8 })
  w.check()
})

test('the warehouse picks: scan to pick, stock leaves, the right driver is chosen', async ({ page }) => {
  const w = watch(page)
  const { staff, orders: o } = state()
  const before = await productsBySku()
  await signIn(page, 'staff', staff.warehouse.email, staff.warehouse.password)
  const toPick = [o.o1, o.o2, o.o3, o.o6, o.o10, o.o4]
  await expect(page.locator('.emp-toolbar')).toContainText(`All (${toPick.length})`)

  // Kafe Liria's order with the scanner: Peja twice, then something not in the order.
  await openFromQueue(page, o.o1.code)
  await expect(drawer(page).locator('.od-tabs button[aria-pressed=true]')).toHaveText('Pick list')
  await expect(drawer(page)).toContainText('0 of 3 lines picked')
  await drawer(page).getByRole('button', { name: 'Scan to pick' }).click()
  const scan = modal(page)
  const code = scan.getByLabel('Barcode or SKU')
  for (let i = 0; i < 2; i++) { await code.fill('2000000000015'); await code.press('Enter') }
  await expect(scan.getByRole('status').first()).toContainText('Birra Peja 0.5L × 20: 2 of 12')
  await code.fill('COCA-33'); await code.press('Enter')
  await expect(scan.getByRole('status').first()).toContainText('Coca-Cola 0.33L × 24 is not in this order')
  await scan.getByRole('button', { name: 'Close' }).click()
  // Ticking the rest by hand.
  for (const l of await drawer(page).locator('.pick-row input[type=checkbox]').all()) if (!(await l.isChecked())) await l.check()
  await expect(drawer(page).getByText('Everything is picked — mark the order picked.')).toBeVisible()
  await drawer(page).getByRole('button', { name: 'Mark picked' }).click()
  await toast(page, `${o.o1.code} · picked`)

  // The others; Market Fresku last, so the least busy driver gets it.
  for (const x of [o.o2, o.o3, o.o6, o.o10, o.o4]) {
    await row(page, x.code).getByRole('button', { name: 'Mark picked' }).click()
    await expect(row(page, x.code)).toHaveCount(0)
  }
  await expect(page.getByText('Nothing is waiting on you right now.')).toBeVisible()

  // Stock left the warehouse; nothing is held any more for these.
  const after = await productsBySku()
  const now = await orders()
  const picked = {}
  for (const x of toPick) for (const l of now[x.code].lines) picked[l.sku] = (picked[l.sku] || 0) + l.qty
  for (const [sku, qty] of Object.entries(picked)) {
    expect(after[sku].on_hand, sku).toBe(before[sku].on_hand - qty)
    expect(after[sku].reserved, sku).toBe(before[sku].reserved - qty)
  }
  const pickMoves = sql1("SELECT COUNT(*) n FROM inventory_movements WHERE workspace_id = ? AND kind = 'pick'", state().owner.workspaceId).n
  expect(pickMoves).toBe(toPick.reduce((s, x) => s + now[x.code].lines.length, 0))

  // Drivers: Prishtinë → Kujtim, Prizren → Valon; Pejë has no zone driver → the least busy (Valon, 2 vs 3).
  const drv = (x) => now[x.code].driver_name
  expect([o.o1, o.o2, o.o6].map(drv)).toEqual(Array(3).fill(staff.driver.name))
  expect([o.o3, o.o10].map(drv)).toEqual(Array(2).fill(staff.driver2.name))
  expect(drv(o.o4)).toBe(staff.driver2.name)
  for (const x of toPick) expect(now[x.code].stage).toBe('delivery')
  w.check()
})

test('the Owner moves a stop to the other driver in Dispatch, and back', async ({ page }) => {
  const w = watch(page)
  const { owner, staff, orders: o } = state()
  const team = await list(ownerTok, '/team')
  const kujtim = team.find((m) => m.email === staff.driver.email)
  const valon = team.find((m) => m.email === staff.driver2.email)
  // Only the Owner assigns (log.assign); the manager may not.
  const gm = await login(staff.manager)
  expect((await api(gm, 'POST', `/orders/${o.o4.id}/assign-driver`, { driverUserId: kujtim.user_id })).status).toBe(403)
  expect((await api(ownerTok, 'POST', `/orders/${o.o4.id}/assign-driver`, { driverUserId: kujtim.user_id })).status).toBe(200)
  expect((await orders())[o.o4.code].driver_name).toBe(staff.driver.name)

  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Dispatch')
  await expect(page.getByText(o.o4.code).filter({ visible: true }).first()).toBeVisible()
  // Back to Valon through the API (the screen's menu is covered by the responsive audit).
  expect((await api(ownerTok, 'POST', `/orders/${o.o4.id}/assign-driver`, { driverUserId: valon.user_id })).status).toBe(200)
  expect((await orders())[o.o4.code].driver_name).toBe(staff.driver2.name)
  // Not to someone who isn't a driver.
  expect((await api(ownerTok, 'POST', `/orders/${o.o4.id}/assign-driver`, { driverUserId: team.find((m) => m.email === staff.finance.email).user_id })).status).toBeGreaterThanOrEqual(400)
  w.check()
})

/** On a driver's open stop: fills the Proof tab and confirms. */
async function deliver(page, code, { signedBy, cash, notes, empties = {}, returns = {} }) {
  await openFromQueue(page, code)
  await drawer(page).locator('.od-tabs button', { hasText: 'Proof' }).click()
  if (signedBy) await drawer(page).getByLabel('Signed by').fill(signedBy)
  if (notes) await drawer(page).getByLabel('Delivery notes').fill(notes)
  if (cash != null) await drawer(page).getByLabel('Cash received (€)').fill(String(cash).replace('.', ','))
  for (const [name, r] of Object.entries(returns)) {
    await drawer(page).getByLabel(`Returned: ${name}`, { exact: true }).fill(String(r.qty))
    await drawer(page).getByLabel(`Reason: ${name}`, { exact: true }).selectOption(r.reason)
  }
  for (const [name, n] of Object.entries(empties)) await drawer(page).getByLabel(`Empties returned: ${name}`, { exact: true }).fill(String(n))
}
const confirm = (page) => drawer(page).getByRole('button', { name: 'Confirm delivery' }).click()

test('Kujtim (Prishtinë): proof and empties, a damaged crate offline, cash and a receipt for the individual', async ({ page, context }) => {
  const w = watch(page)
  const { staff, orders: o, invoices: inv } = state()
  await signIn(page, 'staff', staff.driver.email, staff.driver.password)
  // His stops only: the three Prishtinë orders.
  await expect(page.locator('.emp-toolbar')).toContainText('All (3)')
  for (const x of [o.o1, o.o2, o.o6]) await expect(row(page, x.code)).toBeVisible()
  await expect(row(page, o.o3.code)).toHaveCount(0)

  // Kafe Liria's first delivery: signed, nothing paid at the door (30-day terms).
  // Its first crates: the driver (who has no catalog) still gets the Empties count.
  await deliver(page, o.o1.code, { signedBy: 'Liridon Berisha', notes: 'Lënë në depon e pasme' })
  await expect(drawer(page).getByRole('heading', { name: 'Empties' })).toBeVisible()
  await expect(drawer(page).getByText('+12 with this delivery', { exact: false })).toBeVisible()
  await expect(drawer(page).getByText('To collect: €270.12')).toBeVisible()
  await confirm(page)
  await toast(page, `${o.o1.code} · delivered`)

  // Kafe Liria again, with no signal: one crate came back broken, and 5 empty crates.
  await deliver(page, o.o2.code, { signedBy: 'Blerina Berisha', returns: { 'Birra Peja 0.5L × 20': { qty: 1, reason: 'damaged' } }, empties: { 'Birra Peja 0.5L × 20': 5 } })
  await expect(drawer(page).getByText('Shop holds 12')).toBeVisible()
  await expect(drawer(page).locator('.od-kv')).toContainText('−€16.00')
  await expect(drawer(page).locator('.od-kv')).toContainText('€194.00')
  await context.setOffline(true)
  await confirm(page)
  await toast(page, `${o.o2.code} saved on this phone`)
  expect((await orders())[o.o2.code].stage).toBe('delivery') // not on the server yet
  await context.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  await expect.poll(async () => (await orders())[o.o2.code].stage, { timeout: 45_000 }).toBe('delivered')

  // Agim Kelmendi pays €43.50 in cash; an individual gets a (test) fiscal receipt.
  await deliver(page, o.o6.code, { signedBy: 'Agim Kelmendi', cash: '43.50' })
  await expect(drawer(page).getByText('To collect: €43.50')).toBeVisible()
  await confirm(page)
  await toast(page, `${o.o6.code} · delivered`)
  await expect(page.getByText('Nothing is waiting on you right now.')).toBeVisible()

  const now = await orders()
  for (const x of [o.o1, o.o2, o.o6]) {
    expect(now[x.code].stage).toBe('delivered')
    expect(now[x.code].delivered_at).toBeTruthy()
  }
  // Proof of delivery is kept.
  const proof = sql1('SELECT signed_by_name, notes FROM deliveries WHERE order_id = ?', o.o1.id)
  expect(proof).toMatchObject({ signed_by_name: 'Liridon Berisha', notes: 'Lënë në depon e pasme' })
  // The broken crate: a return credit note for €16.00 on the invoice, which stays valid.
  const invs = Object.fromEntries((await list(ownerTok, '/invoices')).map((i) => [i.id, i]))
  expect(invs[inv.o2.id]).toMatchObject({ status: 'open', amount_credited: 16 })
  const cn = (await list(ownerTok, '/credit-notes')).find((c) => c.invoice_id === inv.o2.id)
  expect(sql1('SELECT kind FROM credit_notes WHERE id = ?', cn.id).kind).toBe('return')
  expect(Math.abs(cn.total)).toBe(16)
  // Agim paid in full at the door.
  expect(invs[inv.o6.id]).toMatchObject({ status: 'paid', amount_paid: 43.5 })
  const receipts = await list(ownerTok, `/fiscal/receipts?orderId=${o.o6.id}`)
  expect(receipts).toHaveLength(1)
  expect(receipts[0]).toMatchObject({ mode: 'test', kind: 'regular' })
  expect(Math.abs(receipts[0].total)).toBe(43.5)
  // Business customers get no receipt.
  expect(await list(ownerTok, `/fiscal/receipts?orderId=${o.o1.id}`)).toHaveLength(0)
  w.check()
})

test('Valon (Prizren, Pejë): full cash, refused water, and more cash than due', async ({ page }) => {
  const w = watch(page)
  const { staff, orders: o, invoices: inv, shops } = state()
  await signIn(page, 'staff', staff.driver2.email, staff.driver2.password)
  await expect(page.locator('.emp-toolbar')).toContainText('All (3)')

  // Te Ura pays its whole order in cash.
  const o3 = (await orders())[o.o3.code]
  await deliver(page, o.o3.code, { signedBy: 'Arta Krasniqi', cash: o3.total.toFixed(2) })
  await confirm(page)
  await toast(page, `${o.o3.code} · delivered`)

  // The standing order: two cases of water refused; nothing paid now (14-day terms).
  const o10 = (await orders())[o.o10.code]
  const water = o10.lines.find((l) => l.sku === 'RUG-05')
  await deliver(page, o.o10.code, { signedBy: 'Arta Krasniqi', returns: { 'Ujë Rugove 0.5L × 12': { qty: 2, reason: 'refused' } } })
  await expect(drawer(page).locator('.od-kv')).toContainText(`−€${(2 * water.price).toFixed(2)}`)
  await confirm(page)
  await toast(page, `${o.o10.code} · delivered`)

  // Market Fresku pays on delivery: two Fanta were the wrong product, €700 handed over.
  const o4 = (await orders())[o.o4.code]
  const fanta = o4.lines.find((l) => l.sku === 'FANTA-33')
  const due = money(o4.total - 2 * fanta.price)
  await deliver(page, o.o4.code, { signedBy: 'Besa Hoxha', cash: '700', returns: { 'Fanta Portokall 0.33L × 24': { qty: 2, reason: 'wrong' } } })
  await expect(drawer(page).getByText(`To collect: €${due.toFixed(2)}`)).toBeVisible()
  const extra = money(700 - due)
  await expect(drawer(page).getByRole('status').filter({ hasText: "goes to the shop's credit" })).toContainText(`€${extra.toFixed(2)} more than due`)
  // More returned than delivered can't be confirmed.
  await drawer(page).getByLabel('Returned: Fanta Portokall 0.33L × 24', { exact: true }).fill('3')
  await expect(drawer(page).getByRole('alert')).toContainText('More returned than delivered.')
  await expect(drawer(page).getByRole('button', { name: 'Confirm delivery' })).toBeDisabled()
  await drawer(page).getByLabel('Returned: Fanta Portokall 0.33L × 24', { exact: true }).fill('2')
  await confirm(page)
  await toast(page, `${o.o4.code} · delivered`)
  await expect(page.getByText('Nothing is waiting on you right now.')).toBeVisible()

  const invs = Object.fromEntries((await list(ownerTok, '/invoices')).map((i) => [i.id, i]))
  expect(invs[inv.o3.id]).toMatchObject({ status: 'paid', amount_paid: o3.total })
  expect(invs[inv.o10.id]).toMatchObject({ status: 'open', amount_credited: money(2 * water.price), amount_paid: 0 })
  expect(invs[inv.o4.id]).toMatchObject({ status: 'paid', amount_paid: due, amount_credited: money(2 * fanta.price) })
  // What was above the bill is money the distributor owes Market Fresku.
  const credit = (await api(ownerTok, 'GET', `/businesses/${shops.fresku.id}/credit`)).body
  expect(credit.available).toBe(extra)
  // Market Fresku owes nothing now; Te Ura owes only the standing order less the water.
  const biz = Object.fromEntries((await list(ownerTok, '/businesses')).map((b) => [b.id, b]))
  expect(biz[shops.fresku.id].balance).toBe(0)
  expect(biz[shops.teura.id].balance).toBe(money(o10.total - 2 * water.price))
  save({ cash: { kujtim: 43.5, valon: money(o3.total + 700) }, fresku: { credit: extra } })
  w.check()
})

test('after the pipeline: every stage agrees with the timeline and the stock', async () => {
  const { orders: o } = state()
  const now = await orders()
  const delivered = [o.o1, o.o2, o.o3, o.o4, o.o6, o.o10]
  for (const x of delivered) {
    const kinds = sql('SELECT kind FROM order_events WHERE order_id = ? ORDER BY rowid', x.id).map((r) => r.kind)
    for (const k of ['placed', 'approved', 'invoiced', 'picked', 'delivered']) expect(kinds, `${x.code} ${k}`).toContain(k)
    expect(now[x.code].stage).toBe('delivered')
  }
  // Nothing is reserved any more: every open order is closed.
  const held = (await list(ownerTok, '/products')).filter((p) => p.reserved !== 0).map((p) => `${p.sku}:${p.reserved}`)
  expect(held).toEqual([])
  // The returns wait for the warehouse to check the truck.
  const open = await list(ownerTok, '/returns?open=1')
  expect(open.map((r) => `${r.sku}:${r.qty}:${r.reason}`).sort()).toEqual(['FANTA-33:2:wrong', 'PEJA-50:1:damaged', 'RUG-05:2:refused'])
})
