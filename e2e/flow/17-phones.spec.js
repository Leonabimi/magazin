// flow/17-phones.spec.js — on a phone, where shops and drivers really work:
// the shop orders through the bottom tab bar and the cart button in the top
// bar; the order goes through the office; the driver opens the stop from an
// order card and confirms it with the cash; the Owner finds it from the menu
// drawer. Touch, 390 × 844 (an iPhone 15), the phone layout (< 640 px).
import { test, expect } from '@playwright/test'
import { api, list, save, state, watch, openLogin, money, signIn, toast, recordToasts } from './lib.js'
import { disc } from './data.js'

test.describe.configure({ mode: 'serial' })
test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 })

const login = async (p, portal = 'staff') => (await api(null, 'POST', '/auth/login', { email: p.email, password: p.password, portal })).body.token
const tab = (page, label) => page.locator('.tabbar .tab', { hasText: label })

async function signInPhone(page, door, email, password) {
  await recordToasts(page)
  await openLogin(page)
  await page.locator('.portal-card', { hasText: door }).tap()
  if (door === 'Owner') await page.locator('.login-tabs button', { hasText: 'Sign in' }).tap()
  const f = page.locator('form.login-form')
  await f.getByLabel(door === 'Client' ? 'Contact email' : 'Work email').fill(email)
  await f.getByLabel('Password').fill(password)
  await f.locator('button[type=submit]').tap()
  await expect(page.locator('.tabbar')).toBeVisible({ timeout: 30_000 })
}

test('a shop orders on its phone; the manager\u2019s open app picks it up by itself', async ({ page, browser }) => {
  const w = watch(page)
  const me = state().shopLogins.teura[0]
  // The General Manager has the staff portal open on a computer.
  const office = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const gm = await office.newPage()
  const wGm = watch(gm)
  await signIn(gm, 'staff', state().staff.manager.email, state().staff.manager.password)
  await expect(gm.getByText('Nothing is waiting on you right now.')).toBeVisible()
  await signInPhone(page, 'Client', me.email, me.password)
  // The phone layout: no sidebar, a top bar and a bottom tab bar (four tabs and More).
  await expect(page.locator('.port-side')).not.toBeInViewport() // a drawer, off screen
  await expect(page.locator('.tabbar .tab')).toHaveCount(5)
  await expect(tab(page, 'More')).toBeVisible()
  await tab(page, 'Catalog').tap()
  await expect(tab(page, 'Catalog')).toHaveAttribute('aria-current', 'page')
  const coca = page.locator('.cat-card', { hasText: 'COCA-33' })
  await coca.getByRole('button', { name: 'Add to cart' }).tap()
  await coca.locator('.cat-stepper button', { hasText: '+' }).tap()
  await coca.locator('.cat-stepper button', { hasText: '+' }).tap()
  await expect(coca.locator('.cat-stepper .mono')).toHaveText('3')
  // Every control is big enough for a thumb (40 px on touch screens), and the
  // stepper's "+" sits wholly inside its card (it used to be cut off at the edge).
  for (const b of await page.locator('.tabbar .tab, .cat-stepper button').all()) {
    const box = await b.boundingBox()
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(40)
  }
  const cardBox = await coca.boundingBox()
  const plusBox = await coca.locator('.cat-stepper button', { hasText: '+' }).boundingBox()
  expect(plusBox.x + plusBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width)
  await page.getByRole('button', { name: 'Cart, 3 items' }).tap()
  const cart = page.locator('.cp-cart-pnl')
  const total = money(3 * disc(13.2, 5))
  await expect(cart.locator('.cp-cart-foot')).toContainText(`€${total.toFixed(2)}`)
  const [resp] = await Promise.all([
    page.waitForResponse((r) => /\/orders$/.test(r.url()) && r.request().method() === 'POST'),
    cart.getByRole('button', { name: 'Place order' }).tap(),
  ])
  const o = (await resp.json()).order
  expect(o.total).toBe(total)
  // My orders shows it as a card.
  await expect(page.locator('.ocard', { hasText: o.code })).toBeVisible()
  // The page never scrolls sideways.
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
  // Without a reload, the manager's app shows the new order within its 30-second check, with a toast.
  await expect(gm.locator('tr.emp-row', { hasText: o.code }).filter({ visible: true })).toBeVisible({ timeout: 45_000 })
  await toast(gm, 'New order to approve')
  // The manager approves it there.
  await gm.locator('tr.emp-row', { hasText: o.code }).filter({ visible: true }).getByRole('button', { name: 'Approve' }).click()
  await expect(gm.getByText('Nothing is waiting on you right now.')).toBeVisible()
  wGm.check()
  await office.close()
  save({ phoneOrder: { code: o.code, id: o.id, total: o.total } })
  w.check()
})

test('the office moves it on; the driver delivers it from an order card', async ({ page }) => {
  const w = watch(page)
  const { staff, phoneOrder: o } = state()
  for (const [who, step] of [[staff.finance, 'invoice'], [staff.warehouse, 'pick']]) {
    expect((await api(await login(who), 'POST', `/orders/${o.id}/${step}`, {})).status, step).toBe(200)
  }
  const owner = await login(state().owner, 'owner')
  expect((await list(owner, '/orders')).find((x) => x.id === o.id).driver_name).toBe(staff.driver2.name) // Prizren
  await signInPhone(page, 'Staff', staff.driver2.email, staff.driver2.password)
  await expect(tab(page, 'Tasks')).toHaveAttribute('aria-current', 'page')
  const card = page.locator('.ocard', { hasText: o.code })
  await expect(card).toContainText('Restorant Te Ura')
  await card.tap()
  const d = page.locator('.od-drawer')
  await expect(d).toBeVisible()
  await d.locator('.od-tabs button', { hasText: 'Proof' }).tap()
  await d.getByLabel('Cash received (€)').fill(String(o.total))
  await d.getByRole('button', { name: 'Confirm delivery' }).tap()
  await toast(page, `${o.code} · delivered`)
  await expect(page.locator('.ocard', { hasText: o.code })).toHaveCount(0)
  const inv = (await list(owner, '/invoices')).find((i) => i.order_id === o.id)
  expect(inv).toMatchObject({ status: 'paid', amount_paid: o.total })
  // My cash, from More.
  await tab(page, 'More').tap()
  await page.locator('.port-nav-item', { hasText: 'My cash' }).tap()
  await expect(page.locator('.cash-total')).toBeVisible()
  w.check()
})

test('the Owner on a phone: the menu drawer, Orders as cards', async ({ page }) => {
  const w = watch(page)
  const { owner, phoneOrder: o } = state()
  await signInPhone(page, 'Owner', owner.email, owner.password)
  await expect(page.locator('.sidebar')).not.toBeInViewport()
  await tab(page, 'Orders').tap()
  await expect(page.locator('.ocard', { hasText: o.code })).toBeVisible()
  // The rest of the screens are in the drawer behind the menu button.
  await page.getByRole('button', { name: 'Open menu' }).tap()
  await page.locator('.sb-item', { hasText: 'Workspace settings' }).tap()
  await expect(page.getByLabel('Legal name')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true)
  w.check()
})
