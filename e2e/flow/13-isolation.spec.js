// flow/13-isolation.spec.js — a second distributor signs up on the same server.
// It starts empty, sees nothing of Dardania's, and every way across answers 404:
// reading, changing, approving, paying, ordering with the other's products,
// inviting the other's people (EMAIL_IN_USE), and forged or stale tokens.
import { test, expect } from '@playwright/test'
import { api, list, save, state, nav, watch, openLogin } from './lib.js'

test.describe.configure({ mode: 'serial' })

export const OTHER = { name: 'Fatmir Rexha', email: 'owner@ilirida.test', password: 'Ilirida-pass-2026', company: 'Ilirida Distribution' }
const login = async (p, portal = 'staff') => (await api(null, 'POST', '/auth/login', { email: p.email, password: p.password, portal })).body.token

test('a second company signs up and starts empty', async ({ page }) => {
  const w = watch(page)
  await openLogin(page)
  await page.locator('.login-tabs button', { hasText: 'Create workspace' }).click()
  const f = page.locator('form.login-form')
  await f.getByLabel('Full name').fill(OTHER.name)
  await f.getByLabel('Company / workspace').fill(OTHER.company)
  await f.getByLabel('Work email').fill(OTHER.email)
  await f.getByLabel('Password').fill(OTHER.password)
  // Not ticking the box: the terms are asked on first sign-in instead.
  await f.locator('.terms-check input').evaluate((el) => el.removeAttribute('required'))
  await f.locator('button[type=submit]').click()
  await expect(page.getByRole('dialog', { name: 'Terms of service and privacy' })).toBeVisible()
  const gate = page.getByRole('dialog', { name: 'Terms of service and privacy' })
  await expect(gate.getByRole('button', { name: 'Accept and continue' })).toBeDisabled()
  await gate.locator('.terms-check input').check()
  await gate.getByRole('button', { name: 'Accept and continue' }).click()
  await expect(gate).toBeHidden()
  // Its own, empty workspace.
  await expect(page.getByText('17%')).toBeVisible()
  for (const l of ['Products', 'Businesses', 'Orders']) {
    await nav(page, l)
    await expect(page.locator('.sb-item[aria-current=page] .badge')).toHaveCount(0)
  }
  const tok = await login(OTHER, 'owner')
  for (const p of ['/products', '/businesses', '/orders', '/invoices', '/promotions', '/credit-notes', '/returns', '/standing-orders', '/van/loads']) {
    expect(await list(tok, p), p).toHaveLength(0)
  }
  // Its team is only its owner.
  expect((await list(tok, '/team')).map((m) => m.email)).toEqual([OTHER.email])
  save({ other: OTHER })
  w.check()
})

test('nothing of Dardania’s can be read or touched from the other company', async () => {
  const { orders: o, invoices: inv, shops, products, staff, promos, standing, van } = state()
  const tok = await login(OTHER, 'owner')
  const peja = products['PEJA-50']
  const reads = [
    `/orders/${o.o1.id}`, `/products/${peja.id}`, `/businesses/${shops.liria.id}`, `/invoices/${inv.o1.id}`,
    `/businesses/${shops.liria.id}/contacts`, `/businesses/${shops.liria.id}/statement`, `/businesses/${shops.fresku.id}/credit`,
  ]
  for (const p of reads) expect((await api(tok, 'GET', p)).status, p).toBe(404)
  const writes = [
    ['PATCH', `/orders/${o.o1.id}`, { notes: 'x' }],
    ['POST', `/orders/${o.o1.id}/approve`],
    ['POST', `/orders/${o.o1.id}/cancel`, { reason: 'x' }],
    ['POST', `/orders/${o.o1.id}/deliver`, {}],
    ['PATCH', `/products/${peja.id}`, { salePrice: 1 }],
    ['DELETE', `/products/${peja.id}`],
    ['POST', `/products/${peja.id}/receive`, { qty: 5 }],
    ['PATCH', `/businesses/${shops.liria.id}`, { name: 'Hacked' }],
    ['DELETE', `/businesses/${shops.liria.id}`],
    ['POST', `/businesses/${shops.liria.id}/contacts`, { email: 'spy@ilirida.test', password: 'Spy-pass-2026' }],
    ['POST', `/invoices/${inv.o2.id}/payments`, { amount: 1, method: 'cash' }],
    ['POST', `/invoices/${inv.o2.id}/void`, { reason: 'x' }],
    ['PATCH', `/promotions/${Object.values(promos)[0]}`, { active: false }],
    ['PATCH', `/standing-orders/${standing.teura}`, { active: false }],
    ['PATCH', `/team/${staff.manager.memberId}`, { role: 'driver' }],
    ['DELETE', `/team/${staff.manager.memberId}`],
    ['POST', `/members/${staff.manager.memberId}/reset-password`],
    ['POST', `/van/loads/${van.loadId}/check`, { counts: {} }],
  ]
  for (const [m, p, b] of writes) expect((await api(tok, m, p, b)).status, `${m} ${p}`).toBe(404)
  // Ordering Dardania's products for one's own shop.
  const mine = await api(tok, 'POST', '/businesses', { name: 'Bar Ilirida', city: 'Ferizaj' })
  expect(mine.status).toBe(200)
  const ord = await api(tok, 'POST', '/orders', { businessId: mine.body.business?.id ?? mine.body.id, lines: [{ productId: peja.id, qty: 1 }] })
  expect(ord.status).toBeGreaterThanOrEqual(400)
  expect(ord.status).toBeLessThan(500)
  // And a Dardania login the other way round.
  const dard = await login(state().owner, 'owner')
  expect((await api(dard, 'GET', `/businesses/${mine.body.business?.id ?? mine.body.id}`)).status).toBe(404)
  // Nothing changed on Dardania's side.
  const liria = (await list(dard, '/businesses')).find((b) => b.id === shops.liria.id)
  expect(liria.name).toBe('Kafe Liria')
  expect((await list(dard, '/products')).find((p) => p.id === peja.id).sale_price).toBe(16.8)
})

test('a Dardania email can’t be added to the other company (EMAIL_IN_USE)', async () => {
  const { staff, shopLogins } = state()
  const tok = await login(OTHER, 'owner')
  const t1 = await api(tok, 'POST', '/team', { name: 'Drita', email: staff.manager.email, role: 'manager' })
  expect(t1.status).toBe(409)
  expect(t1.body.error.code).toBe('EMAIL_IN_USE')
  const biz = (await list(tok, '/businesses'))[0]
  const t2 = await api(tok, 'POST', `/businesses/${biz.id}/contacts`, { email: shopLogins.liria[0].email })
  expect(t2.status).toBe(409)
  expect(t2.body.error.code).toBe('EMAIL_IN_USE')
  // Nor can one sign up again with it.
  expect((await api(null, 'POST', '/auth/signup', { email: staff.finance.email, password: 'Whatever-2026', name: 'X', company: 'X' })).status).toBe(400)
})

test('forged, stale and missing tokens are refused', async () => {
  const { owner, staff } = state()
  const tok = await login(owner, 'owner')
  const [h, p, s] = tok.split('.')
  // Change the payload (say, another membership) and keep the signature: refused.
  const payload = JSON.parse(Buffer.from(p, 'base64url').toString())
  payload.mid = 'someone-else'
  const forged = [h, Buffer.from(JSON.stringify(payload)).toString('base64url'), s].join('.')
  expect((await api(forged, 'GET', '/me')).status).toBe(401)
  // A token signed with another key: refused. None at all: refused.
  expect((await api(tok.slice(0, -4) + 'AAAA', 'GET', '/me')).status).toBe(401)
  expect((await api(null, 'GET', '/orders')).status).toBe(401)
  expect((await api('not-a-jwt', 'GET', '/orders')).status).toBe(401)
  // A password change signs every other session out (token version).
  const t1 = await login(staff.warehouse)
  const t2 = await login(staff.warehouse)
  expect((await api(t1, 'POST', '/auth/password', { currentPassword: staff.warehouse.password, newPassword: 'Magazina-2026-b' })).status).toBe(200)
  expect((await api(t2, 'GET', '/me')).status).toBe(401)
  const t3 = await login({ ...staff.warehouse, password: 'Magazina-2026-b' })
  expect((await api(t3, 'POST', '/auth/password', { currentPassword: 'Magazina-2026-b', newPassword: staff.warehouse.password })).status).toBe(200)
  // The wrong current password is refused.
  const t4 = await login(staff.warehouse)
  const wrong = await api(t4, 'POST', '/auth/password', { currentPassword: 'wrong-wrong', newPassword: 'Something-2026' })
  expect(wrong.status).toBe(400)
  expect((await api(t4, 'GET', '/me')).status).toBe(200) // and nothing changed: still signed in
})
