// flow/06-shop-orders.spec.js — shops order from their own portal: the catalog
// with their prices and promotion badges, the cart (best price per line, the
// "add N more" nudge, savings), delivery days, notes, the minimum order, stock
// caps, changing a pending order, a retry that must not double an order,
// standing orders placed by the server, and shops never seeing each other.
import { test, expect } from '@playwright/test'
import { api, list, save, state, signIn, nav, watch, backendScript, sql, sql1, toast, toastText } from './lib.js'
import { disc, total } from './data.js'

test.describe.configure({ mode: 'serial' })

const login = async (p, portal = 'client') => (await api(null, 'POST', '/auth/login', { email: p.email, password: p.password, portal })).body.token
const ISO_DAY = (d) => ((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7) + 1
const WD = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** Opens a product from the catalog and adds `qty` with the drawer's stepper. */
async function addToCart(page, name, qty) {
  await page.locator('.cat-card', { hasText: name }).first().click()
  const d = page.locator('.pdrawer')
  await expect(d).toBeVisible()
  for (let i = 1; i < qty; i++) await d.getByRole('button', { name: '+', exact: true }).click()
  await expect(d.locator('.pdrawer-stepper span')).toHaveText(String(qty))
  await d.locator('.pdrawer-foot .btn-accent').click()
  await expect(d).toBeHidden()
}
const cartRow = (page, sku) => page.locator('.cp-cart-row', { hasText: sku })
async function openCart(page) {
  await page.locator('.port-cart-mini').click()
  await expect(page.locator('.cp-cart-pnl')).toBeVisible()
  return page.locator('.cp-cart-pnl')
}
/** Places the order in the open cart; returns the order as the server made it. */
async function placeOrder(page) {
  const [resp] = await Promise.all([
    page.waitForResponse((r) => /\/orders$/.test(r.url()) && r.request().method() === 'POST'),
    page.locator('.cp-cart-foot').getByRole('button', { name: 'Place order' }).click(),
  ])
  const body = await resp.json()
  expect(resp.status(), JSON.stringify(body)).toBe(200)
  await toast(page, `Order ${body.order.code} placed`)
  // The toast lasts a few seconds: keep what it said.
  body.order.toast = await toastText(page, body.order.code)
  await expect(page.locator('.port-hd h1, h1').first()).toContainText('My orders')
  return body.order
}
const orderByCode = async (tok, code) => (await list(tok, '/orders')).find((o) => o.code === code)
const reservedOf = async (tok, sku) => (await list(tok, '/products')).find((p) => p.sku === sku).reserved

let ownerTok
test.beforeAll(async () => { ownerTok = await login(state().owner, 'owner') })

test('Kafe Liria (Gold): its own price, promotions in the cart, a chosen day and a note', async ({ page }) => {
  const w = watch(page)
  const { shopLogins, deliveryDates } = state()
  const me = shopLogins.liria[0]
  await signIn(page, 'client', me.email, me.password)
  await nav(page, 'Catalog')
  await expect(page.locator('.cat-card')).toHaveCount(10)

  // Its agreed price on Peja, struck through catalog price, and the promotion badge.
  const peja = page.locator('.cat-card', { hasText: 'PEJA-50' })
  await expect(peja.locator('.cat-card-price')).toContainText('€16.00')
  await expect(peja.locator('.cat-card-was')).toHaveText('€16.80')
  await expect(peja.locator('.cat-card-price')).toContainText('Your price')
  await expect(peja.locator('.promo-badge')).toHaveText('10+ → −8%')
  // Each card shows its biggest deal: Raki's −20 % is paused, so the whole-catalog 3 %;
  // water gets the Gold deal.
  await expect(page.locator('.cat-card', { hasText: 'RAKI-07' }).locator('.promo-badge')).toHaveText('50+ → −3%')
  await expect(page.locator('.cat-card', { hasText: 'RUG-05' }).locator('.promo-badge')).toHaveText('20+ → −10%')
  // Search ignores accents.
  await page.getByPlaceholder('Search products, SKUs, brands…').fill('uje')
  await expect(page.locator('.cat-card')).toHaveCount(1)
  await page.getByPlaceholder('Search products, SKUs, brands…').fill('')

  // 5 crates at its own price, and the cart nudges towards the promotion.
  await addToCart(page, 'Birra Peja 0.5L × 20', 5)
  let cart = await openCart(page)
  await expect(cartRow(page, 'PEJA-50')).toContainText('€16.00/u')
  await expect(cartRow(page, 'PEJA-50')).toContainText('Your price · you save €4.00')
  await cartRow(page, 'PEJA-50').getByRole('button', { name: 'Add 5 more for −8%' }).click()
  await expect(cartRow(page, 'PEJA-50').locator('.qty span')).toHaveText('10')
  for (let i = 0; i < 2; i++) await cartRow(page, 'PEJA-50').locator('.qty button', { hasText: '+' }).click()
  await expect(cartRow(page, 'PEJA-50')).toContainText('€15.46/u') // 8 % beats its own €16.00
  await cart.locator('.modal-hd .iconbtn').click()

  await addToCart(page, 'Ujë Rugove 0.5L × 12', 20)
  await addToCart(page, 'Raki Rrushi 0.7L', 2)
  cart = await openCart(page)
  await expect(cartRow(page, 'RUG-05')).toContainText('€3.24/u')
  await expect(cartRow(page, 'RAKI-07')).toContainText('€9.90/u')
  const lines = [{ sku: 'PEJA-50', unit: 15.46, qty: 12 }, { sku: 'RUG-05', unit: 3.24, qty: 20 }, { sku: 'RAKI-07', unit: 9.9, qty: 2 }]
  const want = total(lines)
  expect(want).toBe(270.12)
  await expect(cart.locator('.cp-cart-foot')).toContainText('€270.12')
  await expect(cart.locator('.cp-cart-foot')).toContainText('You save €23.28')
  // Over the €30 minimum: no warning.
  await expect(cart.locator('.cp-cart-min')).toHaveCount(0)

  // Delivery: the next delivery days are offered; take the second one.
  const days = cart.locator('.cp-cart-days [role=radio]')
  await expect(days).toHaveCount(Math.min(5, deliveryDates.length))
  await expect(days.nth(0)).toHaveAttribute('aria-checked', 'true')
  await days.nth(1).click()
  await expect(days.nth(1)).toHaveAttribute('aria-checked', 'true')
  await expect(cart.getByText('Orders after 23:30 go one day later')).toBeVisible()
  await cart.getByPlaceholder('Optional — e.g. deliver before 10:00, call on arrival').fill('Ju lutem para orës 10:00')

  const o = await placeOrder(page)
  expect(o).toMatchObject({ stage: 'pending', total: want, delivery_date: deliveryDates[1], notes: 'Ju lutem para orës 10:00', business_name: 'Kafe Liria' })
  expect(o.code).toMatch(/^ORD-\d+$/)
  const byS = Object.fromEntries(o.lines.map((l) => [l.sku, l]))
  expect(byS['PEJA-50']).toMatchObject({ qty: 12, price: 15.46, list_price: 16.8, discount_pct: 8, vat_rate: 18 })
  expect(byS['RUG-05']).toMatchObject({ qty: 20, price: 3.24, list_price: 3.6, discount_pct: 10, vat_rate: 8 })
  expect(byS['RAKI-07']).toMatchObject({ qty: 2, price: 9.9, discount_pct: 0 })
  // VAT inside the prices: 18 % and 8 % lines.
  const vat = Math.round((12 * 15.46 * 18 / 118 + 20 * 3.24 * 8 / 108 + 2 * 9.9 * 18 / 118) * 100) / 100
  expect(Math.abs(o.vat_total - vat)).toBeLessThanOrEqual(0.02)
  expect(Math.abs(o.subtotal + o.vat_total - o.total)).toBeLessThanOrEqual(0.01)
  // Stock is held for it.
  expect(await reservedOf(ownerTok, 'PEJA-50')).toBe(12)
  expect(await reservedOf(ownerTok, 'RUG-05')).toBe(20)
  // It is in My orders, waiting for approval.
  await expect(page.locator('tr', { hasText: o.code }).filter({ visible: true })).toContainText(/Pending|Awaiting/)
  save({ orders: { ...(state().orders || {}), o1: { code: o.code, id: o.id, total: o.total, shop: 'liria' } } })
  w.check()
})

test('a second Kafe Liria login orders, then changes the order before approval', async ({ page }) => {
  const w = watch(page)
  page.on('dialog', (d) => d.accept())
  const { shopLogins, orders } = state()
  const me = shopLogins.liria[1]
  await signIn(page, 'client', me.email, me.password)
  await nav(page, 'Catalog')
  await addToCart(page, 'Birra Peja 0.5L × 20', 5)
  await addToCart(page, 'Birra Peja fuçi 30L', 1)
  const cart = await openCart(page)
  await expect(cart.locator('.cp-cart-foot')).toContainText('€145.00')
  const o = await placeOrder(page)
  expect(o.total).toBe(145)

  // The shop's orders, from either login.
  await nav(page, 'My orders')
  await expect(page.getByText(orders.o1.code).filter({ visible: true }).first()).toBeVisible()
  await expect(page.getByText(o.code).filter({ visible: true }).first()).toBeVisible()

  // Change order: two kegs instead of one.
  await page.locator('tr', { hasText: o.code }).filter({ visible: true }).getByRole('button', { name: 'Details' }).click()
  await page.locator('.od-drawer').getByRole('button', { name: 'Change order' }).click()
  const m = page.locator('.modal-bg .modal').last()
  await expect(m.locator('.modal-hd')).toContainText(`Change order ${o.code}`)
  // A shop can't paste messages; it edits the lines.
  await expect(m.getByLabel('Paste the message')).toHaveCount(0)
  const kegLine = m.locator('.nord-line').filter({ has: page.locator('option:checked', { hasText: 'Birra Peja fuçi 30L' }) })
  await kegLine.getByLabel('Quantity').fill('2')
  await expect(m.locator('.nord-foot')).toContainText('€210.00')
  const [resp] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/orders/') && r.request().method() === 'PATCH'),
    m.getByRole('button', { name: 'Save changes' }).click(),
  ])
  expect(resp.status()).toBe(200)
  const changed = await orderByCode(ownerTok, o.code)
  expect(changed.total).toBe(210)
  expect(changed.lines.find((l) => l.sku === 'PEJA-KEG').qty).toBe(2)
  // The reservation moved by the difference only.
  expect(await reservedOf(ownerTok, 'PEJA-KEG')).toBe(2)
  expect(await reservedOf(ownerTok, 'PEJA-50')).toBe(17)
  // The change is on the order's timeline.
  const ev = sql1("SELECT COUNT(*) n FROM order_events WHERE order_id = ? AND kind = 'edited'", o.id)
  expect(ev.n).toBe(1)
  save({ orders: { ...state().orders, o2: { code: o.code, id: o.id, total: 210, shop: 'liria' } } })
  w.check()
})

test('Restorant Te Ura (Silver, 5 % off): the better of promotion and shop price, plus a standing order', async ({ page }) => {
  const w = watch(page)
  const { shopLogins, deliveryDates } = state()
  const me = shopLogins.teura[0]
  await signIn(page, 'client', me.email, me.password)
  await nav(page, 'Catalog')
  // Its 5 % shows on every card as its price.
  await expect(page.locator('.cat-card', { hasText: 'FRU-1L' }).locator('.cat-card-price')).toContainText(`€${disc(7.2, 5).toFixed(2)}`)
  await addToCart(page, 'Birra Peja 0.5L × 20', 10)
  await addToCart(page, 'Ujë Rugove 0.5L × 12', 20)
  await addToCart(page, 'Verë Stone Castle e kuqe 0.75L', 6)
  const cart = await openCart(page)
  const lines = [
    { sku: 'PEJA-50', unit: 15.46, qty: 10 },          // the 8 % promotion beats its 5 %
    { sku: 'RUG-05', unit: disc(3.6, 5), qty: 20 },    // the water deal is Gold only: its 5 %
    { sku: 'SC-RED', unit: disc(7.5, 5), qty: 6 },
  ]
  for (const l of lines) await expect(cartRow(page, l.sku)).toContainText(`€${l.unit.toFixed(2)}/u`)
  await expect(cart.locator('.cp-cart-foot')).toContainText(`€${total(lines).toFixed(2)}`)

  // Repeat on the next delivery day's weekday: a standing order is saved with it.
  const nextIso = ISO_DAY(deliveryDates[0])
  await cart.getByRole('group', { name: 'Repeat every' }).getByRole('button', { name: WD[nextIso], exact: true }).click()
  await expect(cart.getByText('A new order is placed for each of these delivery days')).toBeVisible()
  const o = await placeOrder(page)
  expect(o.total).toBe(total(lines))
  expect(o.delivery_date).toBe(deliveryDates[0])
  expect(o.toast).toContain(`repeats every ${WD[nextIso]}`)

  const tok = await login(me)
  const so = await list(tok, '/standing-orders')
  expect(so).toHaveLength(1)
  expect(so[0]).toMatchObject({ days: [nextIso], active: true })
  expect(so[0].lines.map((l) => l.qty).sort((a, b) => a - b)).toEqual([6, 10, 20])
  // My orders lists it at the top.
  await nav(page, 'My orders')
  await expect(page.locator('.standing-row')).toContainText(`Every ${WD[nextIso]}`)
  save({ orders: { ...state().orders, o3: { code: o.code, id: o.id, total: o.total, shop: 'teura' } }, standing: { teura: so[0].id } })
  w.check()
})

test('Market Fresku: the minimum order, stock caps, then a big order', async ({ page }) => {
  const w = watch(page)
  const { shopLogins, deliveryDates, shops, products } = state()
  const me = shopLogins.fresku[0]
  await signIn(page, 'client', me.email, me.password)
  await nav(page, 'Catalog')

  // €7.20 is under the €30 minimum: the cart says how much is missing and won't send.
  await addToCart(page, 'Ujë Rugove 0.5L × 12', 2)
  let cart = await openCart(page)
  await expect(cart.locator('.cp-cart-min')).toContainText('Add €22.80 more to reach the €30.00 minimum order')
  await expect(cart.getByRole('button', { name: 'Place order' })).toBeDisabled()
  // The server refuses it too, and a day that isn't a delivery day.
  const tok = await login(me)
  const below = await api(tok, 'POST', '/orders', { businessId: shops.fresku.id, lines: [{ productId: products['RUG-05'].id, qty: 2 }], deliveryDate: deliveryDates[0] })
  expect(below.status).toBe(422)
  expect(below.body.error.code).toBe('BELOW_MINIMUM')
  const tuesday = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)).find((d) => ISO_DAY(d) === 2)
  const badDay = await api(tok, 'POST', '/orders', { businessId: shops.fresku.id, lines: [{ productId: products['COCA-33'].id, qty: 5 }], deliveryDate: tuesday })
  expect(badDay.status).toBe(422)
  expect(badDay.body.error.code).toBe('DELIVERY_DATE')
  // More than is free in stock: refused, nothing reserved.
  const short = await api(tok, 'POST', '/orders', { businessId: shops.fresku.id, lines: [{ productId: products['PEJA-KEG'].id, qty: 19 }], deliveryDate: deliveryDates[0] })
  expect(short.status).toBe(409)
  expect(short.body.error.code).toBe('STOCK_SHORTAGE')
  expect(await reservedOf(ownerTok, 'PEJA-KEG')).toBe(2)

  // Remove the water, take 50 Coca-Cola (the 3 % whole-catalog deal) and 2 Fanta.
  for (let i = 0; i < 2; i++) await cartRow(page, 'RUG-05').locator('.qty button', { hasText: '−' }).click()
  await expect(cartRow(page, 'RUG-05')).toHaveCount(0)
  await cart.locator('.modal-hd .iconbtn').click()
  await addToCart(page, 'Coca-Cola 0.33L × 24', 50)
  await addToCart(page, 'Fanta Portokall 0.33L × 24', 2)
  // The drawer can't put more in the cart than is free: 18 kegs left, 25 asked.
  await addToCart(page, 'Birra Peja fuçi 30L', 25)
  cart = await openCart(page)
  await expect(cartRow(page, 'PEJA-KEG').locator('.qty span')).toHaveText('18')
  for (let i = 0; i < 18; i++) await cartRow(page, 'PEJA-KEG').locator('.qty button', { hasText: '−' }).click()
  const lines = [{ sku: 'COCA-33', unit: disc(13.2, 3), qty: 50 }, { sku: 'FANTA-33', unit: 12.6, qty: 2 }]
  await expect(cartRow(page, 'COCA-33')).toContainText(`€${disc(13.2, 3).toFixed(2)}/u`)
  await expect(cart.locator('.cp-cart-foot')).toContainText(`€${total(lines).toFixed(2)}`)
  const o = await placeOrder(page)
  expect(o.total).toBe(total(lines))
  save({ orders: { ...state().orders, o4: { code: o.code, id: o.id, total: o.total, shop: 'fresku' } } })
  w.check()
})

test('a retried checkout (same Idempotency-Key) makes one order', async () => {
  const { shopLogins, shops, products, deliveryDates } = state()
  const tok = await login(shopLogins.teura[0])
  const body = { businessId: shops.teura.id, lines: [{ productId: products['RAKI-07'].id, qty: 4 }], deliveryDate: deliveryDates[0], notes: 'Për banakun' }
  const key = 'flow-retry-' + Date.now()
  const a = await api(tok, 'POST', '/orders', body, { 'idempotency-key': key })
  const b = await api(tok, 'POST', '/orders', body, { 'idempotency-key': key })
  expect(a.status).toBe(200)
  expect(b.status).toBe(200)
  expect(b.body.order.code).toBe(a.body.order.code)
  expect(sql1('SELECT COUNT(*) n FROM orders WHERE code = ?', a.body.order.code).n).toBe(1)
  expect(a.body.order.total).toBe(Math.round(disc(9.9, 5) * 4 * 100) / 100)
  // This one the manager will cancel.
  save({ orders: { ...state().orders, o9: { code: a.body.order.code, id: a.body.order.id, total: a.body.order.total, shop: 'teura' } } })
})

test('standing orders: the server places the next delivery day once; pause, resume, stop', async ({ page }) => {
  const w = watch(page)
  page.on('dialog', (d) => d.accept())
  const { shopLogins, standing, deliveryDates, shops, products } = state()
  // The run the server does every 5 minutes, now, against the same database.
  const run = () => backendScript('--input-type=module', ['-e', "const m = await import('./src/routes/standing.ts'); console.log(JSON.stringify(m.runStandingOrders(new Date())))"])
  const first = JSON.parse(run().trim().split('\n').pop())
  const mine = first.find((d) => d.standingOrderId === standing.teura)
  // The API's own timer may have run it already; either way there is exactly one.
  const runs = sql('SELECT delivery_date, status, order_id FROM standing_order_runs WHERE standing_order_id = ?', standing.teura)
  expect(runs).toHaveLength(1)
  expect(runs[0]).toMatchObject({ delivery_date: deliveryDates[0], status: 'placed' })
  if (mine) expect(mine.status).toBe('placed')
  JSON.parse(run().trim().split('\n').pop())
  expect(sql('SELECT 1 FROM standing_order_runs WHERE standing_order_id = ?', standing.teura)).toHaveLength(1)
  const placed = sql1('SELECT code, stage, delivery_date, total FROM orders WHERE id = ?', runs[0].order_id)
  expect(placed).toMatchObject({ stage: 'pending', delivery_date: deliveryDates[0] })

  // The shop pauses and resumes it, and stops a second one.
  const tok = await login(shopLogins.teura[0])
  const other = deliveryDates.map(ISO_DAY).find((d) => d !== ISO_DAY(deliveryDates[0]))
  const second = await api(tok, 'POST', '/standing-orders', { days: [other], lines: [{ productId: products['FRU-1L'].id, qty: 6 }] })
  expect(second.status).toBe(200)
  // Days must be delivery days: Sunday is refused.
  expect((await api(tok, 'POST', '/standing-orders', { days: [7], lines: [{ productId: products['FRU-1L'].id, qty: 6 }] })).status).toBe(400)
  await signIn(page, 'client', shopLogins.teura[0].email, shopLogins.teura[0].password)
  await nav(page, 'My orders')
  const rows = page.locator('.standing-row')
  await expect(rows).toHaveCount(2)
  const firstRow = rows.filter({ hasText: `Every ${WD[ISO_DAY(deliveryDates[0])]}` })
  await firstRow.getByRole('button', { name: 'Pause' }).click()
  await expect(firstRow).toHaveClass(/paused/)
  expect((await list(tok, '/standing-orders')).find((s) => s.id === standing.teura).active).toBe(false)
  await firstRow.getByRole('button', { name: 'Resume' }).click()
  await expect(firstRow).not.toHaveClass(/paused/)
  await rows.filter({ hasText: `Every ${WD[other]}` }).getByRole('button', { name: 'Stop' }).click()
  await expect(rows).toHaveCount(1)
  expect((await list(tok, '/standing-orders')).map((s) => s.id)).toEqual([standing.teura])
  // Staff see it too, per shop.
  expect((await list(ownerTok, `/standing-orders?businessId=${shops.teura.id}`)).map((s) => s.id)).toEqual([standing.teura])
  save({ orders: { ...state().orders, o10: { code: placed.code, id: runs[0].order_id, total: placed.total, shop: 'teura', standing: true } } })
  w.check()
})

test('a shop sees only its own orders', async () => {
  const { shopLogins, orders } = state()
  const liria = await login(shopLogins.liria[0])
  const teura = await login(shopLogins.teura[0])
  const mineL = (await list(liria, '/orders')).map((o) => o.code).sort()
  expect(mineL).toEqual([orders.o1.code, orders.o2.code].sort())
  const mineT = (await list(teura, '/orders')).map((o) => o.code)
  expect(mineT).not.toContain(orders.o1.code)
  // Another shop's order: 404 to read, change or cancel.
  expect((await api(liria, 'GET', `/orders/${orders.o3.id}`)).status).toBe(404)
  expect((await api(liria, 'PATCH', `/orders/${orders.o3.id}`, { notes: 'x' })).status).toBe(404)
  expect((await api(liria, 'POST', `/orders/${orders.o3.id}/cancel`)).status).toBe(403)
  // A shop can't order for another shop: the order is always its own.
  const { shops, products, deliveryDates } = state()
  const forOther = await api(liria, 'POST', '/orders', { businessId: shops.teura.id, lines: [{ productId: products['COCA-33'].id, qty: 5 }], deliveryDate: deliveryDates[0] })
  expect(forOther.status).toBe(200)
  expect(forOther.body.order.business_id).toBe(shops.liria.id)
  // The Owner cancels that one; its stock is released.
  const before = await reservedOf(ownerTok, 'COCA-33')
  expect((await api(ownerTok, 'POST', `/orders/${forOther.body.order.id}/cancel`, { reason: 'Porosi provë' })).status).toBe(200)
  expect(await reservedOf(ownerTok, 'COCA-33')).toBe(before - 5)
  expect((await orderByCode(ownerTok, forOther.body.order.code)).stage).toBe('cancelled')
  // Nor approve its own.
  expect((await api(liria, 'POST', `/orders/${orders.o1.id}/approve`)).status).toBe(403)
})
