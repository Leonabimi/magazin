// flow/19-corners.spec.js — the rest of what a person can run into, found by
// measuring the run's code coverage (npm run flow:coverage): a session ended
// while the app was closed, the Owner's weekly recap, activity feed and
// assistant, the appearance tweaks, moving several orders at once, a checkout
// the server refuses (minimum raised, stock gone), the offline banner and a
// delivery the server refused after it was confirmed offline, the catalog's
// filters, the app with no server at all (demo data), the 60-second tour, and
// the server's backup and a standing order skipped for want of stock.
import { test, expect, api, list, state, signIn, nav, watch, toast, modal, sql, sql1, backendScript, openLogin } from './lib.js'
import { existsSync, mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test.describe.configure({ mode: 'serial' })

const login = async (p, portal = 'staff') => (await api(null, 'POST', '/auth/login', { email: p.email, password: p.password, portal })).body.token
let ownerTok
test.beforeAll(async () => { ownerTok = await login(state().owner, 'owner') })
const place = async (shopLogin, lines) => {
  const { deliveryDates } = state()
  const t = await login(shopLogin, 'client')
  const r = await api(t, 'POST', '/orders', { lines, deliveryDate: deliveryDates[0] })
  expect(r.status, JSON.stringify(r.body)).toBe(200)
  return r.body.order
}

test('a session ended elsewhere: opening the app again goes to the sign-in screen', async ({ page }) => {
  const w = watch(page, { allow4xx: ['/me', '/orders', '/pulse'] })
  const { staff } = state()
  await signIn(page, 'staff', staff.manager.email, staff.manager.password)
  // A password reset by the Owner ends every session of that person.
  const member = (await list(ownerTok, '/team')).find((m) => m.email === staff.manager.email)
  const reset = await api(ownerTok, 'POST', `/members/${member.id}/reset-password`)
  expect(reset.status).toBe(200)
  await page.reload()
  await expect(page.locator('.portal-card').first()).toBeVisible({ timeout: 20_000 })
  // Back to the usual password.
  const t = await login({ email: staff.manager.email, password: reset.body.tempPassword })
  expect((await api(t, 'POST', '/auth/password', { currentPassword: reset.body.tempPassword, newPassword: staff.manager.password })).status).toBe(200)
  w.check()
})

test('the Owner’s weekly recap, activity feed and assistant', async ({ page }) => {
  const w = watch(page)
  const { owner } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await page.getByRole('button', { name: 'Weekly recap' }).click()
  const recap = modal(page)
  await expect(recap.locator('.modal-hd')).toContainText('Weekly recap')
  const orders = (await list(ownerTok, '/orders')).filter((o) => o.stage !== 'cancelled')
  await expect(recap.locator('.recap-kpi', { hasText: 'Orders (7d)' })).toContainText(String(orders.length))
  await recap.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('button', { name: 'Activity feed' }).click()
  const feed = page.locator('.drw-card')
  await expect(feed.getByRole('heading', { name: 'Activity feed' })).toBeVisible()
  await expect(feed).toContainText(/delivered|approved|invoice/i)
  await feed.locator('.drw-hd .iconbtn').click()
  await expect(feed).toHaveCount(0)

  // The assistant: with no AI service connected it says so; when the service fails
  // it still says what to do first.
  await page.locator('.ai-fab').click()
  await expect(page.locator('.ai-pnl')).toContainText('Magazin AI')
  await page.locator('.ai-q').first().click()
  await expect(page.locator('.ai-msg.bot').last()).toContainText('connect a real LLM endpoint')
  await page.evaluate(() => { window.claude = { complete: () => Promise.reject(new Error('offline')) } })
  await page.getByPlaceholder('Ask Magazin AI…').fill('What roles do I need on day one?')
  await page.locator('.ai-ipt button[type=submit]').click()
  await expect(page.locator('.ai-msg.bot').last()).toContainText('Add a business under Businesses')
  await expect(page.locator('.ai-msg.user')).toHaveCount(2)
  await page.locator('.ai-pnl .ai-hd .iconbtn').click()
  await expect(page.locator('.ai-pnl')).toHaveCount(0)
  w.check()
})

/** The tweaks panel opens when the design host asks (window message). */
async function openTweaks(page) {
  await page.evaluate(() => window.postMessage({ type: '__activate_edit_mode' }, '*'))
  await expect(page.locator('.twk-panel, [class*=twk]').first()).toBeVisible()
}

test('appearance tweaks: dark mode, density, accent, sidebar, the assistant switch', async ({ page }) => {
  const w = watch(page)
  const { owner, staff, shopLogins } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await openTweaks(page)
  const html = page.locator('html')
  await page.getByRole('switch', { name: /Dark mode/ }).click()
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('radio', { name: 'comfy' }).click()
  await expect(html).toHaveAttribute('data-density', 'comfy')
  await page.locator('.twk-chip').nth(2).click()
  await page.getByRole('radio', { name: 'narrow' }).click()
  await expect(page.locator('.shell')).toHaveAttribute('data-sidebar', 'narrow')
  await page.getByRole('switch', { name: /AI assistant/ }).click()
  await expect(page.locator('.ai-fab')).toHaveCount(0)
  // Back to how it was; the panel closes.
  await page.getByRole('switch', { name: /Dark mode/ }).click()
  await page.getByRole('radio', { name: 'regular' }).click()
  await page.getByRole('radio', { name: 'wide' }).click()
  await page.getByRole('switch', { name: /AI assistant/ }).click()
  await expect(html).toHaveAttribute('data-theme', 'light')
  await page.getByRole('button', { name: 'Close tweaks' }).click()
  // Staff and shops have the panel too, with Sign out.
  for (const [door, who] of [['staff', staff.finance], ['client', shopLogins.liria[0]]]) {
    await signIn(page, door, who.email, who.password)
    await openTweaks(page)
    await page.locator('.twk-btn', { hasText: 'Sign out' }).click()
    await expect(page.locator('.portal-card').first()).toBeVisible()
  }
  // And the sign-in screen.
  await openLogin(page)
  await openTweaks(page)
  await page.getByRole('switch', { name: /Dark mode/ }).click()
  await expect(html).toHaveAttribute('data-theme', 'dark')
  await page.getByRole('switch', { name: /Dark mode/ }).click()
  w.check()
})

test('the Owner moves several orders on at once; closed ones are skipped', async ({ page }) => {
  const w = watch(page)
  const { owner, shopLogins, products } = state()
  const a = await place(shopLogins.liria[0], [{ productId: products['COCA-33'].id, qty: 3 }])
  const b = await place(shopLogins.fresku[0], [{ productId: products['FANTA-33'].id, qty: 3 }])
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Orders')
  await page.getByRole('group', { name: 'Order views' }).getByRole('button', { name: /Awaiting approval/ }).click()
  for (const o of [a, b]) await page.getByRole('checkbox', { name: `Select ${o.code}` }).filter({ visible: true }).check()
  await page.getByRole('button', { name: 'Move to next step' }).click()
  await toast(page, '2 orders moved on')
  await expect.poll(async () => (await list(ownerTok, '/orders')).filter((o) => [a.id, b.id].includes(o.id)).map((o) => o.stage).join()).toBe('approved,approved')
  // A search with no result offers to clear the filters.
  await page.getByRole('textbox', { name: 'Search order, business or city' }).fill('nothing-like-this')
  await expect(page.getByText('No orders match.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.getByText('No orders match.')).toHaveCount(0)
  // One moved on from its row.
  await page.locator('tr', { hasText: a.code }).filter({ visible: true }).getByRole('button', { name: 'Generate invoice' }).click()
  await toast(page, `${a.code} moved to the next step`)
  // Tidy up: both cancelled (the invoice with a credit note).
  for (const o of [a, b]) expect((await api(ownerTok, 'POST', `/orders/${o.id}/cancel`, { reason: 'provë' })).status).toBe(200)
  w.check()
})

test('a checkout the server refuses: the minimum raised meanwhile, then stock gone', async ({ page }) => {
  const w = watch(page, { allow4xx: ['/orders'] })
  const { shopLogins, shops, products } = state()
  const me = shopLogins.fresku[0]
  await signIn(page, 'client', me.email, me.password)
  await nav(page, 'Catalog')
  const coca = page.locator('.cat-card', { hasText: 'COCA-33' })
  await coca.getByRole('button', { name: 'Add to cart' }).click()
  for (let i = 0; i < 2; i++) await coca.locator('.cat-stepper button', { hasText: '+' }).click()
  await page.locator('.port-cart-mini').click()
  const cart = page.locator('.cp-cart-pnl')
  await expect(cart.locator('.cp-cart-min')).toHaveCount(0)
  // The supplier raises the minimum while the cart is open.
  expect((await api(ownerTok, 'PATCH', '/workspace', { minOrder: 100 })).status).toBe(200)
  await cart.getByRole('button', { name: 'Place order' }).click()
  await expect(page.locator('.cp-toast')).toContainText("This order is below the supplier's minimum.")
  await expect(cart.locator('.cp-cart-min')).toContainText('€100.00 minimum order')
  expect((await api(ownerTok, 'PATCH', '/workspace', { minOrder: state().company.minOrder })).status).toBe(200)

  // Kegs: the shop takes all that is free; the office sells five of them first.
  await cart.locator('.modal-hd .iconbtn').click()
  await page.reload()
  await nav(page, 'Catalog')
  const keg = (await list(ownerTok, '/products')).find((p) => p.sku === 'PEJA-KEG')
  const free = keg.on_hand - keg.reserved
  await page.locator('.cat-card', { hasText: 'PEJA-KEG' }).click()
  const d = page.locator('.pdrawer')
  for (let i = 1; i < free; i++) await d.getByRole('button', { name: '+', exact: true }).click()
  await d.locator('.pdrawer-foot .btn-accent').click()
  const other = await api(ownerTok, 'POST', '/orders', { businessId: shops.agim.id, lines: [{ productId: products['PEJA-KEG'].id, qty: 5 }], channel: 'Phone' })
  expect(other.status).toBe(200)
  await page.locator('.port-cart-mini').click()
  await cart.getByRole('button', { name: 'Place order' }).click()
  await expect(page.locator('.cp-toast')).toContainText('Some items are out of stock — adjust your cart.')
  expect((await api(ownerTok, 'POST', `/orders/${other.body.order.id}/cancel`, { reason: 'provë' })).status).toBe(200)
  w.check()
})

test('no signal: the banner says so; a delivery refused after it was confirmed offline is kept, with its cash', async ({ page, context }) => {
  const w = watch(page, { allow4xx: [/\/deliver$/] })
  const { staff, shopLogins, products } = state()
  // A Prishtinë order, ready for Kujtim.
  const o = await place(shopLogins.liria[0], [{ productId: products['RUG-05'].id, qty: 10 }])
  for (const [who, step] of [[staff.manager, 'approve'], [staff.finance, 'invoice'], [staff.warehouse, 'pick']]) {
    expect((await api(await login(who), 'POST', `/orders/${o.id}/${step}`)).status).toBe(200)
  }
  await signIn(page, 'staff', staff.driver.email, staff.driver.password)
  await page.locator('tr.emp-row', { hasText: o.code }).filter({ visible: true }).click()
  await page.locator('.od-drawer .od-tabs button', { hasText: 'Proof' }).click()
  await page.locator('.od-drawer').getByLabel('Cash received (€)').fill('10')
  await context.setOffline(true)
  await expect(page.locator('.offline-banner')).toContainText('Offline')
  await page.locator('.od-drawer').getByRole('button', { name: 'Confirm delivery' }).click()
  await expect(page.locator('.offline-banner')).toContainText('1 delivery waiting to sync')
  // Meanwhile the office gives the stop to Valon, who delivers it.
  const valon = (await list(ownerTok, '/team')).find((m) => m.email === staff.driver2.email).user_id
  expect((await api(ownerTok, 'POST', `/orders/${o.id}/assign-driver`, { driverUserId: valon })).status).toBe(200)
  expect((await api(await login(staff.driver2), 'POST', `/orders/${o.id}/deliver`, { signedByName: 'Liridon' })).status).toBe(200)
  // Kujtim's phone is back: the server refuses his delivery; the app keeps it, with the cash to hand over.
  await context.setOffline(false)
  await page.evaluate(() => window.dispatchEvent(new Event('online')))
  const banner = page.locator('button.offline-banner.is-danger')
  await expect(banner).toContainText("1 delivery couldn't be sent", { timeout: 45_000 })
  await banner.click()
  const m = modal(page)
  await expect(m.locator('.modal-hd')).toContainText("Deliveries that couldn't be sent")
  await expect(m).toContainText(o.code)
  await expect(m).toContainText('€10.00')
  await m.getByRole('button', { name: 'Done' }).click()
  await expect(page.locator('button.offline-banner.is-danger')).toHaveCount(0)
  // Nothing of it was booked: no cash payment on that order.
  expect(sql1('SELECT COUNT(*) n FROM payments WHERE order_id = ? AND undone_at IS NULL', o.id).n).toBe(0)
  w.check()
})

test('the catalog’s filters: stock, time and sort', async ({ page }) => {
  const w = watch(page)
  const { owner } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Products')
  const tiles = page.locator('.prod-tile')
  const status = page.getByRole('group', { name: 'Stock status' })
  await status.getByRole('button', { name: /^Out/ }).click()
  await expect(tiles).toHaveCount(0)
  await expect(page.getByText('No products match these filters.')).toBeVisible()
  await page.getByRole('button', { name: 'Clear filters' }).first().click()
  await expect(tiles).toHaveCount(10)
  await page.getByRole('combobox', { name: 'Time' }).selectOption({ label: 'Added in 30 days' })
  await expect(tiles).toHaveCount(10)
  await page.getByRole('combobox', { name: 'Time' }).selectOption({ label: 'Updated in 7 days' })
  await page.getByRole('combobox', { name: 'Time' }).selectOption({ label: 'Any time' })
  for (const s of ['Price: high to low', 'Price: low to high', 'Stock vs par: lowest', 'Newest first', 'Name A–Z']) {
    await page.locator('select').filter({ has: page.locator('option', { hasText: 'Price: high to low' }) }).selectOption({ label: s })
  }
  const first = await tiles.first().locator('.prod-name').innerText()
  expect(first).toMatch(/^Birra Peja 0\.5L/)
  w.check()
})

test('with no server at all: the sample workspace works on the device (demo data)', async ({ page }) => {
  const w = watch(page)
  // The API can't be reached: every call fails as it would with no network.
  await page.route('http://localhost:3101/**', (r) => r.abort('internetdisconnected'))
  page.on('dialog', (d) => d.accept())
  await openLogin(page)
  await page.locator('.portal-card', { hasText: 'Owner' }).click()
  await page.locator('.login-tabs button', { hasText: 'Sign in' }).click()
  await page.locator('.login-acct').first().click()
  await expect(page.locator('.sb-item').first()).toBeVisible({ timeout: 20_000 })
  await expect(page.getByText('My Distribution Co.').first()).toBeVisible()
  // Products: add one, remove it, put it back with Undo, rename a category.
  await nav(page, 'Products')
  await expect(page.locator('.prod-tile').first()).toBeVisible()   // the screen loads lazily
  const before = await page.locator('.prod-tile').count()
  expect(before).toBeGreaterThan(10)
  await page.getByRole('button', { name: 'Add product' }).click()
  const m = modal(page)
  await m.getByLabel('Product name *').fill('Produkt demo')
  await m.getByLabel('Sale price incl. VAT (€) *').fill('4')
  await m.getByRole('button', { name: 'Save product' }).click()
  await expect(page.locator('.prod-tile')).toHaveCount(before + 1)
  await page.getByRole('button', { name: 'Remove Produkt demo', exact: true }).click()
  await page.locator('.prod-tile', { hasText: 'Produkt demo' }).getByRole('button', { name: 'Remove' }).click()
  await expect(page.locator('.prod-tile')).toHaveCount(before)
  await page.locator('.toast', { hasText: 'Produkt demo removed' }).getByRole('button', { name: /Undo/ }).click()
  await expect(page.locator('.prod-tile')).toHaveCount(before + 1)
  await page.getByRole('button', { name: 'Categories' }).click()
  const cats = modal(page)
  const firstCat = cats.locator('input').first()
  await firstCat.fill('Kategori demo')
  await cats.getByRole('button', { name: 'Save' }).click()
  await expect(page.locator('.prod-tile').first()).toBeVisible()
  // Orders move on and are cancelled on the device.
  await nav(page, 'Orders')
  await page.getByRole('group', { name: 'Order views' }).getByRole('button', { name: /Awaiting approval/ }).click()
  const row = page.locator('tr.emp-row').filter({ visible: true }).first()
  await row.getByRole('button', { name: 'Approve' }).click()
  await page.getByRole('group', { name: 'Order views' }).getByRole('button', { name: /^All/ }).click()
  await page.locator('tr.emp-row').filter({ visible: true }).filter({ hasText: /Approved|Pending/ }).first().click()
  await page.locator('.od-drawer').getByRole('button', { name: 'Cancel order' }).click()
  await expect(page.locator('.od-drawer')).toHaveCount(0)
  // The team, a business.
  await nav(page, 'Team')
  await page.getByRole('button', { name: /Invite (first )?employee/ }).first().click()
  const t = modal(page)
  await t.getByLabel('Full name').fill('Demo Person')
  await t.getByLabel('Work email').fill('demo.person@example.com')
  await t.getByRole('button', { name: 'Send invite' }).click()
  await expect(page.locator('.emp-card', { hasText: 'Demo Person' })).toBeVisible()
  await nav(page, 'Businesses')
  await page.getByRole('button', { name: /Add (first )?business/ }).first().click()
  const b = modal(page)
  await b.getByLabel('Business name *').fill('Biznes demo')
  await b.getByLabel('City *').fill('Ferizaj')
  await b.getByRole('button', { name: 'Add business' }).click()
  await expect(page.locator('.biz-card', { hasText: 'Biznes demo' })).toBeVisible()
  w.check()
})

test('the 60-second tour from the sign-in screen: play, pause, steps, keys, out', async ({ page }) => {
  const w = watch(page)
  await page.route('http://localhost:3101/**', (r) => r.abort('internetdisconnected'))
  await openLogin(page)
  await page.locator('.login-demo-btn').click()
  const cap = page.locator('.tour-cap')
  await expect(cap).toContainText('Welcome to Magazin', { timeout: 20_000 })
  await expect(cap.locator('.tour-count')).toContainText('Product tour · 1 of')
  await cap.getByRole('button', { name: 'Pause' }).click()
  await cap.getByRole('button', { name: 'Next' }).click()
  await expect(cap).toContainText('One command center')
  await page.keyboard.press('ArrowRight')
  await expect(cap).toContainText('The shops you supply')
  await page.keyboard.press('ArrowLeft')
  await expect(cap).toContainText('One command center')
  await cap.getByRole('button', { name: 'Previous' }).click()
  await cap.getByRole('button', { name: /^Step 10:/ }).click()
  await expect(cap).toContainText("That's Magazin.")
  await cap.getByRole('button', { name: 'Watch again' }).click()
  await expect(cap).toContainText('Welcome to Magazin')
  await page.locator('.tour-scrim').click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('Escape')
  await expect(cap).toHaveCount(0)
  w.check()
})

test('the server: a backup copy, and a standing order skipped when nothing is in stock', async () => {
  const { deliveryDates } = state()
  // A consistent copy of the database (backup.ts), as the daily timer makes.
  const dir = mkdtempSync(join(tmpdir(), 'magazin-backup-'))
  backendScript('src/backup.ts', [], { BACKUP_DIR: dir })
  const files = readdirSync(dir).filter((f) => /^magazin-.*\.db$/.test(f))
  expect(files).toHaveLength(1)
  expect(existsSync(join(dir, files[0]))).toBe(true)

  // A standing order for something out of stock: the day is skipped, with a warning in the feed.
  // (A shop "on hold" is skipped too, but nothing in the app can put a shop on hold: FINDINGS.)
  const ISO = (d) => ((new Date(d + 'T12:00:00Z').getUTCDay() + 6) % 7) + 1
  const none = await api(ownerTok, 'POST', '/products', { name: 'Lëng sezonal (mbaroi)', sku: 'SEZ-0', salePrice: 5, category: 'Juice', openingStock: 0 })
  expect(none.status).toBe(200)
  const shopTok = await login(state().shopLogins.fresku[0], 'client')
  const so = await api(shopTok, 'POST', '/standing-orders', { days: [ISO(deliveryDates[0])], lines: [{ productId: none.body.product.id, qty: 5 }] })
  expect(so.status).toBe(200)
  const soId = so.body.standingOrder?.id ?? so.body.id
  backendScript('--input-type=module', ['-e', "const m = await import('./src/routes/standing.ts'); m.runStandingOrders(new Date())"])
  const run = sql1('SELECT status, order_id FROM standing_order_runs WHERE standing_order_id = ?', soId)
  expect(run).toMatchObject({ status: 'skipped', order_id: null })
  expect(sql("SELECT 1 FROM activity_log WHERE workspace_id = ? AND kind = 'standing.skipped'", state().owner.workspaceId).length).toBeGreaterThan(0)
  // Tidy up.
  expect((await api(shopTok, 'DELETE', `/standing-orders/${soId}`)).status).toBe(200)
  expect((await api(ownerTok, 'DELETE', `/products/${none.body.product.id}`)).status).toBe(200)
})
