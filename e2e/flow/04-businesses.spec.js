// flow/04-businesses.spec.js — the shops the distributor supplies: four added by
// the Owner (one an individual, final consumer), their portal logins (a typed
// password and an invite email), drivers' delivery zones by city, prices agreed
// with one shop, a hotel added by the General Manager whose credit Finance
// sets, and what each person may see or change.
import { test, expect } from '@playwright/test'
import { api, list, save, state, signIn, nav, watch, toast, modal, clickFor, field, mailTo, mailCount, linkIn, signOut, shellReady } from './lib.js'
import { SHOPS, GM_SHOP } from './data.js'

test.describe.configure({ mode: 'serial' })

let ownerTok
const login = async (p, portal = 'staff') => (await api(null, 'POST', '/auth/login', { email: p.email, password: p.password, portal })).body.token
test.beforeAll(async () => { ownerTok = await login(state().owner, 'owner') })

/** Sets a range input the way dragging it would. */
async function setRange(locator, value) {
  await locator.evaluate((el, v) => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(el, String(v))
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
  }, value)
}

async function fillShop(m, s, { credit = true } = {}) {
  await m.getByLabel('Business name *').fill(s.name)
  await m.getByLabel('City *').fill(s.city)
  await m.getByLabel('Contact person').fill(s.contact)
  if (s.email) await m.getByLabel('Contact email').fill(s.email)
  if (s.phone) await m.getByLabel('Phone').fill(s.phone)
  await m.getByLabel('Delivery address').fill(s.address)
  if (s.nui) await m.getByLabel(/Tax ID \(NUI\)/).fill(s.nui)
  if (s.vatNumber) await m.getByLabel('VAT number (Nr. TVSH), if VAT-registered').fill(s.vatNumber)
  await field(m, 'Customer type').selectOption(s.kind || 'business')
  await m.locator('.biz-tier button', { hasText: s.tier }).click()
  if (credit) {
    await setRange(m.locator('input[type=range]'), s.limit)
    await m.locator('select').filter({ has: m.page().locator('option', { hasText: 'Net 30' }) }).selectOption(String(s.terms))
  }
}

test('the Owner adds four shops, one of them an individual customer', async ({ page }) => {
  const w = watch(page)
  const { owner } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Businesses')
  await expect(page.getByText('No clients yet')).toBeVisible()

  const keys = Object.keys(SHOPS)
  for (const [i, key] of keys.entries()) {
    const s = SHOPS[key]
    await page.getByRole('button', { name: /Add (first )?business/ }).first().click()
    const m = modal(page)
    // Name and city are needed.
    await expect(m.getByRole('button', { name: 'Add business' })).toBeDisabled()
    await fillShop(m, s)
    await expect(m.locator('.form-lbl', { hasText: 'Credit limit' })).toContainText(`€${s.limit.toLocaleString('en-US')}`)
    const { status, body } = await clickFor(page, m.getByRole('button', { name: 'Add business' }), 'POST', /^\/businesses$/)
    expect(status, JSON.stringify(body)).toBe(200)
    await toast(page, `${s.name} added`)
    await expect(page.locator('.sb-item', { hasText: 'Businesses' }).locator('.badge')).toHaveText(String(i + 1))
  }

  const rows = await list(ownerTok, '/businesses')
  const ids = {}
  for (const key of keys) {
    const s = SHOPS[key]
    const r = rows.find((b) => b.name === s.name)
    expect(r, s.name).toMatchObject({ city: s.city, contact_name: s.contact, address: s.address, kind: s.kind, tier: s.tier, credit_limit: s.limit, payment_terms_days: s.terms, balance: 0, status: 'active' })
    if (s.nui) expect(r.vat_id).toBe(s.nui)
    expect(r.code).toMatch(/^C-\d{3}$/)
    ids[key] = { id: r.id, code: r.code, name: s.name, city: s.city }
  }
  save({ shops: ids })

  // Cards: tier, city, credit used of the limit.
  const liria = page.locator('.biz-card', { hasText: 'Kafe Liria' })
  await expect(liria).toContainText('Gold')
  await expect(liria).toContainText('Prishtinë · Liridon Berisha')
  await expect(liria).toContainText('€0 of €5,000')
  // Search without accents finds "Prishtinë" shops.
  await page.getByRole('textbox', { name: /Search/ }).last().fill('prishtine')
  await expect(page.locator('.biz-card:not(.emp-add)')).toHaveCount(2)
  await page.getByRole('textbox', { name: /Search/ }).last().fill('')
  w.check()
})

test('editing a shop changes it everywhere; one added by mistake is removed', async ({ page }) => {
  const w = watch(page)
  const { owner } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Businesses')
  await page.locator('.biz-card', { hasText: 'Market Fresku' }).getByRole('button', { name: 'Edit' }).click()
  const m = modal(page)
  await expect(m.locator('.modal-hd')).toContainText('Edit Market Fresku')
  await m.getByLabel('Notes').fill('Delivery from the back door before 9:00')
  await m.getByLabel('Phone').fill('+383 44 300 333')
  await clickFor(page, m.getByRole('button', { name: 'Save changes' }), 'PATCH', /^\/businesses\//, { status: 200 })
  await toast(page, 'Market Fresku updated')
  const r = (await list(ownerTok, '/businesses')).find((b) => b.name === 'Market Fresku')
  expect(r).toMatchObject({ phone: '+383 44 300 333', notes: 'Delivery from the back door before 9:00', payment_terms_days: 0 })

  // A shop added by mistake is removed, after a confirmation.
  expect((await api(ownerTok, 'POST', '/businesses', { name: 'Biznes Gabim', city: 'Ferizaj' })).status).toBe(200)
  await page.reload()
  await nav(page, 'Businesses')
  const wrong = page.locator('.biz-card', { hasText: 'Biznes Gabim' })
  await wrong.getByRole('button', { name: 'Remove Biznes Gabim' }).click()
  await clickFor(page, wrong.getByRole('button', { name: 'Remove', exact: true }), 'DELETE', /^\/businesses\//, { status: 200 })
  await toast(page, 'Biznes Gabim removed')
  await expect(page.locator('.biz-card', { hasText: 'Biznes Gabim' })).toHaveCount(0)
  expect((await list(ownerTok, '/businesses')).map((b) => b.name)).not.toContain('Biznes Gabim')
  w.check()
})

test('portal logins: a typed password, and an invite email the shop opens', async ({ page, browser }) => {
  const w = watch(page)
  const { owner, shops } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Businesses')

  for (const key of ['liria', 'teura', 'fresku']) {
    const s = SHOPS[key]
    await page.locator('.biz-card', { hasText: s.name }).getByRole('button', { name: 'Portal logins' }).click()
    const m = modal(page)
    await expect(m.getByText('No logins yet')).toBeVisible()
    for (const l of s.logins) {
      await m.getByLabel('Name', { exact: true }).fill(l.name)
      await m.getByLabel('Email', { exact: true }).fill(l.email)
      await m.getByLabel('Password (optional)').fill(l.invite ? '' : l.password)
      const before = await mailCount()
      const { status, body } = await clickFor(page, m.getByRole('button', { name: 'Create login' }), 'POST', /\/contacts$/)
      expect(status, JSON.stringify(body)).toBe(200)
      if (l.invite) {
        expect(body).toMatchObject({ invited: true, emailed: true })
        await expect(m.getByText(`We emailed ${l.email} a link`)).toBeVisible()
        l.link = linkIn(await mailTo(l.email, { after: before }))
      } else {
        await expect(m.getByText('Share these with the client')).toBeVisible()
        await expect(m.locator('.hint-box .mono')).toContainText(`${l.email} · ${l.password}`)
      }
      await expect(m.locator('.rank-item', { hasText: l.email })).toContainText(l.invite ? 'Invite sent' : 'Active')
    }
    // A short typed password is refused by the server.
    expect((await api(ownerTok, 'POST', `/businesses/${shops[key].id}/contacts`, { email: `x-${key}@dardania.test`, password: 'short' })).status).toBe(400)
    await m.getByRole('button', { name: 'Done' }).click()
  }

  // The invited people open their emails and land in their shop's portal.
  for (const l of [...SHOPS.liria.logins, ...SHOPS.teura.logins].filter((x) => x.invite)) {
    const ctx = await browser.newContext()
    const p2 = await ctx.newPage()
    await p2.goto(l.link)
    await expect(p2.getByRole('heading', { name: `Welcome, ${l.name}` })).toBeVisible()
    await p2.getByLabel('New password').fill(l.password)
    await p2.getByLabel('Repeat the password').fill(l.password)
    await p2.getByRole('button', { name: 'Save and sign in' }).click()
    await shellReady(p2, 'client')
    await ctx.close()
  }
  // Every shop login works at the Client door and is pinned to its own shop.
  for (const key of ['liria', 'teura', 'fresku']) {
    for (const l of SHOPS[key].logins) {
      const r = await api(null, 'POST', '/auth/login', { email: l.email, password: l.password, portal: 'client' })
      expect(r.status, l.email).toBe(200)
      const me = await api(r.body.token, 'GET', '/me')
      expect(me.body.businessId).toBe(shops[key].id)
    }
  }
  save({ shopLogins: Object.fromEntries(Object.entries(SHOPS).map(([k, s]) => [k, s.logins.map(({ name, email, password }) => ({ name, email, password }))])) })
  w.check()
})

test('drivers get delivery zones from the shops’ cities', async ({ page }) => {
  const w = watch(page)
  const { owner, staff } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Team')
  for (const [key, city] of [['driver', 'Prishtinë'], ['driver2', 'Prizren']]) {
    const d = staff[key]
    await page.locator('.emp-card', { hasText: d.name }).locator('.emp-zones').getByRole('button', { name: 'Edit' }).click()
    const m = modal(page)
    await expect(m.locator('.modal-hd')).toContainText(`Delivery zones · ${d.name}`)
    // Every city a shop is in can be picked.
    await expect(m.locator('.fchip')).toHaveText(['Pejë', 'Prishtinë', 'Prizren'])
    await m.locator('.fchip', { hasText: city }).click()
    await expect(m.locator('.fchip', { hasText: city })).toHaveAttribute('aria-pressed', 'true')
    await clickFor(page, m.getByRole('button', { name: 'Save zones' }), 'PATCH', /^\/team\//, { status: 200 })
    await toast(page, `Zones saved for ${d.name}`)
    await expect(page.locator('.emp-card', { hasText: d.name }).locator('.emp-zones-list')).toHaveText(city)
  }
  const team = await list(ownerTok, '/team')
  expect(team.find((m) => m.email === staff.driver.email).zones).toEqual(['Prishtinë'])
  expect(team.find((m) => m.email === staff.driver2.email).zones).toEqual(['Prizren'])
  w.check()
})

test('prices agreed with one shop: a fixed price and a percent off', async ({ page }) => {
  const w = watch(page)
  const { owner, shops, products } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Businesses')

  // Kafe Liria pays €16.00 for a crate of Peja instead of €16.80.
  await page.locator('.biz-card', { hasText: 'Kafe Liria' }).getByRole('button', { name: 'Prices' }).click()
  let m = modal(page)
  await expect(m.getByText('No special prices yet: this shop pays the catalog price.')).toBeVisible()
  await field(m, 'Product').selectOption({ label: 'Birra Peja 0.5L × 20' })
  await m.getByRole('group', { name: 'Price' }).getByRole('button', { name: 'Fixed price' }).click()
  // At or above the catalog price is pointless and refused.
  await field(m, 'Price per unit (€, incl. VAT)').fill('17')
  await expect(m.getByRole('alert')).toContainText('A fixed price must be below the catalog price (€16.80).')
  await expect(m.getByRole('button', { name: 'Save price' })).toBeDisabled()
  await field(m, 'Price per unit (€, incl. VAT)').fill('16,00')
  await expect(m.getByText('Birra Peja 0.5L × 20: €16.80 → €16.00')).toBeVisible()
  await clickFor(page, m.getByRole('button', { name: 'Save price' }), 'POST', /^\/shop-prices$/, { status: 200 })
  await toast(page, 'Price saved for Kafe Liria')
  await expect(m.locator('.sp-row', { hasText: 'Birra Peja 0.5L × 20' })).toContainText('€16.00')
  await m.getByRole('button', { name: 'Close' }).click()

  // Restorant Te Ura gets 5 % off the whole catalog.
  await page.locator('.biz-card', { hasText: 'Restorant Te Ura' }).getByRole('button', { name: 'Prices' }).click()
  m = modal(page)
  await field(m, 'Product').selectOption({ label: 'Whole catalog' })
  await expect(m.getByRole('group', { name: 'Price' }).getByRole('button', { name: 'Fixed price' })).toBeDisabled()
  await field(m, 'Percent off').fill('5')
  await clickFor(page, m.getByRole('button', { name: 'Save price' }), 'POST', /^\/shop-prices$/, { status: 200 })
  await expect(m.locator('.sp-row', { hasText: 'Whole catalog' })).toContainText('5')
  await m.getByRole('button', { name: 'Close' }).click()

  const liria = await list(ownerTok, `/shop-prices?businessId=${shops.liria.id}`)
  expect(liria).toHaveLength(1)
  expect(liria[0]).toMatchObject({ productId: products['PEJA-50'].id, kind: 'price', value: 16 })
  const teura = await list(ownerTok, `/shop-prices?businessId=${shops.teura.id}`)
  expect(teura[0]).toMatchObject({ productId: null, kind: 'pct', value: 5 })
  // The server refuses the same mistakes the form prevents.
  expect((await api(ownerTok, 'POST', '/shop-prices', { businessId: shops.fresku.id, productId: products['PEJA-50'].id, kind: 'price', value: 20 })).status).toBe(400)
  expect((await api(ownerTok, 'POST', '/shop-prices', { businessId: shops.fresku.id, productId: null, kind: 'pct', value: 95 })).status).toBe(400)
  expect((await api(ownerTok, 'POST', '/shop-prices', { businessId: shops.fresku.id, productId: null, kind: 'price', value: 5 })).status).toBe(400)
  w.check()
})

test('the General Manager adds a hotel; Finance sets its credit', async ({ page }) => {
  const w = watch(page)
  const { staff } = state()
  await signIn(page, 'staff', staff.manager.email, staff.manager.password)
  await nav(page, 'Businesses')
  await page.getByRole('button', { name: 'Add business' }).click()
  let m = modal(page)
  // The manager sets the details; credit is Finance's.
  await expect(m.locator('fieldset[disabled] input[type=range]')).toHaveCount(1)
  await expect(m.getByText('Set by Finance').first()).toBeVisible()
  await fillShop(m, { ...GM_SHOP, kind: 'business' }, { credit: false })
  await clickFor(page, m.getByRole('button', { name: 'Add business' }), 'POST', /^\/businesses$/, { status: 200 })
  await toast(page, `${GM_SHOP.name} added`)
  let hotel = (await list(ownerTok, '/businesses')).find((b) => b.name === GM_SHOP.name)
  expect(hotel).toMatchObject({ credit_limit: 0, payment_terms_days: 30, city: 'Gjakovë' })
  // The manager can't set credit through the API either.
  const gmTok = await login(staff.manager)
  expect((await api(gmTok, 'PATCH', `/businesses/${hotel.id}`, { creditLimit: 9000 })).status).toBe(403)
  await signOut(page)

  await signIn(page, 'staff', staff.finance.email, staff.finance.password)
  await nav(page, 'Businesses')
  await page.locator('.biz-card', { hasText: GM_SHOP.name }).getByRole('button', { name: 'Edit' }).click()
  m = modal(page)
  await expect(m.getByText('You set the credit limit and payment terms.')).toBeVisible()
  await expect(m.getByLabel('Business name *')).toBeDisabled()
  await setRange(m.locator('input[type=range]'), 4000)
  await m.locator('select').filter({ has: page.locator('option', { hasText: 'Net 30' }) }).selectOption('60')
  await clickFor(page, m.getByRole('button', { name: 'Save changes' }), 'PATCH', /^\/businesses\//, { status: 200 })
  hotel = (await list(ownerTok, '/businesses')).find((b) => b.name === GM_SHOP.name)
  expect(hotel).toMatchObject({ credit_limit: 4000, payment_terms_days: 60, name: GM_SHOP.name })
  // Finance can't rename a shop.
  const finTok = await login(staff.finance)
  expect((await api(finTok, 'PATCH', `/businesses/${hotel.id}`, { name: 'Renamed' })).status).toBe(403)
  save({ shops: { ...state().shops, hotel: { id: hotel.id, code: hotel.code, name: hotel.name, city: hotel.city } } })
  w.check()
})

test('who sees what of a shop', async () => {
  const { staff, shops, shopLogins } = state()
  const wh = await login(staff.warehouse)
  const drv = await login(staff.driver)
  const shop = await login(shopLogins.liria[0], 'client')
  // Warehouse and drivers see shops (to deliver) without money or notes.
  for (const t of [wh, drv]) {
    const rows = await list(t, '/businesses')
    expect(rows.length).toBe(5)
    for (const r of rows) for (const k of ['credit_limit', 'balance', 'payment_terms_days', 'notes']) expect(r[k], k).toBeUndefined()
  }
  // A shop sees only itself, with its own terms but not the supplier's notes.
  const own = await list(shop, '/businesses')
  expect(own.map((b) => b.id)).toEqual([shops.liria.id])
  expect(own[0].payment_terms_days).toBe(30)
  expect(own[0].notes).toBeUndefined()
  expect((await api(shop, 'GET', `/businesses/${shops.teura.id}`)).status).toBe(404)
  // Neither may add shops or logins.
  for (const t of [wh, drv, shop]) {
    expect((await api(t, 'POST', '/businesses', { name: 'X', city: 'Y' })).status).toBe(403)
    expect((await api(t, 'POST', `/businesses/${shops.liria.id}/contacts`, { email: 'z@dardania.test' })).status).toBe(403)
  }
  // Prices per shop: drivers, warehouse and Finance get 403; a shop sees only its own.
  expect((await api(drv, 'GET', '/shop-prices')).status).toBe(403)
  expect((await api(wh, 'GET', '/shop-prices')).status).toBe(403)
  const mine = await list(shop, '/shop-prices')
  expect(mine).toHaveLength(1)
  expect(mine.every((r) => r.businessId === shops.liria.id)).toBe(true)
})
