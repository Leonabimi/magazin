// flow/16-platform.spec.js — whoever runs the server (OPERATOR_EMAILS): an owner
// login made with `npm run create-owner`, Platform → Clients with every
// company, a monthly price for a third company (its invoice goes out, the
// company sees it under Workspace settings, Mark paid), a company 14+ days late
// becomes read-only (402) without losing anything, and app errors reported to
// the server are listed and marked fixed. Nobody else sees Platform (404).
import { test, expect } from '@playwright/test'
import { api, get, list, save, state, signIn, nav, navLabels, watch, toast, field, backendScript, day } from './lib.js'

test.describe.configure({ mode: 'serial' })

const OPS = { email: 'ops@magazin.test', name: 'Operatori', company: 'Magazin Ops' }
const SHOP3 = { name: 'Blerta Morina', email: 'owner@kosovapije.test', password: 'KosovaPije-2026', company: 'Kosova Pije' }
const login = async (p, portal = 'owner') => (await api(null, 'POST', '/auth/login', { email: p.email, password: p.password, portal })).body.token

test('the operator login is made on the server, and only it sees Platform', async ({ page }) => {
  const w = watch(page)
  const out = backendScript('src/create-owner.ts', [OPS.email, OPS.name, OPS.company])
  const temp = out.match(/Temporary password: (\S+)/)[1]
  expect(temp.length).toBeGreaterThanOrEqual(8)
  // A third company, to put on a paid plan.
  const s3 = await api(null, 'POST', '/auth/signup', { ...SHOP3, acceptTerms: true })
  expect(s3.status).toBe(200)

  await signIn(page, 'owner', OPS.email, temp)
  // Made on the server: the terms are asked on the first sign-in, and can't be skipped.
  const gate = page.getByRole('dialog', { name: 'Terms of service and privacy' })
  await expect(gate).toBeVisible()
  await expect(gate.getByRole('button', { name: 'Accept and continue' })).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(gate).toBeVisible()
  await gate.locator('.terms-check input').check()
  await gate.getByRole('button', { name: 'Accept and continue' }).click()
  await expect(gate).toBeHidden()
  expect(await navLabels(page)).toContain('Platform')
  await nav(page, 'Platform')
  await expect(page.getByRole('heading', { name: 'Clients' })).toBeVisible()
  await expect(page.getByRole('group', { name: 'Platform' }).getByRole('button', { name: 'Errors' })).toBeVisible()
  for (const c of [state().owner.company, SHOP3.company]) await expect(page.locator('.plat-client', { hasText: c })).toBeVisible()
  await expect(page.locator('.plat-client', { hasText: state().owner.company })).toContainText('No price set: free, never invoiced')
  // Everyone else: no Platform, and 404 on its endpoints.
  for (const who of [state().owner, SHOP3]) {
    const t = await login(who)
    expect((await api(t, 'GET', '/ops/clients')).status).toBe(404)
    expect((await api(t, 'GET', '/ops/errors')).status).toBe(404)
  }
  save({ ops: { ...OPS, password: temp }, shop3: SHOP3 })
  w.check()
})

test('a monthly price: the invoice goes out, the company sees it, the operator marks it paid', async ({ page, browser }) => {
  const w = watch(page)
  page.on('dialog', (d) => d.accept())
  const { ops } = state()
  await signIn(page, 'owner', ops.email, ops.password)
  await nav(page, 'Platform')
  const card = page.locator('.plat-client', { hasText: SHOP3.company })
  await card.getByRole('button', { name: 'Plan' }).click()
  await field(card, 'Monthly price (VAT included)').fill('49')
  await field(card, 'Note (only you see it)').fill('Plani bazë · deri 10 punonjës')
  await card.getByRole('button', { name: 'Save' }).click()
  await toast(page, `Plan saved for ${SHOP3.company}`)
  await expect(card).toContainText('€49.00 a month')
  // No trial, nothing paid: the first month starts today and its invoice is out.
  await expect(card.locator('.plat-inv')).toContainText('€49.00')
  const clients = await get(await login(ops), '/ops/clients')
  const c = (clients.clients ?? Object.values(clients).find(Array.isArray)).find((x) => x.name === SHOP3.company)
  expect(c.openInvoice).toBeTruthy()
  expect(c.openInvoice.amount).toBe(49)

  // The company's Owner sees the invoice to pay, with the operator's IBAN.
  const ctx = await browser.newContext()
  const p = await ctx.newPage()
  const w2 = watch(p)
  await signIn(p, 'owner', SHOP3.email, SHOP3.password)
  await nav(p, 'Workspace settings')
  await expect(p.getByText(`Invoice ${c.openInvoice.number}: €49.00`)).toBeVisible()
  await expect(p.getByText(`Pay by bank transfer and write ${c.openInvoice.number} in the description.`)).toBeVisible()
  const billing = await get(await login(SHOP3), '/billing')
  expect(billing.invoices).toHaveLength(1)
  expect(JSON.stringify(billing.subscription)).toContain('XK05')
  w2.check()
  await ctx.close()
  // Staff of that company can't read its billing.
  // (Mark paid.)
  await card.getByRole('button', { name: 'Mark paid' }).click()
  await toast(page, `${c.openInvoice.number} marked paid`)
  await expect(card.locator('.plat-inv')).toHaveCount(0)
  const after = (await get(await login(SHOP3), '/billing'))
  expect(after.invoices[0].status).toBe('paid')
  expect(after.subscription.state).toBe('active')
  save({ shop3: { ...SHOP3, workspaceId: c.id } })
  w.check()
})

test('14+ days late: the company becomes read-only, keeps everything, and opens again when paid', async ({ page }) => {
  const w = watch(page, { allow4xx: [/./] })
  const { ops, shop3 } = state()
  const opsTok = await login(ops)
  const t3 = await login(SHOP3)
  // Something to keep: a product.
  expect((await api(t3, 'POST', '/products', { name: 'Ujë provë', salePrice: 1, sku: 'KP-1' })).status).toBe(200)
  // Paid until 40 days ago: the invoice since then is long overdue.
  expect((await api(opsTok, 'PATCH', `/ops/clients/${shop3.workspaceId}`, { paidUntil: day(-40) })).status).toBe(200)
  const locked = await api(t3, 'POST', '/products', { name: 'More', salePrice: 1, sku: 'KP-2' })
  expect(locked.status).toBe(402)
  expect(locked.body.error.code).toBe('SUBSCRIPTION_LOCKED')
  // Reading still works; nothing was deleted; signing in and out still works.
  expect((await list(t3, '/products')).map((p) => p.sku)).toEqual(['KP-1'])
  expect((await api(null, 'POST', '/auth/login', { email: SHOP3.email, password: SHOP3.password, portal: 'owner' })).status).toBe(200)
  await signIn(page, 'owner', SHOP3.email, SHOP3.password)
  await expect(page.getByText(/Read-only: the Magazin invoice/)).toBeVisible()
  // Paid: open again.
  expect((await api(opsTok, 'PATCH', `/ops/clients/${shop3.workspaceId}`, { paidUntil: day(25) })).status).toBe(200)
  expect((await api(t3, 'POST', '/products', { name: 'More', salePrice: 1, sku: 'KP-2' })).status).toBe(200)
  // Dardania, on no plan, was never affected.
  expect((await api(await login(state().owner), 'GET', '/billing')).body.subscription.state).toBe('free')
  w.check()
})

test('an app error reaches the operator, who marks it fixed', async ({ page }) => {
  const w = watch(page)
  const { ops } = state()
  const t3 = await login(SHOP3)
  const msg = `TypeError: e2e-flow crash ${Date.now()}`
  const r = await api(t3, 'POST', '/errors', { message: msg, stack: 'at Products (products.tsx:1:1)', path: '/inventory', version: 'e2e' })
  expect(r.status).toBe(202)
  await signIn(page, 'owner', ops.email, ops.password)
  await nav(page, 'Platform')
  await page.getByRole('group', { name: 'Platform' }).getByRole('button', { name: 'Errors' }).click()
  await expect(page.getByRole('heading', { name: 'Errors' })).toBeVisible()
  const row = page.locator('.plat-card', { hasText: 'Errors' }).locator('div', { hasText: msg }).last()
  await expect(row).toBeVisible()
  await expect(page.locator('.plat-card', { hasText: 'Errors' })).toContainText(SHOP3.company)
  await page.locator('.plat-card', { hasText: 'Errors' }).getByRole('button', { name: 'Mark fixed' }).first().click()
  await toast(page, 'Marked as fixed')
  const open = await get(await login(ops), '/ops/errors')
  expect(JSON.stringify(open)).not.toContain(msg)
  w.check()
})
