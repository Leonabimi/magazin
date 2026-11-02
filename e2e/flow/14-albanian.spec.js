// flow/14-albanian.spec.js — the whole app in Albanian (shqip), as the shops and
// staff in Kosovo use it: every screen of every role, with this run's real
// data. Any visible text that is still the English of a translated t() string
// is reported; money reads "16,80 €" and "1.234,50 €", dates Albanian.
import { test, expect } from '@playwright/test'
import { state, watch } from './lib.js'
import { SQ } from '../../src/i18n-sq.ts'

test.describe.configure({ mode: 'serial' })

const sq = (en) => SQ[en] ?? en
const DOOR = { owner: 'Owner', staff: 'Staff', client: 'Client' }

/** Signs in through the Albanian sign-in screen. */
async function signInSq(page, door, email, password) {
  await page.goto('/')
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('mz_lang', 'sq') })
  await page.reload()
  await expect(page.locator('.portal-card').first()).toBeVisible()
  await page.locator('.portal-card', { hasText: sq(DOOR[door]) }).click()
  if (door === 'owner') await page.locator('.login-tabs button', { hasText: sq('Sign in') }).click()
  const f = page.locator('form.login-form')
  await f.getByLabel(sq(door === 'client' ? 'Contact email' : 'Work email')).fill(email)
  await f.getByLabel(sq('Password')).fill(password)
  await f.locator('button[type=submit]').click()
  await expect(page.locator(door === 'owner' ? '.sb-item' : '.port-nav-item').first()).toBeVisible({ timeout: 30_000 })
}

/** Visible text nodes that are exactly a translated English string. */
async function untranslated(page) {
  const texts = await page.evaluate(() => {
    const out = new Set()
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const s = n.nodeValue.replace(/\s+/g, ' ').trim()
      if (!s || s.length < 3) continue
      const el = n.parentElement
      if (!el || el.closest('script, style, .lang-switch, option, svg')) continue
      const r = el.getBoundingClientRect()
      if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue
      out.add(s)
    }
    return [...out]
  })
  const skip = new Set(['English', 'Shqip', 'Magazin'])
  return texts.filter((s) => !skip.has(s) && SQ[s] && SQ[s] !== s)
}

const ROLES = () => {
  const { owner, staff, shopLogins } = state()
  return [
    ['owner', 'owner', owner],
    ['manager', 'staff', staff.manager],
    ['finance', 'staff', staff.finance],
    ['warehouse', 'staff', staff.warehouse],
    ['driver', 'staff', staff.driver],
    ['shop', 'client', shopLogins.liria[0]],
  ]
}

test('the check itself: on the English app it does find English', async ({ page }) => {
  const { owner } = state()
  await page.goto('/')
  await page.evaluate(() => { localStorage.clear(); localStorage.setItem('mz_lang', 'en') })
  await page.reload()
  await page.locator('.portal-card', { hasText: 'Owner' }).click()
  await page.locator('.login-tabs button', { hasText: 'Sign in' }).click()
  await page.locator('form.login-form').getByLabel('Work email').fill(owner.email)
  await page.locator('form.login-form').getByLabel('Password').fill(owner.password)
  await page.locator('form.login-form button[type=submit]').click()
  await expect(page.locator('.sb-item').first()).toBeVisible()
  const hits = await untranslated(page)
  expect(hits.length, hits.join(' | ')).toBeGreaterThan(15)
  expect(hits).toEqual(expect.arrayContaining(['Dashboard', 'Products', 'Invoices']))
})

const found = {}
for (const i of [0, 1, 2, 3, 4, 5]) {
  test(`in Albanian: every screen of role #${i + 1}`, async ({ page }) => {
    const [role, door, who] = ROLES()[i]
    const w = watch(page)
    await signInSq(page, door, who.email, who.password)
    const items = page.locator(door === 'owner' ? '.sb-item' : '.port-nav-item')
    const n = await items.count()
    const leftovers = new Map()
    for (let k = 0; k < n; k++) {
      await items.nth(k).click()
      await expect(items.nth(k)).toHaveAttribute('aria-current', 'page')
      await page.waitForTimeout(700)
      const label = (await items.nth(k).innerText()).replace(/\s*\d+$|★/g, '').trim()
      // The menu itself is Albanian.
      expect(SQ[label] && SQ[label] !== label, `${role}: menu item "${label}" is English`).toBeFalsy()
      for (const s of await untranslated(page)) leftovers.set(s, label)
    }
    found[role] = [...leftovers].map(([s, screen]) => `${screen}: "${s}"`)
    // Every visible English string that has a translation must be shown translated.
    expect(found[role], `${role}: English left on screen`).toEqual([])
    w.check()
  })
}

test('in Albanian: money, dates and the shop’s cart', async ({ page }) => {
  const w = watch(page)
  const { owner, shopLogins } = state()
  await signInSq(page, 'owner', owner.email, owner.password)
  // Products: €16,80 written the Albanian way.
  await page.locator('.sb-item', { hasText: sq('Products') }).click()
  await expect(page.locator('.prod-tile', { hasText: 'PEJA-50' })).toContainText(/16,80\s€/)
  // Invoices: a thousands point and decimal comma, Albanian month names.
  await page.locator('.sb-item', { hasText: sq('Invoices') }).click()
  await expect(page.locator('tr.emp-row').filter({ visible: true }).first()).toBeVisible()
  const body = await page.locator('main').innerText()
  expect(body).toMatch(/\d{1,3},\d{2}\s€/)      // 270,12 €
  expect(body).toMatch(/\d\.\d{3}\s€/)          // 1.330 € (a thousands point)
  expect(body).toMatch(/\d+ (jan|shk|mar|pri|maj|qer|kor|gus|sht|tet|nën|dhj)/i)
  expect(body).not.toMatch(/€\d/) // never the English "€16.80"
  // The shop's cart in Albanian: the minimum and the delivery days.
  await signInSq(page, 'client', shopLogins.fresku[0].email, shopLogins.fresku[0].password)
  await page.locator('.port-nav-item', { hasText: sq('Catalog') }).click()
  await page.locator('.cat-card', { hasText: 'RUG-05' }).locator('.cat-card-add').click()
  await page.locator('.port-cart-mini').click()
  const cart = page.locator('.cp-cart-pnl')
  await expect(cart.locator('.cp-cart-min')).toContainText(/26,40\s€/)
  await expect(cart.locator('.cp-cart-min')).toContainText(/30,00\s€/)
  await expect(cart.getByRole('radiogroup', { name: sq('Delivery day') })).toBeVisible()
  w.check()
})
