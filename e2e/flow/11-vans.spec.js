// flow/11-vans.spec.js — van sales (VAN_SALES=on): the warehouse loads Kujtim's
// van, he sells from it at three shops (paid in full; pay later at the shop's
// own price; one with no signal that syncs later), the server refuses more than
// is in the van, he comes back and the warehouse counts one crate missing.
import { test, expect } from '@playwright/test'
import { api, get, list, save, state, signIn, nav, watch, toast, modal, field, money, day, sql1 } from './lib.js'

test.describe.configure({ mode: 'serial' })

const login = async (p, portal = 'staff') => (await api(null, 'POST', '/auth/login', { email: p.email, password: p.password, portal })).body.token
let ownerTok
test.beforeAll(async () => { ownerTok = await login(state().owner, 'owner') })
const stock = async () => Object.fromEntries((await list(ownerTok, '/products')).map((p) => [p.sku, p.on_hand]))
const LOAD = { 'Birra Peja 0.5L × 20': 20, 'Coca-Cola 0.33L × 24': 10, 'Ujë Rugove 0.5L × 12': 15 }

test('the warehouse loads Kujtim’s van: the goods leave the warehouse', async ({ page }) => {
  const w = watch(page)
  const { staff } = state()
  const before = await stock()
  await signIn(page, 'staff', staff.warehouse.email, staff.warehouse.password)
  await nav(page, 'Vans')
  await page.getByRole('button', { name: 'Load a van' }).click()
  const m = modal(page)
  await m.getByLabel('Driver').selectOption({ label: staff.driver.name })
  for (const [name, n] of Object.entries(LOAD)) await m.getByLabel(`Quantity: ${name}`).fill(String(n))
  await m.getByRole('button', { name: 'Load the van' }).click()
  await toast(page, `Van of ${staff.driver.name} loaded: 45 items`)
  const after = await stock()
  expect(after['PEJA-50']).toBe(before['PEJA-50'] - 20)
  expect(after['COCA-33']).toBe(before['COCA-33'] - 10)
  expect(after['RUG-05']).toBe(before['RUG-05'] - 15)
  const loads = await list(ownerTok, '/van/loads')
  expect(loads).toHaveLength(1)
  expect(loads[0]).toMatchObject({ status: 'open', driver_name: staff.driver.name })
  // More than is in stock is refused; a van can only be loaded by inv.adjust.
  const wh = await login(staff.warehouse)
  const team = await list(ownerTok, '/team')
  const kujtim = team.find((x) => x.email === staff.driver.email).user_id
  const peja = (await list(ownerTok, '/products')).find((p) => p.sku === 'PEJA-50')
  expect((await api(wh, 'POST', '/van/loads', { driverUserId: kujtim, lines: [{ productId: peja.id, qty: 100000 }] })).body.error.code).toBe('STOCK_SHORTAGE')
  expect((await api(await login(staff.manager), 'POST', '/van/loads', { driverUserId: kujtim, lines: [{ productId: peja.id, qty: 1 }] })).status).toBe(403)
  save({ van: { loadId: loads[0].id } })
  w.check()
})

async function sell(page, shop, qty, { cash, payLater, signedBy } = {}) {
  await page.getByRole('button', { name: 'Sell' }).click()
  const m = modal(page)
  await m.getByLabel('Shop', { exact: true }).selectOption({ label: shop })
  for (const [name, n] of Object.entries(qty)) await m.getByLabel(`Quantity: ${name}`).fill(String(n))
  if (payLater) await m.getByRole('button', { name: 'Pay later' }).click()
  else if (cash === 'full') await m.getByRole('button', { name: 'Paid in full' }).click()
  else if (cash != null) await m.getByLabel('Cash taken').fill(String(cash))
  if (signedBy) await field(m, 'Received by').fill(signedBy)
  return m
}

test('Kujtim sells from the van: paid in full, pay later, and one with no signal', async ({ page, context }) => {
  const w = watch(page)
  const { staff, shops } = state()
  await signIn(page, 'staff', staff.driver.email, staff.driver.password)
  await nav(page, 'My van')
  await expect(page.locator('.sp-row', { hasText: 'Birra Peja 0.5L × 20' })).toContainText('20 in the van')

  // Market Fresku: 3 crates of Peja and 4 Coca-Cola, paid in full: 3 × 16.80 + 4 × 13.20.
  let m = await sell(page, 'Market Fresku · Pejë', { 'Birra Peja 0.5L × 20': 3, 'Coca-Cola 0.33L × 24': 4 }, { cash: 'full', signedBy: 'Besa Hoxha' })
  await expect(m.getByLabel('Cash taken')).toHaveValue('103.2') // English: a decimal point
  await m.getByRole('button', { name: 'Confirm sale' }).click()
  await toast(page, 'Sold to Market Fresku')
  await expect(m.getByRole('button', { name: 'Print invoice' })).toBeVisible()
  await m.getByRole('button', { name: 'Done' }).click()

  // Kafe Liria: 2 crates at its own price (€16.00), to pay later.
  m = await sell(page, 'Kafe Liria · Prishtinë', { 'Birra Peja 0.5L × 20': 2 }, { payLater: true })
  await m.getByRole('button', { name: 'Confirm sale' }).click()
  await toast(page, 'Sold to Kafe Liria')
  await m.getByRole('button', { name: 'Done' }).click()

  // Agim Kelmendi with no signal: kept on the phone, sent when it's back.
  await context.setOffline(true)
  m = await sell(page, 'Agim Kelmendi · Prishtinë', { 'Ujë Rugove 0.5L × 12': 2 }, { cash: '7,20' })
  await m.getByRole('button', { name: 'Confirm sale' }).click()
  await expect(m.getByRole('button', { name: 'Print delivery note' })).toBeVisible()
  await m.getByRole('button', { name: 'Done' }).click()
  await expect(page.locator('.sp-row', { hasText: 'Ujë Rugove' })).toContainText('13 in the van')
  await context.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  const vanOrders = async () => (await list(ownerTok, '/orders')).filter((o) => o.van_load_id)
  await expect.poll(async () => (await vanOrders()).length, { timeout: 45_000 }).toBe(3)

  const orders = await vanOrders()
  const by = Object.fromEntries(orders.map((o) => [o.business_name, o]))
  // Each sale is a delivered order with its invoice at once.
  for (const o of orders) expect(o.stage).toBe('delivered')
  expect(by['Market Fresku'].total).toBe(money(3 * 16.8 + 4 * 13.2))
  expect(by['Kafe Liria'].total).toBe(32)
  expect(by['Agim Kelmendi'].total).toBe(7.2)
  const invs = await list(ownerTok, '/invoices')
  const invOf = (o) => invs.find((i) => i.order_id === o.id)
  expect(invOf(by['Market Fresku'])).toMatchObject({ status: 'paid', amount_paid: 103.2 })
  expect(invOf(by['Kafe Liria'])).toMatchObject({ status: 'open', amount_paid: 0, total: 32 })
  expect(invOf(by['Agim Kelmendi'])).toMatchObject({ status: 'paid' })
  // The individual got a receipt for the van sale too.
  expect(await list(ownerTok, `/fiscal/receipts?orderId=${by['Agim Kelmendi'].id}`)).toHaveLength(1)
  // The cash is on Kujtim's day — after Finance counted it, so it shows as taken after the count.
  const days = (await get(ownerTok, `/cash/drivers?day=${day(0)}`)).days
  const k = days.find((d) => d.driverName === staff.driver.name)
  expect(money(k.late)).toBe(money(103.2 + 7.2))

  // More than is left in the van: refused.
  const drv = await login(staff.driver)
  const { van } = state()
  const peja = (await list(ownerTok, '/products')).find((p) => p.sku === 'PEJA-50')
  const tooMany = await api(drv, 'POST', '/van/sales', { loadId: van.loadId, businessId: shops.teura.id, lines: [{ productId: peja.id, qty: 50 }] })
  expect(tooMany.status).toBe(409)
  expect(tooMany.body.error.code).toBe('VAN_SHORTAGE')
  // Another driver can't sell from Kujtim's van.
  expect((await api(await login(staff.driver2), 'POST', '/van/sales', { loadId: van.loadId, businessId: shops.teura.id, lines: [{ productId: peja.id, qty: 1 }] })).status).toBeGreaterThanOrEqual(400)
  w.check()
})

test('back at the warehouse: the van is counted, one crate missing', async ({ page, browser }) => {
  const w = watch(page)
  const { staff, van } = state()
  const ctx = await browser.newContext()
  const dp = await ctx.newPage()
  dp.on('dialog', (d) => d.accept()) // "Back at the warehouse? The warehouse then counts…"
  await signIn(dp, 'staff', staff.driver.email, staff.driver.password)
  await nav(dp, 'My van')
  await dp.getByRole('button', { name: 'Back at the warehouse' }).click()
  await toast(dp, 'The warehouse will count your van')
  await ctx.close()

  const before = await stock()
  await signIn(page, 'staff', staff.warehouse.email, staff.warehouse.password)
  await nav(page, 'Vans')
  // Left: Peja 20 − 5 = 15, Coca 10 − 4 = 6, water 15 − 2 = 13. One crate of Peja is not there.
  await page.getByLabel('Counted: Birra Peja 0.5L × 20').fill('14')
  await page.getByRole('button', { name: 'Save the count' }).click()
  await toast(page, 'Van counted: 1 missing')
  const after = await stock()
  expect(after['PEJA-50']).toBe(before['PEJA-50'] + 14)
  expect(after['COCA-33']).toBe(before['COCA-33'] + 6)
  expect(after['RUG-05']).toBe(before['RUG-05'] + 13)
  const load = (await list(ownerTok, '/van/loads')).find((l) => l.id === van.loadId)
  expect(load.status).not.toBe('open')
  expect(load.missing).toBe(1)
  // A counted van sells nothing more.
  const drv = await login(staff.driver)
  const peja = (await list(ownerTok, '/products')).find((p) => p.sku === 'PEJA-50')
  const closed = await api(drv, 'POST', '/van/sales', { loadId: van.loadId, businessId: state().shops.teura.id, lines: [{ productId: peja.id, qty: 1 }] })
  expect(closed.body.error.code).toBe('VAN_CLOSED')
  expect(sql1("SELECT COUNT(*) n FROM van_loads WHERE id = ? AND checked_at IS NOT NULL", van.loadId).n).toBe(1)
  w.check()
})
