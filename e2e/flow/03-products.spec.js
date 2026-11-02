// flow/03-products.spec.js — the catalog: products typed into the form (VAT
// 18/8/0, decimal commas, returnable crates and kegs), a CSV import that is
// checked first and all-or-nothing, receiving stock by code, edit, categories,
// search without accents, export, and who sees purchase prices.
import { test, expect } from '@playwright/test'
import { api, list, save, state, signIn, nav, watch, toast, modal, clickFor, eur, money, sql, sql1, field } from './lib.js'
import { FORM_PRODUCTS, CSV_PRODUCTS, GM_PRODUCT, catalogCsv, net } from './data.js'

test.describe.configure({ mode: 'serial' })

let ownerTok
const login = async (p, portal = 'staff') => (await api(null, 'POST', '/auth/login', { email: p.email, password: p.password, portal })).body.token
test.beforeAll(async () => { ownerTok = await login(state().owner, 'owner') })

const productBySku = async (tok, sku) => (await list(tok, '/products')).find((p) => p.sku === sku)

async function fillProduct(m, p) {
  await m.getByLabel('Product name *').fill(p.name)
  if (p.brand) await m.getByLabel('Brand').fill(p.brand)
  await m.getByLabel('Category *').selectOption(p.cat)
  await m.getByLabel('Volume / size').fill(p.volume ?? '')
  await m.getByLabel('SKU').fill(p.sku)
  if (p.barcode) await m.getByLabel('Barcode (EAN/UPC)').fill(p.barcode)
  await field(m, 'Unit').selectOption(p.unit)
  await m.getByLabel('Units per case').fill(String(p.upc ?? 1))
  if (p.cost != null && await m.getByLabel('Cost price excl. VAT (€)').count()) await m.getByLabel('Cost price excl. VAT (€)').fill(String(p.cost).replace('.', ','))
  await m.getByLabel('Sale price incl. VAT (€) *').fill(p.priceTyped)
  await m.getByLabel('VAT rate').selectOption(String(p.vat))
  await m.getByLabel('Stock on hand').fill(String(p.stock))
  await m.getByLabel('Par (low-stock alert)').fill(String(p.par))
  if (p.returnable) {
    await m.locator('.pf-tog', { hasText: 'Returnable crate or keg' }).click()
    await m.getByLabel('Value of one crate or keg (€)').fill(p.deposit)
  }
}

test('the Owner types five products into the form', async ({ page }) => {
  const w = watch(page)
  const { owner } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Products')
  await expect(page.getByText('Build your catalog')).toBeVisible()

  for (const [i, p] of FORM_PRODUCTS.entries()) {
    await page.getByRole('button', { name: /Add (first )?product/ }).first().click()
    const m = modal(page)
    await expect(m.locator('.modal-hd')).toContainText('Add product')
    // Kosovo offers 18, 8 and 0 % VAT, 18 by default.
    expect(await m.getByLabel('VAT rate').locator('option').evaluateAll((o) => o.map((x) => x.value))).toEqual(['0', '8', '18'])
    await expect(m.getByLabel('VAT rate')).toHaveValue('18')
    // Required fields first.
    await m.getByLabel('Product name *').fill('')
    await expect(m.getByRole('button', { name: 'Save product' })).toBeDisabled()
    await expect(m.getByText('Name, sale price and category are required')).toBeVisible()

    await fillProduct(m, p)
    // The preview works the numbers out without VAT.
    const exVat = money(net(p.price, p.vat))
    await expect(m.locator('.pf-prev-row', { hasText: 'Price excl. VAT' })).toContainText(eur(exVat))
    const margin = ((net(p.price, p.vat) - p.cost) / net(p.price, p.vat)) * 100
    await expect(m.locator('.pf-prev-row', { hasText: 'Margin' })).toContainText(margin.toFixed(1))
    const casePrice = ['case', 'carton', 'box', 'pallet'].includes(p.unit) ? p.price : p.price * p.upc
    await expect(m.locator('.pf-prev-row', { hasText: 'Case price' })).toContainText(eur(casePrice))
    await expect(m.getByText('Ready to save')).toBeVisible()

    const { status, body } = await clickFor(page, m.getByRole('button', { name: 'Save product' }), 'POST', /^\/products$/)
    expect(status, JSON.stringify(body)).toBe(200)
    await toast(page, `${p.name} added`)
    await expect(m).toBeHidden()
    await expect(page.locator('.sb-item', { hasText: 'Products' }).locator('.badge')).toHaveText(String(i + 1))
  }

  // The server stored exactly what was typed: "16,80" is 16.80, the crate's value 3.00.
  const rows = await list(ownerTok, '/products')
  for (const p of FORM_PRODUCTS) {
    const r = rows.find((x) => x.sku === p.sku)
    expect(r, p.sku).toBeTruthy()
    expect(r).toMatchObject({ name: p.name, category: p.cat, sale_price: p.price, vat_rate: p.vat, cost_price: p.cost, on_hand: p.stock, par_level: p.par, reserved: 0 })
    expect(Boolean(r.returnable)).toBe(!!p.returnable)
    if (p.returnable) expect(r.deposit).toBe(Number(p.deposit.replace(',', '.')))
    if (p.barcode) expect(r.barcode).toBe(p.barcode)
  }
  // Opening stock is recorded as a stock movement for each product.
  const moves = sql1('SELECT COUNT(*) n FROM inventory_movements WHERE workspace_id = ?', state().owner.workspaceId)
  expect(moves.n).toBeGreaterThanOrEqual(FORM_PRODUCTS.length)

  // Each tile shows price, stock and nothing reserved.
  const tile = page.locator('.prod-tile', { hasText: 'PEJA-50' })
  await expect(tile).toContainText('€16.80')
  await expect(tile).toContainText('200')
  w.check()
})

test('the server refuses a bad product', async () => {
  const bad = [
    [{ name: '', salePrice: 5, sku: 'X1' }, 'name'],
    [{ name: 'Free', salePrice: 0, sku: 'X2' }, 'salePrice'],
    [{ name: 'Spain VAT', salePrice: 5, vatRate: 21, sku: 'X3' }, 'VAT'],
    [{ name: 'Twin', salePrice: 5, sku: 'PEJA-50' }, 'already exists'],
  ]
  for (const [body, word] of bad) {
    const r = await api(ownerTok, 'POST', '/products', body)
    expect(r.status, JSON.stringify(body)).toBe(400)
    expect(r.body.error.message).toContain(word)
  }
})

test('a CSV import is checked first, all-or-nothing, then applied', async ({ page }) => {
  const w = watch(page)
  const { owner } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Products')
  await page.getByRole('button', { name: 'Import' }).click()
  const m = modal(page)
  await expect(m.locator('.modal-hd')).toContainText('Import products')

  // A file with mistakes: nothing is saved, every bad row is listed.
  const broken = catalogCsv([
    CSV_PRODUCTS[0],
    { ...CSV_PRODUCTS[1], price: '' },
    { ...CSV_PRODUCTS[2], vat: 21 },
    { ...CSV_PRODUCTS[3], sku: CSV_PRODUCTS[0].sku },
    { ...CSV_PRODUCTS[3], stock: '4,5' },
  ])
  const [check] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/products/import')),
    m.locator('input[type=file]').setInputFiles({ name: 'katalogu-gabim.csv', mimeType: 'text/csv', buffer: Buffer.from('﻿' + broken) }),
  ])
  expect((await check.json()).applied).toBe(false)
  const errors = m.locator('.import-errors li')
  await expect(errors).toHaveCount(4)
  await expect(errors.nth(0)).toContainText('Row 3')
  await expect(errors.nth(0)).toContainText('needs a price')
  await expect(errors.nth(1)).toContainText('VAT must be one of 0, 8, 18')
  await expect(errors.nth(2)).toContainText('appears more than once')
  await expect(errors.nth(3)).toContainText('whole number')
  await expect(m.getByRole('button', { name: /^Import \d+ products?$/ })).toBeDisabled()
  expect(await productBySku(ownerTok, 'COCA-33')).toBeUndefined()

  // The fixed file: four new products.
  const [check2] = await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/products/import')),
    m.locator('input[type=file]').setInputFiles({ name: 'katalogu.csv', mimeType: 'text/csv', buffer: Buffer.from('﻿' + catalogCsv(CSV_PRODUCTS)) }),
  ])
  expect(await check2.json()).toMatchObject({ applied: false, created: 4, updated: 0, errors: [] })
  await expect(m.getByText('Ready: 4 new products and 0 updates.')).toBeVisible()
  await clickFor(page, m.getByRole('button', { name: 'Import 4 products' }), 'POST', /\/products\/import$/, { status: 200 })
  await toast(page, 'Catalog imported: 4 new, 0 updated')
  await expect(page.locator('.sb-item', { hasText: 'Products' }).locator('.badge')).toHaveText('9')

  for (const p of CSV_PRODUCTS) {
    const r = await productBySku(ownerTok, p.sku)
    expect(r, p.sku).toMatchObject({ name: p.name, category: p.cat, sale_price: p.price, vat_rate: p.vat, cost_price: p.cost, on_hand: p.stock, par_level: p.par, units_per_case: p.upc })
  }

  // Importing a known code updates it and leaves its stock alone.
  await page.getByRole('button', { name: 'Import' }).click()
  const m2 = modal(page)
  const update = catalogCsv([{ ...CSV_PRODUCTS[3], price: 7.9, stock: 999 }])
  await m2.locator('input[type=file]').setInputFiles({ name: 'cmimet.csv', mimeType: 'text/csv', buffer: Buffer.from(update) })
  await expect(m2.getByText('Ready: 0 new products and 1 updates.')).toBeVisible()
  await clickFor(page, m2.getByRole('button', { name: 'Import 1 product' }), 'POST', /\/products\/import$/, { status: 200 })
  const red = await productBySku(ownerTok, 'SC-RED')
  expect(red.sale_price).toBe(7.9)
  expect(red.on_hand).toBe(CSV_PRODUCTS[3].stock)
  // …and back to the catalog price.
  expect((await api(ownerTok, 'PATCH', `/products/${red.id}`, { salePrice: CSV_PRODUCTS[3].price })).status).toBe(200)
  w.check()
})

test('receiving stock by scanning or typing a code', async ({ page }) => {
  const w = watch(page)
  const { owner } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Products')
  await page.getByRole('button', { name: 'Receive stock' }).click()
  const m = modal(page)
  const code = m.getByLabel('Barcode or SKU')

  // An unknown code is said plainly.
  await code.fill('9999999999994')
  await code.press('Enter')
  await expect(m.getByText('No product has the code 9999999999994')).toBeVisible()

  // By barcode: 40 crates of Peja.
  await code.fill('2000000000015')
  await code.press('Enter')
  await expect(m.getByText('Birra Peja 0.5L × 20')).toBeVisible()
  await m.getByLabel('Quantity').fill('40')
  await clickFor(page, m.getByRole('button', { name: 'Add to stock' }), 'POST', /\/receive$/, { status: 200 })
  await expect(m.getByLabel('Received')).toContainText('40 × Birra Peja 0.5L × 20 added')

  // By SKU: 60 cases of water.
  await code.fill('RUG-05')
  await code.press('Enter')
  await m.getByLabel('Quantity').fill('60')
  await clickFor(page, m.getByRole('button', { name: 'Add to stock' }), 'POST', /\/receive$/, { status: 200 })
  await expect(m.getByLabel('Received')).toContainText('60 × Ujë Rugove 0.5L × 12 added')
  await m.getByRole('button', { name: 'Close' }).click()

  expect((await productBySku(ownerTok, 'PEJA-50')).on_hand).toBe(240)
  expect((await productBySku(ownerTok, 'RUG-05')).on_hand).toBe(360)
  const rec = sql("SELECT p.sku, m.on_hand_delta qty FROM inventory_movements m JOIN products p ON p.id = m.product_id WHERE m.workspace_id = ? AND m.kind = 'receive' ORDER BY m.rowid", owner.workspaceId)
  expect(rec.map((r) => `${r.sku}:${r.qty}`)).toEqual(expect.arrayContaining(['PEJA-50:40', 'RUG-05:60']))
  // Nothing else can add stock this way: zero or negative is refused.
  const peja = await productBySku(ownerTok, 'PEJA-50')
  expect((await api(ownerTok, 'POST', `/products/${peja.id}/receive`, { qty: 0 })).status).toBe(400)
  expect((await api(ownerTok, 'POST', `/products/${peja.id}/receive`, { qty: -5 })).status).toBe(400)
  w.check()
})

test('edit, categories, search without accents, views, export, remove', async ({ page }) => {
  const w = watch(page)
  const { owner } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Products')

  // Edit: stock can't be typed any more (it moves by receiving and picking).
  await page.getByRole('button', { name: 'Edit Raki Rrushi 0.7L', exact: true }).click()
  const m = modal(page)
  await expect(m.getByLabel('Stock on hand')).toBeDisabled()
  await expect(m.getByText('Receive stock to change it')).toBeVisible()
  await m.getByLabel('Par (low-stock alert)').fill('12')
  await m.locator('.pf-tog', { hasText: 'Feature on dashboard' }).click()
  await clickFor(page, m.getByRole('button', { name: 'Save changes' }), 'PATCH', /^\/products\//, { status: 200 })
  await toast(page, 'Raki Rrushi 0.7L updated')
  const raki = await productBySku(ownerTok, 'RAKI-07')
  expect(raki.par_level).toBe(12)
  expect(Boolean(raki.featured)).toBe(true)
  expect(raki.on_hand).toBe(60)

  // Search ignores accents and case: "uje" finds "Ujë", "leng" finds "Lëng".
  const search = page.getByRole('textbox', { name: 'Search name, SKU or brand' })
  await search.fill('uje')
  await expect(page.locator('.prod-tile')).toHaveCount(1)
  await expect(page.locator('.prod-tile')).toContainText('Ujë Rugove')
  await search.fill('LENG')
  await expect(page.locator('.prod-tile')).toHaveCount(1)
  await expect(page.locator('.prod-tile')).toContainText('Lëng Frutti')
  await search.fill('2000000000015') // by barcode
  await expect(page.locator('.prod-tile')).toContainText('PEJA-50')
  await search.fill('')
  await expect(page.locator('.prod-tile')).toHaveCount(9)

  // Category chips filter; the table view lists the same products.
  await page.getByRole('group', { name: 'Category' }).getByRole('button', { name: /^Beer/ }).click()
  await expect(page.locator('.prod-tile')).toHaveCount(2)
  await page.getByRole('group', { name: 'Category' }).getByRole('button', { name: /^All/ }).click()
  await page.getByRole('button', { name: 'Table view' }).click()
  await expect(page.locator('.prod-table tbody tr')).toHaveCount(9)
  await page.getByRole('button', { name: 'Grid view' }).click()

  // Rename a category everywhere: Other → Promo.
  await page.getByRole('button', { name: 'Categories' }).click()
  const cm = modal(page)
  await cm.getByLabel('Rename Other').fill('Promo')
  await clickFor(page, cm.getByRole('button', { name: 'Save' }), 'PATCH', /^\/products\//)
  await toast(page, 'Other renamed to Promo on 1 products')
  expect((await productBySku(ownerTok, 'PROMO-GL')).category).toBe('Promo')

  // Export: a CSV with every product and its cost (the Owner sees costs).
  const [dl] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()])
  const csv = Buffer.concat(await (await dl.createReadStream()).toArray()).toString('utf8')
  for (const p of [...FORM_PRODUCTS, ...CSV_PRODUCTS]) expect(csv).toContain(p.sku)
  expect(csv.split('\n')[0]).toContain('cost')

  // Add a product by mistake and remove it.
  const made = await api(ownerTok, 'POST', '/products', { name: 'Produkt gabim', salePrice: 1, sku: 'GABIM-1', category: 'Other' })
  expect(made.status).toBe(200)
  await page.reload()
  await nav(page, 'Products')
  await page.getByRole('button', { name: 'Remove Produkt gabim', exact: true }).click()
  await clickFor(page, page.locator('.prod-tile', { hasText: 'Produkt gabim' }).getByRole('button', { name: 'Remove' }), 'DELETE', /^\/products\//, { status: 200 })
  await toast(page, 'Produkt gabim removed')
  expect(await productBySku(ownerTok, 'GABIM-1')).toBeUndefined()
  w.check()
})

test('the General Manager adds a product from Product catalog', async ({ page }) => {
  const w = watch(page)
  const { staff } = state()
  await signIn(page, 'staff', staff.manager.email, staff.manager.password)
  await nav(page, 'Product catalog')
  await expect(page.locator('.prod-tile')).toHaveCount(9)
  await page.getByRole('button', { name: 'Add product' }).click()
  const m = modal(page)
  // The manager sees purchase prices (fin.view).
  await expect(m.getByLabel('Cost price excl. VAT (€)')).toBeVisible()
  await m.getByLabel('Product name *').fill(GM_PRODUCT.name)
  await m.getByLabel('Category *').selectOption(GM_PRODUCT.cat)
  await m.getByLabel('SKU').fill(GM_PRODUCT.sku)
  await m.getByLabel('Cost price excl. VAT (€)').fill('12')
  await m.getByLabel('Sale price incl. VAT (€) *').fill(GM_PRODUCT.priceTyped)
  await m.getByLabel('Stock on hand').fill(String(GM_PRODUCT.stock))
  await m.getByLabel('Par (low-stock alert)').fill(String(GM_PRODUCT.par))
  await clickFor(page, m.getByRole('button', { name: 'Save product' }), 'POST', /^\/products$/, { status: 200 })
  await toast(page, `${GM_PRODUCT.name} added`)
  const r = await productBySku(ownerTok, GM_PRODUCT.sku)
  expect(r).toMatchObject({ sale_price: 18, cost_price: 12, on_hand: 30, category: 'Coffee & Tea' })
  w.check()
})

test('purchase prices: only the Owner, the manager and Finance', async () => {
  const { staff } = state()
  const tok = {
    manager: await login(staff.manager), finance: await login(staff.finance),
    warehouse: await login(staff.warehouse), driver: await login(staff.driver),
  }
  for (const k of ['manager', 'finance']) {
    const rows = await list(tok[k], '/products')
    expect(rows.find((p) => p.sku === 'PEJA-50').cost_price, k).toBe(11.2)
  }
  // The warehouse sees the catalog without costs and can't set one.
  const wh = await list(tok.warehouse, '/products')
  expect(wh).toHaveLength(10)
  expect(wh.every((p) => p.cost_price === undefined || p.cost_price === null)).toBe(true)
  const whCost = await api(tok.warehouse, 'POST', '/products', { name: 'X', salePrice: 2, sku: 'WH-1', costPrice: 1 })
  expect(whCost.status).toBe(403)
  const peja = wh.find((p) => p.sku === 'PEJA-50')
  expect((await api(tok.warehouse, 'PATCH', `/products/${peja.id}`, { costPrice: 11.2 })).status).toBe(403) // even unchanged
  expect((await api(tok.warehouse, 'PATCH', `/products/${peja.id}`, { parLevel: 40 })).status).toBe(200)
  // Finance may look but not edit the catalog; drivers don't see it at all.
  expect((await api(tok.finance, 'POST', '/products', { name: 'X', salePrice: 2, sku: 'FI-1' })).status).toBe(403)
  expect((await api(tok.driver, 'GET', '/products')).status).toBe(403)
  expect((await api(tok.driver, 'POST', `/products/${peja.id}/receive`, { qty: 5 })).status).toBe(403)

  const all = await list(ownerTok, '/products')
  save({ products: Object.fromEntries(all.map((p) => [p.sku, { id: p.id, name: p.name, price: p.sale_price, vat: p.vat_rate, cost: p.cost_price, deposit: p.deposit, returnable: !!p.returnable }])) })
})
