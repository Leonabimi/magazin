// flow/10-returns-empties.spec.js — what came back on the trucks: the warehouse
// counts the returns (a broken crate written off, refused water back to stock,
// one wrong Fanta missing), the month's returns report; crates and kegs each
// shop holds, a counted correction, what the shop itself sees; and the
// warehouse's inventory screen receiving a delivery from a supplier.
import { test, expect } from '@playwright/test'
import { api, get, list, state, signIn, nav, watch, toast, modal, field, money, sql, month } from './lib.js'

test.describe.configure({ mode: 'serial' })

const login = async (p, portal = 'staff') => (await api(null, 'POST', '/auth/login', { email: p.email, password: p.password, portal })).body.token
let ownerTok
test.beforeAll(async () => { ownerTok = await login(state().owner, 'owner') })
const stock = async (sku) => (await list(ownerTok, '/products')).find((p) => p.sku === sku).on_hand

test('the warehouse counts the truck: write off, back to stock, one missing', async ({ page }) => {
  const w = watch(page)
  const { staff } = state()
  const before = { peja: await stock('PEJA-50'), rug: await stock('RUG-05'), fanta: await stock('FANTA-33') }
  await signIn(page, 'staff', staff.warehouse.email, staff.warehouse.password)
  await nav(page, 'Returns')
  const rows = page.locator('.ret-row')
  await expect(rows).toHaveCount(3)

  // The broken crate: damaged goods are written off, never restocked.
  const broken = rows.filter({ hasText: 'Birra Peja 0.5L × 20' })
  await expect(broken).toContainText('1 × Birra Peja 0.5L × 20')
  await broken.getByRole('button', { name: 'Write off' }).click()
  await toast(page, 'Return checked: Birra Peja 0.5L × 20')
  // Refused water: both cases back on the shelf.
  const water = rows.filter({ hasText: 'Ujë Rugove' })
  await water.getByRole('button', { name: 'Back to stock' }).click()
  await toast(page, '2 × Ujë Rugove 0.5L × 12 back in stock')
  // The wrong Fanta: only one of the two is on the truck.
  const fanta = rows.filter({ hasText: 'Fanta' })
  await fanta.getByLabel('Counted: Fanta Portokall 0.33L × 24').fill('3')
  await expect(fanta.getByRole('button', { name: 'Back to stock' })).toBeDisabled() // more than recorded
  await fanta.getByLabel('Counted: Fanta Portokall 0.33L × 24').fill('1')
  await fanta.getByRole('button', { name: 'Back to stock' }).click()
  await toast(page, '1 × Fanta Portokall 0.33L × 24 back in stock')
  await expect(page.getByText('Nothing to check')).toBeVisible()

  expect(await stock('PEJA-50')).toBe(before.peja)
  expect(await stock('RUG-05')).toBe(before.rug + 2)
  expect(await stock('FANTA-33')).toBe(before.fanta + 1)
  const moves = sql("SELECT p.sku, m.on_hand_delta d FROM inventory_movements m JOIN products p ON p.id = m.product_id WHERE m.workspace_id = ? AND m.kind = 'return' ORDER BY p.sku", state().owner.workspaceId)
  expect(moves.map((m) => `${m.sku}:${m.d}`)).toEqual(['FANTA-33:1', 'RUG-05:2'])
  // Checked once only.
  const all = await list(ownerTok, `/returns?month=${month()}`)
  const wh = await login(staff.warehouse)
  const again = await api(wh, 'POST', `/returns/${all[0].id}/receive`, { qty: 1 })
  expect(again.status).toBe(409)
  expect(again.body.error.code).toBe('ALREADY_CHECKED')
  // Drivers and Finance can't check returns.
  for (const who of [staff.driver, staff.finance]) expect((await api(await login(who), 'POST', `/returns/${all[0].id}/receive`, { qty: 1 })).status).toBe(403)
  w.check()
})

test('the returns report for the month', async ({ page }) => {
  const w = watch(page)
  const { owner } = state()
  const rets = await list(ownerTok, `/returns?month=${month()}`)
  const value = money(rets.reduce((s, r) => s + r.qty * r.unit_price, 0))
  const lost = money(rets.filter((r) => ['damaged', 'expired'].includes(r.reason)).reduce((s, r) => s + r.qty * r.unit_price, 0))
  expect(lost).toBe(16)
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Returns')
  await page.getByRole('button', { name: 'Report' }).click()
  const kpi = (label) => page.locator('.kpi').filter({ has: page.locator('.kpi-lbl', { hasText: new RegExp(`^${label}$`) }) })
  await expect(kpi('Returned')).toContainText(`€${Math.round(value)}`)
  await expect(kpi('Returned')).toContainText('5 items')
  await expect(kpi('Lost')).toContainText('€16')
  await expect(kpi('Missing')).toContainText('1')
  await expect(kpi('To check')).toContainText('0')
  // Every return with its credit note.
  for (const r of rets) await expect(page.locator('tr', { hasText: r.order_code }).filter({ hasText: r.name }).first()).toBeVisible()
  await expect(page.locator('tr', { hasText: 'Fanta' })).toContainText('1 missing')
  w.check()
})

test('empties: what each shop holds, a counted correction, and what the shop sees', async ({ page, browser }) => {
  const w = watch(page)
  const { owner, shops, staff, shopLogins, products } = state()
  const holds = async (bizId) => Object.fromEntries((await get(ownerTok, `/empties?businessId=${bizId}`)).balances.map((b) => [b.sku ?? b.name, b.qty]))
  // Kafe Liria: 12 + 4 crates delivered (one came back broken), 5 empties given back; 2 kegs.
  const liria = await holds(shops.liria.id)
  expect(Object.values(liria).sort((a, b) => a - b)).toEqual([2, 11])
  // Te Ura: 10 + 10 crates; Agim: 2 crates; Market Fresku: none (nothing returnable).
  expect(Object.values(await holds(shops.teura.id))).toEqual([20])
  expect(Object.values(await holds(shops.agim.id))).toEqual([2])
  expect(Object.values(await holds(shops.fresku.id))).toEqual([])

  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Businesses')
  const card = page.locator('.biz-card', { hasText: 'Kafe Liria' })
  // 11 crates × €3 + 2 kegs × €25.
  await expect(card.locator('.credit-row', { hasText: 'Empties out' })).toContainText('13')
  await expect(card.locator('.credit-row', { hasText: 'Empties out' })).toContainText('€83')
  await card.getByRole('button', { name: 'Empties' }).click()
  const m = modal(page)
  await field(m, 'Product').selectOption({ label: 'Birra Peja 0.5L × 20' })
  await expect(m.locator('.form-lbl', { hasText: 'Counted now' })).toContainText('holds 11')
  await m.getByLabel(/Counted now/).fill('10')
  await field(m, 'Note').fill('Numëruar në lokal')
  await m.getByRole('button', { name: 'Save count' }).click()
  await toast(page, 'Empties updated for Kafe Liria')
  await expect(m.getByText('Counted').first()).toBeVisible()
  const hist = (await get(ownerTok, `/empties/history?businessId=${shops.liria.id}&productId=${products['PEJA-50'].id}`))
  const kinds = (hist.history ?? hist.movements ?? Object.values(hist).find(Array.isArray)).map((h) => h.kind)
  expect(kinds).toEqual(expect.arrayContaining(['delivered', 'returned', 'adjusted']))

  // The shop sees "Empties to give back" under Account: 10 crates and 2 kegs.
  const ctx = await browser.newContext()
  const p = await ctx.newPage()
  await signIn(p, 'client', shopLogins.liria[0].email, shopLogins.liria[0].password)
  await nav(p, 'Account')
  await expect(p.getByText('Empties to give back')).toBeVisible()
  await expect(p.locator('body')).toContainText('12')
  await ctx.close()
  // A shop sees only its own; drivers can't correct a count.
  const shop = await login(shopLogins.liria[0], 'client')
  expect((await get(shop, '/empties')).balances.every((b) => b.business_id === shops.liria.id)).toBe(true)
  expect((await api(await login(staff.driver), 'POST', '/empties/adjust', { businessId: shops.liria.id, productId: products['PEJA-50'].id, count: 0 })).status).toBe(403)
  w.check()
})

test('the warehouse inventory: stock against par, a supplier delivery received', async ({ page }) => {
  const w = watch(page)
  const { staff } = state()
  const before = await stock('COCA-33')
  await signIn(page, 'staff', staff.warehouse.email, staff.warehouse.password)
  await nav(page, 'Inventory')
  await expect(page.getByText('10 of 10 products · lowest stock first')).toBeVisible()
  // Coca-Cola is low after Market Fresku's 50: 120 → 70 on hand, par 24 → still healthy.
  const row = page.locator('tr', { hasText: 'COCA-33' }).filter({ visible: true })
  await expect(row).toContainText(String(before))
  await page.getByRole('button', { name: 'Receive stock' }).click()
  const m = modal(page)
  await m.getByLabel('Barcode or SKU').fill('COCA-33')
  await m.getByLabel('Barcode or SKU').press('Enter')
  await m.getByLabel('Quantity').fill('48')
  await m.getByRole('button', { name: 'Add to stock' }).click()
  await expect(m.getByLabel('Received')).toContainText('48 × Coca-Cola 0.33L × 24 added')
  await m.getByRole('button', { name: 'Close' }).click()
  expect(await stock('COCA-33')).toBe(before + 48)
  await expect(row).toContainText(String(before + 48))
  // The stock-status filter.
  await page.getByRole('group', { name: 'Stock status' }).getByRole('button', { name: /^Healthy/ }).click()
  await expect(page.locator('tr', { hasText: 'COCA-33' }).filter({ visible: true })).toBeVisible()
  w.check()
})
