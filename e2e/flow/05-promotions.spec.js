// flow/05-promotions.spec.js — volume discounts: one product, a category for
// Gold shops only, the whole catalog, one that starts later and one paused.
// What each shop is shown, the price example in the form, the server's checks
// and who may manage them. (The prices they give are checked on real orders
// in 06-shop-orders.)
import { test, expect } from '@playwright/test'
import { api, list, save, state, signIn, nav, watch, toast, modal, clickFor, field, day } from './lib.js'

test.describe.configure({ mode: 'serial' })

export const PROMOS = [
  { name: 'Peja 10+ arka −8%', scope: 'product', product: 'Birra Peja 0.5L × 20', minQty: 10, pct: '8', example: 'Birra Peja 0.5L × 20: €16.80 → €15.46 from 10 units' },
  { name: 'Ujë për Gold 20+ −10%', scope: 'category', category: 'Water', minQty: 20, pct: '10', tiers: ['Gold'], example: 'Ujë Rugove 0.5L × 12: €3.60 → €3.24 from 20 units' },
  { name: 'Gjithçka 50+ −3%', scope: 'all', minQty: 50, pct: '3' },
  { name: 'Verë dhjetori −12%', scope: 'category', category: 'Wine', minQty: 6, pct: '12', startsIn: 20 },
  { name: 'Raki −20%', scope: 'product', product: 'Raki Rrushi 0.7L', minQty: 1, pct: '20', pause: true },
]

let ownerTok
const login = async (p, portal = 'staff') => (await api(null, 'POST', '/auth/login', { email: p.email, password: p.password, portal })).body.token
test.beforeAll(async () => { ownerTok = await login(state().owner, 'owner') })

test('the Owner creates five promotions', async ({ page }) => {
  const w = watch(page)
  const { owner } = state()
  page.on('dialog', (d) => d.accept())
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Promotions')
  await expect(page.getByText('No promotions yet')).toBeVisible()

  for (const [i, p] of PROMOS.entries()) {
    await page.getByRole('button', { name: 'New promotion' }).first().click()
    const m = modal(page)
    await m.getByLabel('Name').fill(p.name)
    const scopeLabel = { product: 'One product', category: 'A category', all: 'Whole catalog' }[p.scope]
    await m.getByRole('group', { name: 'Applies to' }).getByRole('button', { name: scopeLabel }).click()
    if (p.scope === 'product') {
      // A product promotion needs its product.
      await expect(m.getByRole('button', { name: 'Save' })).toBeDisabled()
      await field(m, 'Product').selectOption({ label: p.product })
    }
    if (p.scope === 'category') await field(m, 'Category').selectOption(p.category)
    await field(m, 'From quantity').fill(String(p.minQty))
    // Over 90 % is refused on the screen.
    await field(m, 'Discount (%)').fill('95')
    await expect(m.getByRole('button', { name: 'Save' })).toBeDisabled()
    await field(m, 'Discount (%)').fill(p.pct)
    for (const tier of p.tiers || []) await m.getByRole('group', { name: 'For shops in tier' }).getByRole('button', { name: tier }).click()
    if (!p.tiers) await expect(m.getByText('Every shop')).toBeVisible()
    if (p.startsIn) await field(m, 'Starts (optional)').fill(day(p.startsIn))
    if (p.example) await expect(m.getByText(p.example)).toBeVisible()
    await clickFor(page, m.getByRole('button', { name: 'Save' }), 'POST', /^\/promotions$/, { status: 200 })
    await toast(page, 'Promotion saved')
    await expect(page.locator('.promo-list > *')).toHaveCount(i + 1)
  }

  // Pausing one keeps it in the list, marked Paused.
  const raki = page.locator('.promo-list > *', { hasText: 'Raki −20%' })
  await raki.getByRole('button', { name: 'Pause' }).click()
  await toast(page, 'Promotion paused')
  await expect(raki).toContainText('Paused')
  await expect(raki.getByRole('button', { name: 'Resume' })).toBeVisible()

  // The list says what each targets and for whom.
  await expect(page.locator('.promo-list > *', { hasText: 'Ujë për Gold' })).toContainText('All Water · Gold')
  await expect(page.locator('.promo-list > *', { hasText: 'Gjithçka' })).toContainText('Whole catalog · every shop')

  const promos = await list(ownerTok, '/promotions')
  expect(promos).toHaveLength(5)
  const by = Object.fromEntries(promos.map((p) => [p.name, p]))
  expect(by['Peja 10+ arka −8%']).toMatchObject({ minQty: 10, discountPct: 8, tiers: [], active: true, category: null })
  expect(by['Ujë për Gold 20+ −10%']).toMatchObject({ category: 'Water', productId: null, tiers: ['Gold'], discountPct: 10 })
  expect(by['Gjithçka 50+ −3%']).toMatchObject({ category: null, productId: null, minQty: 50, discountPct: 3 })
  expect(by['Verë dhjetori −12%'].startsOn).toBe(day(20))
  expect(by['Raki −20%'].active).toBe(false)
  save({ promos: Object.fromEntries(promos.map((p) => [p.name, p.id])) })

  // Edit: a name change keeps the rest.
  await page.locator('.promo-list > *', { hasText: 'Gjithçka' }).getByRole('button', { name: 'Edit' }).click()
  const m = modal(page)
  await expect(m.locator('.modal-hd')).toContainText('Edit promotion')
  // It opens as what it is: the whole catalog, 50 units, 3 %.
  await expect(m.getByRole('group', { name: 'Applies to' }).getByRole('button', { name: 'Whole catalog' })).toHaveAttribute('aria-pressed', 'true')
  await expect(field(m, 'From quantity')).toHaveValue('50')
  await expect(field(m, 'Discount (%)')).toHaveValue('3')
  await m.getByLabel('Name').fill('Gjithçka 50+ −3% (volum)')
  await clickFor(page, m.getByRole('button', { name: 'Save' }), 'PATCH', /^\/promotions\//, { status: 200 })
  await expect(page.locator('.promo-list > *', { hasText: 'Gjithçka 50+ −3% (volum)' })).toContainText('Whole catalog · every shop')
  const edited = (await list(ownerTok, '/promotions')).find((p) => p.name === 'Gjithçka 50+ −3% (volum)')
  expect(edited).toMatchObject({ productId: null, category: null, minQty: 50, discountPct: 3 })

  // A promotion made by mistake is removed after a confirmation.
  const tmp = await api(ownerTok, 'POST', '/promotions', { name: 'Gabim', productId: null, category: 'Juice', minQty: 1, discountPct: 50, tiers: [] })
  expect(tmp.status).toBe(200)
  await page.reload()
  await nav(page, 'Promotions')
  await page.locator('.promo-list > *', { hasText: 'Gabim' }).getByRole('button', { name: 'Remove' }).click()
  await toast(page, 'Promotion removed')
  await expect(page.locator('.promo-list > *')).toHaveCount(5)
  w.check()
})

test('each shop is shown only the promotions that apply to it today', async () => {
  const { shopLogins } = state()
  const names = async (login_) => (await list(await login(login_, 'client'), '/promotions')).map((p) => p.name).sort()
  // Kafe Liria is Gold: the Gold water deal too. Nothing paused, nothing not started.
  expect(await names(shopLogins.liria[0])).toEqual(['Gjithçka 50+ −3% (volum)', 'Peja 10+ arka −8%', 'Ujë për Gold 20+ −10%'])
  // Te Ura (Silver) and Fresku (Bronze): no Gold deal.
  expect(await names(shopLogins.teura[0])).toEqual(['Gjithçka 50+ −3% (volum)', 'Peja 10+ arka −8%'])
  expect(await names(shopLogins.fresku[0])).toEqual(['Gjithçka 50+ −3% (volum)', 'Peja 10+ arka −8%'])
})

test('the server checks promotions and who manages them', async () => {
  const { staff, products, shopLogins } = state()
  const bad = [
    { name: '', minQty: 1, discountPct: 5 },
    { name: 'Too much', minQty: 1, discountPct: 91 },
    { name: 'Zero', minQty: 1, discountPct: 0 },
    { name: 'No qty', minQty: 0, discountPct: 5 },
    { name: 'Bad tier', minQty: 1, discountPct: 5, tiers: ['Diamond'] },
    { name: 'Backwards', minQty: 1, discountPct: 5, startsOn: day(10), endsOn: day(5) },
    { name: 'Other shop product', productId: '00000000-0000-0000-0000-000000000000', minQty: 1, discountPct: 5 },
  ]
  for (const b of bad) {
    const r = await api(ownerTok, 'POST', '/promotions', b)
    expect(r.status, b.name).toBeGreaterThanOrEqual(400)
    expect(r.status, b.name).toBeLessThan(500)
  }
  // ord.discount: the manager may; Finance, the warehouse, drivers and shops may not.
  const gm = await login(staff.manager)
  const made = await api(gm, 'POST', '/promotions', { name: 'GM test', productId: products['FRU-1L'].id, minQty: 100, discountPct: 2, tiers: [] })
  expect(made.status).toBe(200)
  expect((await api(gm, 'DELETE', `/promotions/${made.body.promotion?.id ?? made.body.id}`)).status).toBe(200)
  for (const who of [staff.finance, staff.warehouse, staff.driver]) {
    expect((await api(await login(who), 'POST', '/promotions', { name: 'X', minQty: 1, discountPct: 5 })).status, who.email).toBe(403)
  }
  expect((await api(await login(shopLogins.liria[0], 'client'), 'POST', '/promotions', { name: 'X', minQty: 1, discountPct: 5 })).status).toBe(403)
})
