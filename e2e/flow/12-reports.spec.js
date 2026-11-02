// flow/12-reports.spec.js — what the numbers add up to after a day of work:
// revenue and margin without VAT (worked out here from the order lines and
// checked against the API and the screens), the Owner's dashboard and
// Analytics, the audit log, roles & permissions, the command palette, printing
// an invoice, and each role's own report screens (team load, alerts, the
// driver's route, the shop's dashboard, invoices and account).
import { test, expect } from '@playwright/test'
import { api, get, list, state, signIn, nav, navLabels, watch, money, sql, day } from './lib.js'

test.describe.configure({ mode: 'serial' })

const login = async (p, portal = 'staff') => (await api(null, 'POST', '/auth/login', { email: p.email, password: p.password, portal })).body.token
let ownerTok
test.beforeAll(async () => { ownerTok = await login(state().owner, 'owner') })
const eur0 = (n) => '€' + Math.round(n).toLocaleString('en-US')

/** Revenue (with and without VAT) and cost of what was sold, from the order lines. */
async function sold() {
  const products = Object.fromEntries((await list(ownerTok, '/products')).map((p) => [p.sku, p]))
  let gross = 0, net = 0, cogs = 0
  for (const o of await list(ownerTok, '/orders')) {
    if (o.stage === 'cancelled' || o.invoice_cancelled) continue
    for (const l of o.lines) {
      const q = l.qty - (l.returned || 0)
      gross += l.price * q
      net += (l.price * q) / (1 + l.vat_rate / 100)
      cogs += q * products[l.sku].cost_price
    }
  }
  return { gross: money(gross), net: money(net), margin: Math.round(((net - cogs) / net) * 1000) / 10 }
}

test('revenue and margin without VAT: the API agrees with the order lines', async () => {
  const want = await sold()
  const a = await get(ownerTok, '/analytics/dashboard')
  expect(Math.abs(a.revenue - want.gross)).toBeLessThanOrEqual(0.02)
  expect(Math.abs(a.revenue_net - want.net)).toBeLessThanOrEqual(0.02)
  expect(Math.abs(a.gross_margin - want.margin)).toBeLessThanOrEqual(0.1)
  const orders = await list(ownerTok, '/orders')
  expect(a.orders).toBe(orders.filter((o) => o.stage !== 'cancelled').length)
  expect(a.delivered).toBe(orders.filter((o) => o.stage === 'delivered').length)
  expect(a.pending).toBe(0)
  expect(a.businesses).toBe(5)
  // Every promised day was kept: o1 was due later than today, the rest today or tomorrow.
  expect(a.on_time_delivery).toBe(100)
  // Receivables: what is still owed on open invoices.
  const owed = money((await list(ownerTok, '/invoices')).filter((i) => i.status === 'open').reduce((s, i) => s + i.total - i.amount_paid - i.amount_credited, 0))
  expect(a.ar_outstanding).toBe(owed)
  // Only fin.view: drivers and the warehouse get 403.
  const { staff } = state()
  for (const who of [staff.driver, staff.warehouse]) expect((await api(await login(who), 'GET', '/analytics/dashboard')).status).toBe(403)
})

test('the Owner’s dashboard and Analytics show the same numbers', async ({ page }) => {
  const w = watch(page)
  const { owner } = state()
  const want = await sold()
  await signIn(page, 'owner', owner.email, owner.password)
  // The getting-started list is done once an order came in.
  await expect(page.getByText('Set up your workspace')).toHaveCount(0)
  const kpi = (label) => page.locator('.kpi').filter({ has: page.locator('.kpi-lbl', { hasText: label }) }).first()
  await expect(kpi('Revenue excl. VAT')).toContainText(eur0(want.net))
  await expect(kpi('Gross margin')).toContainText(`${want.margin.toFixed(1)}%`)
  await expect(kpi('Awaiting approval')).toContainText('0')

  await nav(page, 'Analytics')
  await page.getByRole('group', { name: 'Period' }).getByRole('button', { name: /YTD|Year/ }).click()
  await expect(kpi('Revenue excl. VAT')).toContainText(eur0(want.net))
  // Top customers: Market Fresku bought the most.
  await expect(page.getByText('Market Fresku').first()).toBeVisible()
  await expect(page.getByRole('img', { name: 'Revenue chart' })).toBeVisible()

  // Promotions → what the prices agreed with shops gave away this month.
  const rep = (await get(ownerTok, `/shop-prices/report?month=${day(0).slice(0, 7)}`))
  const shops = rep.shops ?? rep.report?.shops
  expect(shops.map((x) => x.businessName).sort()).toEqual(['Kafe Liria', 'Restorant Te Ura'])
  await nav(page, 'Promotions')
  const special = page.locator('.od-section', { hasText: 'Special prices this month' })
  await expect(special).toContainText('Kafe Liria')
  await expect(special).toContainText('Restorant Te Ura')
  w.check()
})

test('the audit log has every step, and searches it', async ({ page }) => {
  const w = watch(page)
  const { owner, staff } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Audit log')
  const search = page.getByRole('textbox', { name: 'Search changes or people' })
  for (const [q, text] of [['created', 'Workspace created'], [staff.manager.name, staff.manager.name], ['joined', 'joined from the invite email'], ['Hotel Ari', 'Hotel Ari']]) {
    await search.fill(q)
    await expect(page.locator('main').getByText(text).first()).toBeVisible()
  }
  // Every kind of change is in the log (the API pages it; the database has all of it).
  const kinds = new Set(sql('SELECT DISTINCT kind FROM activity_log WHERE workspace_id = ?', state().owner.workspaceId).map((r) => r.kind))
  for (const k of ['workspace.created', 'team.invited', 'team.joined']) expect(kinds.has(k), k).toBe(true)
  expect(kinds.size).toBeGreaterThan(15)
  // Staff without adm.audit see only their areas: a driver sees no team or price changes.
  const drv = (await get(await login(staff.driver), '/activity')).activity
  expect(drv.some((a) => a.kind.startsWith('team.'))).toBe(false)
  w.check()
})

test('roles & permissions: what the server enforces', async ({ page }) => {
  const w = watch(page)
  const { owner } = state()
  const roles = await get(ownerTok, '/roles')
  expect(roles.permissions).toHaveLength(25)
  const grants = Object.fromEntries(roles.roles.map((r) => [r.key, r.permissions]))
  expect(grants.owner).toHaveLength(25)
  expect(grants.driver.sort()).toEqual(['log.van', 'log.view', 'ord.view'])
  expect(grants.client.sort()).toEqual(['inv.view', 'ord.create', 'ord.view'])
  expect(grants.finance).toContain('fin.vat')
  expect(grants.manager).not.toContain('fin.vat')
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Roles & permissions')
  for (const name of ['Owner', 'General Manager', 'Finance', 'Warehouse', 'Driver']) await expect(page.getByText(name).first()).toBeVisible()
  await expect(page.getByText('Sell from the van').first()).toBeVisible()
  w.check()
})

test('Ctrl+K finds an order; Print / PDF prepares the invoice with the company details', async ({ page }) => {
  const w = watch(page)
  const { owner, orders: o, invoices: inv, company } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await page.keyboard.press('Control+k')
  const pal = page.getByPlaceholder('Search orders, businesses, SKUs, employees, or jump to…')
  await expect(pal).toBeVisible()
  await pal.fill(o.o4.code)
  // The order is found with its shop and stage; Enter goes to Orders and opens it.
  await expect(page.locator('.cmd-row', { hasText: o.o4.code })).toContainText('Market Fresku · Delivered')
  await pal.press('Enter')
  await expect(page.locator('.sb-item[aria-current=page] .lbl')).toHaveText('Orders')
  await expect(page.locator('.od-drawer h2')).toHaveText(o.o4.code)
  await page.locator('.od-drawer').getByRole('button', { name: 'Close' }).click()
  // Typing a shop's name works the same way.
  await page.keyboard.press('Control+k')
  await pal.fill('liria')
  await expect(page.locator('.cmd-row', { hasText: 'Kafe Liria' }).first()).toBeVisible()
  await page.keyboard.press('Escape')

  await nav(page, 'Invoices')
  await page.locator('tr.emp-row', { hasText: inv.o1.code }).filter({ visible: true }).click()
  const doc = page.locator('.inv-doc')
  await expect(doc).toContainText(company.nui)
  await expect(doc).toContainText('Kafe Liria')
  await expect(doc).toContainText('Paid')
  // Printing goes through a hidden frame holding the full invoice.
  await page.evaluate(() => { window.print = () => {}; HTMLIFrameElement.prototype.focus = () => {} })
  await doc.getByRole('button', { name: 'Print / PDF' }).click()
  await expect.poll(async () => page.evaluate(() => [...document.querySelectorAll('iframe')].map((f) => f.contentDocument?.body?.innerText || '').join(' ')), { timeout: 10_000 }).toContain(inv.o1.code)
  const frames = () => page.evaluate(() => [...document.querySelectorAll('iframe')].map((f) => f.contentDocument?.body?.innerText || '').join(' '))
  let printed = await frames()
  for (const s of [company.nui, company.vatNumber, '810000001', 'PAID', 'volume discount 8%', 'Taxable at 18%', 'Taxable at 8%', 'BKT-1001', company.footer]) expect(printed, s).toContain(s)
  // Paid in full: no payment instructions.
  expect(printed).not.toContain('Please pay by bank transfer')
  // Close, not Escape: after printing, the keys go to the print frame until it closes (WebKit).
  await page.locator('.inv-doc').getByRole('button', { name: 'Close' }).click()
  // The unpaid one asks to be paid to the company's IBAN, quoting its number.
  await page.locator('tr.emp-row', { hasText: inv.o2.code }).filter({ visible: true }).click()
  await page.locator('.inv-doc').getByRole('button', { name: 'Print / PDF' }).click()
  await expect.poll(frames, { timeout: 10_000 }).toContain(inv.o2.code)
  printed = await frames()
  expect(printed).toContain(`Please pay by bank transfer to IBAN XK05 1212 0123 4567 8906, quoting ${inv.o2.code}.`)
  w.check()
})

test('each role’s own report screens open with real data', async ({ page, browser }) => {
  const { staff, shopLogins } = state()
  const visit = async (who, door, labels) => {
    const ctx = await browser.newContext()
    const p = await ctx.newPage()
    const w = watch(p)
    await signIn(p, door, who.email, who.password)
    for (const l of labels) {
      await nav(p, l) // checks the item is the current page
      if (door === 'staff') await expect(p.locator('.port-hd h1')).toHaveText(l)
    }
    w.check()
    return { p, ctx }
  }
  // Every screen of every role opens without an error or a failed call.
  for (const [key, door] of [['manager', 'staff'], ['finance', 'staff'], ['warehouse', 'staff'], ['driver', 'staff'], ['driver2', 'staff']]) {
    const ctx = await browser.newContext()
    const p = await ctx.newPage()
    const w = watch(p)
    await signIn(p, door, staff[key].email, staff[key].password)
    for (const l of await navLabels(p)) { await nav(p, l); await p.waitForTimeout(300) }
    w.check()
    await ctx.close()
  }
  // The manager's Team load shows where the work is: nothing open now.
  let { p, ctx } = await visit(staff.manager, 'staff', ['Team load', 'Alerts'])
  await nav(p, 'Team load')
  await expect(p.locator('main')).toContainText('Delivered')
  await ctx.close()
  // The driver's Completed list has today's stops.
  ;({ p, ctx } = await visit(staff.driver, 'staff', ['Completed', "Today's route"]))
  await nav(p, 'Completed')
  await expect(p.getByText(state().orders.o1.code).filter({ visible: true }).first()).toBeVisible()
  await ctx.close()
  // The shop: its dashboard, its three invoices, nothing on the way, its account.
  ;({ p, ctx } = await visit(shopLogins.liria[0], 'client', ['Dashboard', 'Invoices', 'Live tracking', 'Account']))
  await nav(p, 'Invoices')
  const shopTok = await login(shopLogins.liria[0], 'client')
  const mine = await list(shopTok, '/invoices')
  expect(mine).toHaveLength(3)
  for (const i of mine) await expect(p.getByText(i.code).filter({ visible: true }).first()).toBeVisible()
  await nav(p, 'Account')
  await expect(p.locator('main')).toContainText('Kafe Liria')
  await ctx.close()
})
