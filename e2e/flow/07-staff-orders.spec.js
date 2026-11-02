// flow/07-staff-orders.spec.js — orders the team types in: the Owner pastes a
// WhatsApp message for an individual customer (an unknown line must be dealt
// with first, delivery today is allowed for staff), and the General Manager
// enters a phone order below the shops' minimum, which staff may do.
import { test, expect } from '@playwright/test'
import { api, list, save, state, signIn, nav, watch, toast, modal, field, day } from './lib.js'

test.describe.configure({ mode: 'serial' })

const login = async (p, portal = 'staff') => (await api(null, 'POST', '/auth/login', { email: p.email, password: p.password, portal })).body.token
let ownerTok
test.beforeAll(async () => { ownerTok = await login(state().owner, 'owner') })

async function createOrder(page, m) {
  const [resp] = await Promise.all([
    page.waitForResponse((r) => /\/orders$/.test(r.url()) && r.request().method() === 'POST'),
    m.getByRole('button', { name: 'Create order' }).click(),
  ])
  const body = await resp.json()
  expect(resp.status(), JSON.stringify(body)).toBe(200)
  return body.order
}

test('the Owner pastes a WhatsApp message for Agim Kelmendi (an individual)', async ({ page }) => {
  const w = watch(page)
  const { owner } = state()
  await signIn(page, 'owner', owner.email, owner.password)
  await nav(page, 'Orders')
  await page.getByRole('button', { name: 'New order' }).click()
  const m = modal(page)
  await expect(m.locator('.modal-hd')).toContainText('New order')
  await field(m, 'Shop').selectOption({ label: 'Agim Kelmendi · Prishtinë' })
  await m.getByLabel('Paste the message').fill('Përshëndetje, më sillni:\n2 arka peja 0.5\n1 raki\n2 pako cigare\nFaleminderit')
  await m.getByRole('button', { name: 'Read message' }).click()

  const lines = m.locator('.nord-line')
  await expect(lines.filter({ has: page.locator('option:checked', { hasText: 'Birra Peja 0.5L × 20' }) }).getByLabel('Quantity')).toHaveValue('2')
  await expect(lines.filter({ has: page.locator('option:checked', { hasText: 'Raki Rrushi 0.7L' }) }).getByLabel('Quantity')).toHaveValue('1')
  // "cigare" is not something this distributor sells: it must be picked or removed.
  const unknown = lines.filter({ hasText: 'cigare' })
  await expect(unknown).toContainText('not found')
  await expect(m.getByText('1 line has no product — pick one or remove it.')).toBeVisible()
  await expect(m.getByRole('button', { name: 'Create order' })).toBeDisabled()
  await unknown.getByRole('button', { name: 'Remove line' }).click()
  await expect(m.locator('.nord-line')).toHaveCount(2)
  await expect(m.locator('.nord-foot')).toContainText('€43.50')

  // Staff may promise any day from today.
  const days = m.getByRole('radiogroup', { name: 'Delivery day' }).getByRole('radio')
  await days.first().click()
  await field(m, 'Came in by').selectOption('Phone')
  await m.getByLabel('Note (shown to the warehouse and driver)').fill('Telefononi para se të vini')
  const o = await createOrder(page, m)
  await toast(page, `Order ${o.code} created for Agim Kelmendi`)
  expect(o).toMatchObject({ total: 43.5, delivery_date: day(0), stage: 'pending', notes: 'Telefononi para se të vini' })
  expect(o.channel.toLowerCase()).toContain('phone')
  // It appears in the Orders list, awaiting approval.
  await page.getByRole('textbox', { name: 'Search order, business or city' }).fill(o.code)
  await expect(page.locator('tr', { hasText: o.code }).filter({ visible: true })).toContainText('Agim Kelmendi')
  save({ orders: { ...state().orders, o6: { code: o.code, id: o.id, total: o.total, shop: 'agim' } } })
  w.check()
})

test('the General Manager takes a small phone order for Hotel Ari (staff skip the minimum)', async ({ page }) => {
  const w = watch(page)
  const { staff } = state()
  await signIn(page, 'staff', staff.manager.email, staff.manager.password)
  await page.getByRole('button', { name: 'New order' }).click()
  const m = modal(page)
  await field(m, 'Shop').selectOption({ label: 'Hotel Ari · Gjakovë' })
  await m.getByRole('textbox', { name: 'Add a product: name, SKU or brand' }).fill('frutti')
  await m.locator('.nord-hits button', { hasText: 'Lëng Frutti Mollë 1L × 6' }).click()
  await m.locator('.nord-line').getByLabel('Quantity').fill('3')
  await expect(m.locator('.nord-foot')).toContainText('€21.60')
  await field(m, 'Came in by').selectOption('Email')
  const o = await createOrder(page, m)
  expect(o).toMatchObject({ total: 21.6, stage: 'pending' })
  // A shop couldn't have sent that: €21.60 is under the €30 minimum.
  expect(o.total).toBeLessThan(state().company.minOrder)
  // It is in the manager's own queue to approve.
  await expect(page.locator('tr, .ocard', { hasText: o.code }).filter({ visible: true }).first()).toBeVisible()
  save({ orders: { ...state().orders, o7: { code: o.code, id: o.id, total: o.total, shop: 'hotel' } } })
  w.check()
})

test('staff orders: the server checks lines and dates', async () => {
  const { shops, products, staff } = state()
  const gm = await login(staff.manager)
  const base = { businessId: shops.hotel.id, lines: [{ productId: products['FRU-1L'].id, qty: 1 }] }
  // No lines, a zero quantity, a product of nobody's, a day in the past.
  expect((await api(gm, 'POST', '/orders', { ...base, lines: [] })).status).toBe(400)
  expect((await api(gm, 'POST', '/orders', { ...base, lines: [{ productId: products['FRU-1L'].id, qty: 0 }] })).status).toBe(400)
  expect((await api(gm, 'POST', '/orders', { ...base, lines: [{ productId: '00000000-0000-0000-0000-000000000000', qty: 1 }] })).status).toBeGreaterThanOrEqual(400)
  const past = await api(gm, 'POST', '/orders', { ...base, deliveryDate: day(-1) })
  expect(past.status).toBe(422)
  expect(past.body.error.code).toBe('DELIVERY_DATE')
  // Warehouse, Finance and drivers can't create orders.
  for (const who of [staff.warehouse, staff.finance, staff.driver]) {
    expect((await api(await login(who), 'POST', '/orders', base)).status, who.email).toBe(403)
  }
  // Every order so far, by stage: all waiting for the manager.
  const all = await list(ownerTok, '/orders')
  const open = all.filter((o) => o.stage === 'pending').map((o) => o.code).sort()
  const s = state().orders
  expect(open).toEqual([s.o1, s.o2, s.o3, s.o4, s.o6, s.o7, s.o9, s.o10].map((x) => x.code).sort())
})
