// flow/09-finance.spec.js — the money after delivery: Finance records bank
// transfers (part, then the rest), a payment booked by mistake is undone with a
// reason, the shop's account statement, shop credit paid back, drivers hand
// over their door cash and Finance counts it (one short), the month's VAT books
// with a supplier invoice, receivables, and a consumer receipt cancelled.
import { test, expect } from '@playwright/test'
import { api, get, list, save, state, signIn, nav, watch, toast, modal, field, day, month, money, sql1, eur } from './lib.js'

test.describe.configure({ mode: 'serial' })

const login = async (p, portal = 'staff') => (await api(null, 'POST', '/auth/login', { email: p.email, password: p.password, portal })).body.token
let ownerTok
test.beforeAll(async () => { ownerTok = await login(state().owner, 'owner') })
const invoice = async (id) => (await list(ownerTok, '/invoices')).find((i) => i.id === id)
const balanceOf = async (bizId) => (await list(ownerTok, '/businesses')).find((b) => b.id === bizId).balance

async function pay(page, code, amount, method, reference) {
  await page.locator('tr', { hasText: code }).filter({ visible: true }).getByRole('button', { name: 'Record payment' }).click()
  const m = modal(page)
  await expect(m.locator('.modal-hd')).toContainText(code)
  await field(m, 'Amount (€)').fill(amount)
  await field(m, 'Method').selectOption(method)
  if (reference) await field(m, 'Reference (optional)').fill(reference)
  const [resp] = await Promise.all([
    page.waitForResponse((r) => /\/invoices\/[^/]+\/payments$/.test(r.url()) && r.request().method() === 'POST'),
    m.getByRole('button', { name: 'Record payment' }).click(),
  ])
  expect(resp.status()).toBe(200)
}

test('Finance: receivables, then Kafe Liria pays by bank transfer in two parts', async ({ page }) => {
  const w = watch(page)
  const { staff, invoices: inv, shops } = state()
  await signIn(page, 'staff', staff.finance.email, staff.finance.password)
  await nav(page, 'Receivables')
  // Open: Kafe Liria ×2 and Te Ura's standing order; the rest was paid at the door.
  const o1 = await invoice(inv.o1.id)
  const o2 = await invoice(inv.o2.id)
  const o10 = await invoice(inv.o10.id)
  for (const i of [o1, o2, o10]) await expect(page.locator('tr', { hasText: i.code }).filter({ visible: true })).toBeVisible()
  for (const k of ['o3', 'o4', 'o6']) await expect(page.locator('tr', { hasText: inv[k].code }).filter({ visible: true })).toHaveCount(0)
  await expect(page.locator('tr', { hasText: o2.code }).filter({ visible: true })).toContainText('€194.00')
  const aging = (await api(ownerTok, 'GET', '/receivables/aging')).body
  expect(aging.outstanding).toBe(money(o1.total + (o2.total - 16) + (o10.total - o10.amount_credited)))

  const before = await balanceOf(shops.liria.id)
  await pay(page, o1.code, '200', 'transfer', 'BKT-1001')
  await toast(page, 'Payment of €200.00 recorded')
  // Part-paid: still open on the server, with the rest as its balance.
  expect(await invoice(inv.o1.id)).toMatchObject({ amount_paid: 200, status: 'open', balance: 70.12 })
  await expect(page.locator('tr', { hasText: o1.code }).filter({ visible: true })).toContainText('€70.12')
  // The rest: 70,12 typed with a comma.
  await pay(page, o1.code, '70,12', 'transfer', 'BKT-1002')
  await toast(page, 'Payment of €70.12 recorded')
  expect(await invoice(inv.o1.id)).toMatchObject({ amount_paid: 270.12, status: 'paid' })
  expect(await balanceOf(shops.liria.id)).toBe(money(before - 270.12))
  await expect(page.locator('tr', { hasText: o1.code }).filter({ visible: true })).toHaveCount(0)
  // More than is owed is refused.
  const over = await api(await login(staff.finance), 'POST', `/invoices/${inv.o2.id}/payments`, { amount: 500, method: 'transfer' })
  expect(over.status).toBe(400)
  w.check()
})

test('a payment booked by mistake is undone, with a reason, and is owed again', async ({ page }) => {
  const w = watch(page)
  const { owner, staff, invoices: inv, shops } = state()
  const fin = await login(staff.finance)
  const before = await balanceOf(shops.liria.id)
  const wrong = await api(fin, 'POST', `/invoices/${inv.o2.id}/payments`, { amount: 50, method: 'cash', reference: 'gabim' })
  expect(wrong.status).toBe(200)
  expect(await balanceOf(shops.liria.id)).toBe(money(before - 50))

  page.on('dialog', (d) => d.accept('U regjistrua te fatura e gabuar'))
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Invoices')
  await page.locator('tr.emp-row', { hasText: inv.o2.code }).filter({ visible: true }).click()
  const m = page.locator('.inv-doc')
  await expect(m).toContainText('€50.00')
  await m.getByRole('button', { name: 'Undo' }).click()
  await toast(page, `Payment of €50.00 undone; ${inv.o2.code} owes it again`)
  const after = await invoice(inv.o2.id)
  expect(after.amount_paid).toBe(0)
  expect(await balanceOf(shops.liria.id)).toBe(before)
  // Kept, marked undone, with who and why; never deleted.
  const p = sql1('SELECT undone_on, undo_reason FROM payments WHERE invoice_id = ? AND amount = 50', inv.o2.id)
  expect(p.undone_on).toBeTruthy()
  expect(p.undo_reason).toBe('U regjistrua te fatura e gabuar')
  expect(sql1("SELECT COUNT(*) n FROM order_events WHERE order_id = ? AND kind = 'payment_undone'", state().orders.o2.id).n).toBe(1)
  // Twice is refused; so is undoing without a reason.
  const pid = sql1('SELECT id FROM payments WHERE invoice_id = ? AND amount = 50', inv.o2.id).id
  expect((await api(fin, 'POST', `/payments/${pid}/undo`, { reason: 'again' })).status).toBe(409)
  const p2 = await api(fin, 'POST', `/invoices/${inv.o2.id}/payments`, { amount: 10, method: 'cash' })
  const id2 = p2.body.payment?.id ?? sql1('SELECT id FROM payments WHERE invoice_id = ? AND amount = 10', inv.o2.id).id
  expect((await api(fin, 'POST', `/payments/${id2}/undo`, { reason: '' })).status).toBe(400)
  expect((await api(fin, 'POST', `/payments/${id2}/undo`, { reason: 'Provë' })).status).toBe(200)
  // Drivers and the warehouse can't record or undo payments.
  for (const who of [staff.driver, staff.warehouse, staff.manager]) {
    expect((await api(await login(who), 'POST', `/invoices/${inv.o2.id}/payments`, { amount: 1, method: 'cash' })).status, who.email).toBe(403)
  }
  w.check()
})

test('Kafe Liria’s account statement adds up, on screen and for the shop', async ({ page }) => {
  const w = watch(page)
  const { owner, shops, shopLogins, invoices: inv } = state()
  const s = (await api(ownerTok, 'GET', `/businesses/${shops.liria.id}/statement`)).body
  const st = s.statement ?? s
  const o1 = await invoice(inv.o1.id)
  const o2 = await invoice(inv.o2.id)
  // Invoiced 270.12 + 210, credited 16 for the broken crate, paid 270.12 → 194.00 owed.
  expect(money(st.closing)).toBe(money(o1.total + o2.total - 16 - 270.12))
  expect(money(st.closing)).toBe(await balanceOf(shops.liria.id))
  // The shop sees the same statement; another shop's is 404.
  const shop = await login(shopLogins.liria[0], 'client')
  expect(money(((await get(shop, `/businesses/${shops.liria.id}/statement`)).statement ?? (await get(shop, `/businesses/${shops.liria.id}/statement`))).closing)).toBe(money(st.closing))
  expect((await api(shop, 'GET', `/businesses/${shops.teura.id}/statement`)).status).toBe(404)

  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Businesses')
  await page.locator('.biz-card', { hasText: 'Kafe Liria' }).getByRole('button', { name: 'Statement' }).click()
  const m = modal(page)
  await expect(m).toContainText(inv.o1.code)
  await expect(m).toContainText(inv.o2.code)
  await expect(m).toContainText('€194.00')
  const [dl] = await Promise.all([page.waitForEvent('download'), m.getByRole('button', { name: 'Export CSV' }).click()])
  const csv = Buffer.concat(await (await dl.createReadStream()).toArray()).toString('utf8')
  expect(csv).toContain(inv.o1.code)
  w.check()
})

test('Market Fresku’s shop credit: part of it paid back in cash', async ({ page }) => {
  const w = watch(page)
  const { staff, shops, fresku } = state()
  await signIn(page, 'staff', staff.finance.email, staff.finance.password)
  await nav(page, 'Receivables')
  await page.locator('.od-section, section, div', { hasText: 'Market Fresku' }).getByRole('button', { name: 'Open' }).last().click()
  const m = modal(page)
  await expect(m).toContainText(`€${fresku.credit.toFixed(2)}`)
  await m.getByRole('button', { name: 'Refund' }).click()
  await m.getByLabel('Amount to pay back').fill('20')
  await field(m, 'Method').selectOption('cash')
  await m.getByRole('button', { name: 'Pay back' }).click()
  await toast(page, '€20.00 paid back to Market Fresku')
  const credit = (await get(ownerTok, `/businesses/${shops.fresku.id}/credit`))
  expect(credit.available).toBe(money(fresku.credit - 20))
  // More than it has: refused.
  const fin = await login(staff.finance)
  const tooMuch = await api(fin, 'POST', `/businesses/${shops.fresku.id}/credit/refund`, { amount: 1000, method: 'cash' })
  expect(tooMuch.status).toBe(422)
  expect(tooMuch.body.error.code).toBe('NOT_ENOUGH_CREDIT')
  save({ fresku: { credit: money(fresku.credit - 20) } })
  w.check()
})

test('drivers hand over their door cash; Finance counts it, one driver €5.78 short', async ({ page, browser }) => {
  const w = watch(page)
  const { staff, cash } = state()
  // Each driver: My cash → Hand over.
  for (const [key, total] of [['driver', cash.kujtim], ['driver2', cash.valon]]) {
    const ctx = await browser.newContext()
    const p = await ctx.newPage()
    await signIn(p, 'staff', staff[key].email, staff[key].password)
    await nav(p, 'My cash')
    await expect(p.locator('.cash-total')).toContainText(eur(total))
    await p.getByRole('button', { name: 'Hand over' }).click()
    await toast(p, `Cash handed over: ${eur(total)}`)
    await ctx.close()
  }
  await signIn(page, 'staff', staff.finance.email, staff.finance.password)
  await nav(page, 'Driver cash')
  await expect(page.getByText(`Taken at the door: ${eur(money(cash.kujtim + cash.valon))}`)).toBeVisible()
  await page.getByLabel(`Counted: ${staff.driver.name}`).fill('43,50')
  await page.getByLabel(`Counted: ${staff.driver.name}`).locator('xpath=..').getByRole('button', { name: 'Confirm' }).click()
  await toast(page, `Cash from ${staff.driver.name} counted`)
  const counted = money(cash.valon - 5.78)
  await page.getByLabel(`Counted: ${staff.driver2.name}`).fill(String(counted).replace('.', ','))
  await page.getByLabel(`Note: ${staff.driver2.name}`).fill('Mungojnë 5,78 €')
  await page.getByLabel(`Counted: ${staff.driver2.name}`).locator('xpath=..').getByRole('button', { name: 'Confirm' }).click()
  await toast(page, `Cash from ${staff.driver2.name} counted`)
  await expect(page.getByText('€5.78 short').first()).toBeVisible()

  const days = (await get(ownerTok, `/cash/drivers?day=${day(0)}`)).days
  const by = Object.fromEntries(days.map((d) => [d.driverName, d]))
  expect(by[staff.driver.name]).toMatchObject({ total: cash.kujtim, counted: cash.kujtim, difference: 0 })
  expect(by[staff.driver2.name]).toMatchObject({ total: cash.valon, counted, difference: -5.78 })
  // Counted once: counting again, or handing over again, is refused.
  const fin = await login(staff.finance)
  const team = await list(ownerTok, '/team')
  const valonId = team.find((m) => m.email === staff.driver2.email).user_id
  expect((await api(fin, 'POST', '/cash/drivers/confirm', { driverId: valonId, day: day(0), counted: cash.valon })).body.error.code).toBe('ALREADY_CONFIRMED')
  const drv = await login(staff.driver2)
  expect((await api(drv, 'POST', '/cash/mine/handover', { day: day(0) })).body.error.code).toBe('ALREADY_CONFIRMED')
  // A driver sees only their own cash; drivers can't see others'.
  expect((await api(drv, 'GET', `/cash/drivers?day=${day(0)}`)).status).toBe(403)
  w.check()
})

test('VAT books: the sales book, a supplier invoice, and the VAT to pay', async ({ page }) => {
  const w = watch(page)
  const { owner, staff } = state()
  const m0 = month()
  const book = (await get(ownerTok, `/fiscal/sales-book?month=${m0}`)).salesBook
  // Seven invoices and four credit notes (one cancellation, three returns), negative.
  expect(book.totals.invoices).toBe(7)
  expect(book.totals.creditNotes).toBe(4)
  const invs = await list(ownerTok, '/invoices')
  const cns = await list(ownerTok, '/credit-notes')
  const gross = money(invs.reduce((s, i) => s + i.total, 0) - cns.reduce((s, c) => s + Math.abs(c.total), 0))
  expect(money(book.totals.net + book.totals.vat)).toBe(gross)
  // Rates: 18 % and 8 % lines were sold; the VAT per rate is the net times the rate.
  for (const r of ['18', '8']) {
    const x = book.totals.rates[r]
    expect(x, r).toBeTruthy()
    expect(Math.abs(money(x.net * Number(r) / 100) - x.vat)).toBeLessThanOrEqual(0.05)
  }

  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Invoices')
  await page.getByRole('button', { name: 'VAT books' }).click()
  const m = modal(page)
  // It opens on last month, the one being declared; this run's sales are this month.
  const monthSel = m.locator('label.fselect', { hasText: 'Month' }).locator('select')
  await expect(monthSel).not.toHaveValue(m0)
  await monthSel.selectOption(m0)
  await expect(m.getByText('7 invoices and 4 credit notes')).toBeVisible()
  await expect(m.getByText('VAT on sales')).toBeVisible()
  const [dl] = await Promise.all([page.waitForEvent('download'), m.getByRole('button', { name: 'Download CSV' }).click()])
  const csv = Buffer.concat(await (await dl.createReadStream()).toArray()).toString('utf8')
  for (const i of invs) expect(csv).toContain(i.code)

  // A supplier invoice for the purchase book: €1,000 taxable at 18 %.
  await m.getByRole('group', { name: 'Book' }).getByRole('button', { name: 'Purchases' }).click()
  await field(m, 'Supplier').fill('Birra Peja SH.A.')
  await field(m, 'Invoice number').fill('BP-2026-1188')
  await field(m, 'NUI').fill('810999001')
  await field(m, 'Taxable 18%').fill('1000')
  await m.getByRole('button', { name: 'Add to the purchase book' }).click()
  await toast(page, 'Purchase invoice added')
  await expect(m.getByText('1 supplier invoices')).toBeVisible()
  const vat = (await get(ownerTok, `/fiscal/vat?month=${m0}`)).vat
  expect(vat).toMatchObject({ purchases: 180, purchasesNet: 1000, sales: book.totals.vat, salesNet: book.totals.net })
  expect(vat.payable).toBe(money(book.totals.vat - 180))
  await expect(m.locator('.od-kv > div').filter({ has: page.locator('.lbl', { hasText: /^VAT to pay$/ }) })).toContainText(eur(vat.payable))
  // The same supplier number twice is refused.
  const dup = await api(ownerTok, 'POST', '/purchases', { supplier: 'Birra Peja SH.A.', number: 'BP-2026-1188', date: day(0), rates: { 18: { net: 10 } } })
  expect(dup.status).toBeGreaterThanOrEqual(400)
  // VAT is for fin.vat: Finance yes, the manager no.
  expect((await api(await login(staff.finance), 'GET', `/fiscal/vat?month=${m0}`)).status).toBe(200)
  expect((await api(await login(staff.manager), 'GET', `/fiscal/sales-book?month=${m0}`)).status).toBe(403)
  w.check()
})

test('the individual’s fiscal receipt is cancelled by a cancellation receipt', async () => {
  const { orders: o, staff } = state()
  const [r] = await list(ownerTok, `/fiscal/receipts?orderId=${o.o6.id}`)
  // A reason is required, and only fin.invoice may cancel.
  const noReason = await api(ownerTok, 'POST', `/fiscal/receipts/${r.id}/cancel`, { reason: '' })
  expect(noReason.status).toBe(422)
  expect(noReason.body.error.code).toBe('REASON_REQUIRED')
  expect((await api(await login(staff.manager), 'POST', `/fiscal/receipts/${r.id}/cancel`, { reason: 'x' })).status).toBe(403)
  const c = await api(ownerTok, 'POST', `/fiscal/receipts/${r.id}/cancel`, { reason: 'Klienti ktheu mallin' })
  expect(c.status).toBe(200)
  const all = await list(ownerTok, `/fiscal/receipts?orderId=${o.o6.id}`)
  expect(all).toHaveLength(2)
  const cancel = all.find((x) => x.kind !== 'regular')
  expect(cancel).toBeTruthy()
  expect((await api(ownerTok, 'POST', `/fiscal/receipts/${r.id}/cancel`, { reason: 'again' })).body.error.code).toBe('ALREADY_CANCELLED')
  expect((await api(ownerTok, 'POST', `/fiscal/receipts/${cancel.id}/cancel`, { reason: 'a cancellation' })).body.error.code).toBe('WRONG_KIND')
  // The register still checks out.
  expect((await get(ownerTok, '/fiscal/journal')).journal.ok).toBe(true)
})
