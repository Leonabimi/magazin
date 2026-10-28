// billing.test.ts — subscription billing (billing.ts, routes/billing.ts): the
// state of a plan day by day, the monthly invoice and its emails, read-only 14
// days after an unpaid due date, and who may see or change any of it.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { db } from '../src/db.ts'
import { outbox } from '../src/mail.ts'
import { addDays } from '../src/util.ts'
import { billingState, kosovoToday, monthEnd, runBilling } from '../src/billing.ts'
import { createOwnerWorkspace } from '../src/routes/auth.ts'

const FIXTURE = fileURLToPath(new URL('./fixture.ts', import.meta.url))
const reseed = () => execFileSync('node', [FIXTURE], { stdio: 'ignore' })

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any
let app: FastifyInstance
async function api(method: NonNullable<InjectOptions['method']>, url: string, { tok, body }: { tok?: string; body?: unknown } = {}): Promise<{ status: number; body: Json }> {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (tok) headers.authorization = `Bearer ${tok}`
  const res = await app.inject({ method, url, headers, payload: body !== undefined ? JSON.stringify(body) : undefined })
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : {} }
}
const login = async (email: string, portal?: string) => (await api('POST', '/auth/login', { body: { email, password: 'demo1234', portal } })).body.token as string

describe('a plan, day by day', () => {
  const plan = { plan_price: 49, trial_ends_on: '2026-10-31', paid_until: null, created_on: '2026-10-01' }
  test('trial, reminder a week before, overdue, read-only after 14 days', () => {
    expect(billingState(plan, '2026-10-15')).toEqual({ state: 'trial', dueOn: '2026-11-01', lockOn: '2026-11-16' })
    expect(billingState(plan, '2026-10-25').state).toBe('due_soon')
    expect(billingState(plan, '2026-10-31').state).toBe('due_soon')
    expect(billingState(plan, '2026-11-01').state).toBe('overdue')
    expect(billingState(plan, '2026-11-15').state).toBe('overdue')
    expect(billingState(plan, '2026-11-16').state).toBe('locked')
  })
  test('paid to the end of November: active until the next reminder', () => {
    const paid = { ...plan, paid_until: '2026-11-30' }
    expect(billingState(paid, '2026-11-16')).toMatchObject({ state: 'active', dueOn: '2026-12-01' })
    expect(billingState(paid, '2026-11-24').state).toBe('due_soon')
  })
  test('a free workspace is never due or locked', () => {
    expect(billingState({ ...plan, plan_price: 0 }, '2030-01-01').state).toBe('free')
  })
  test('months', () => {
    expect(monthEnd('2026-11-01')).toBe('2026-11-30')
    expect(monthEnd('2026-11-15')).toBe('2026-12-14')
    expect(monthEnd('2026-01-31')).toBe('2026-02-28')
    expect(monthEnd('2028-01-30')).toBe('2028-02-29')
    expect(monthEnd('2026-12-31')).toBe('2027-01-30')
  })
})

describe('billing through the API', () => {
  let op: string, owner: string, wsId: string
  const today = kosovoToday()
  beforeAll(async () => {
    reseed()
    process.env.MAIL_TRANSPORT = 'memory'
    process.env.OPERATOR_EMAILS = 'boss@platform.test'
    process.env.OPERATOR_IBAN = 'XK05 1212 0123 4567 8906'
    process.env.OPERATOR_BANK = 'Banka Test'
    process.env.OPERATOR_NAME = 'Magazin Test sh.p.k.'
    app = await buildApp({ logger: false })
    // As `npm run create-owner` does on the server: sign-up refuses operator emails.
    expect((await api('POST', '/auth/signup', { body: { email: 'boss@platform.test', password: 'operator-pass-1', name: 'Operator', company: 'Magazin Platform' } })).status).toBe(403)
    createOwnerWorkspace('boss@platform.test', 'operator-pass-1', 'Operator', 'Magazin Platform')
    op = (await api('POST', '/auth/login', { body: { email: 'boss@platform.test', password: 'operator-pass-1', portal: 'owner' } })).body.token
    owner = await login('owner@leon.es', 'owner')
    wsId = (await api('GET', '/me', { tok: owner })).body.workspace.id
  })
  afterAll(async () => {
    for (const k of ['MAIL_TRANSPORT', 'OPERATOR_EMAILS', 'OPERATOR_IBAN', 'OPERATOR_BANK', 'OPERATOR_NAME']) delete process.env[k]
    await app?.close()
    reseed()
  })
  beforeEach(() => { outbox.length = 0 })

  test('only the operator sees and changes clients; anyone else gets 404', async () => {
    const list = await api('GET', '/ops/clients', { tok: op })
    expect(list.status).toBe(200)
    const leon = list.body.clients.find((c: Json) => c.id === wsId)
    expect(leon).toMatchObject({ name: 'Leon Distribució SL', owner_email: 'owner@leon.es', state: 'free', plan_price: 0 })
    expect(leon.shops).toBeGreaterThan(0)
    expect((await api('GET', '/ops/clients', { tok: owner })).status).toBe(404)
    expect((await api('PATCH', `/ops/clients/${wsId}`, { tok: owner, body: { price: 0 } })).status).toBe(404)
    expect((await api('POST', '/ops/invoices/x/paid', { tok: owner })).status).toBe(404)
    // A free workspace has nothing due and is never invoiced.
    expect(runBilling(today)).toEqual([])
  })

  test('a price with a trial ending in 3 days: the invoice is issued and emailed, the owner sees it', async () => {
    const r = await api('PATCH', `/ops/clients/${wsId}`, { tok: op, body: { price: 49, trialEndsOn: addDays(today, 3) } })
    expect(r.status).toBe(200)
    expect(r.body.subscription).toMatchObject({ state: 'due_soon', price: 49, dueOn: addDays(today, 4) })
    const inv = r.body.subscription.openInvoice
    expect(inv).toMatchObject({ amount: 49, status: 'open', period_from: addDays(today, 4), due_on: addDays(today, 4) })
    expect(inv.number).toMatch(/^MZ-\d{4}-0001$/)
    expect(inv.buyer.name).toBe('Leon Distribució SL')
    expect(outbox).toHaveLength(1)
    expect(outbox[0].to).toBe('owner@leon.es')
    expect(outbox[0].text).toContain('XK05 1212 0123 4567 8906')

    const mine = await api('GET', '/billing', { tok: owner })
    expect(mine.body.subscription).toMatchObject({ state: 'due_soon', payTo: { iban: 'XK05 1212 0123 4567 8906', bank: 'Banka Test' } })
    expect(mine.body.invoices).toHaveLength(1)
    // Not twice.
    expect(runBilling(today)).toEqual([])
    const me = (await api('GET', '/me', { tok: owner })).body.billing
    expect(me).toMatchObject({ state: 'due_soon', dueOn: addDays(today, 4), invoice: { number: inv.number, amount: 49 } })

    const manager = await login('marta@leon.es', 'staff')
    expect((await api('GET', '/billing', { tok: manager })).status).toBe(403)
    // Staff only hear about it when the workspace is read-only.
    expect((await api('GET', '/me', { tok: manager })).body.billing).toMatchObject({ state: 'due_soon' })
    expect((await api('GET', '/me', { tok: manager })).body.billing.invoice).toBeUndefined()
  })

  test('unpaid 14 days after the due date: read-only for everyone in it, nothing deleted; paying opens it again', async () => {
    // The due date was 20 days ago.
    db.prepare('UPDATE workspaces SET trial_ends_on = ? WHERE id = ?').run(addDays(today, -21), wsId)
    db.prepare("UPDATE platform_invoices SET due_on = ?, period_from = ?, period_to = ? WHERE workspace_id = ? AND status = 'open'")
      .run(addDays(today, -20), addDays(today, -20), monthEnd(addDays(today, -20)), wsId)
    runBilling(today)
    expect(outbox.filter((m) => /overdue|vonuar/.test(m.subject))).toHaveLength(1)
    runBilling(today)
    expect(outbox.filter((m) => /overdue|vonuar/.test(m.subject))).toHaveLength(1)

    const products = (await api('GET', '/products', { tok: owner }))
    expect(products.status).toBe(200)
    const add = await api('POST', '/products', { tok: owner, body: { name: 'Water 1L', salePrice: 1.2 } })
    expect(add.status).toBe(402)
    expect(add.body.error.code).toBe('SUBSCRIPTION_LOCKED')
    const shop = await login('aleix@barcremat.com', 'client')
    const order = await api('POST', '/orders', { tok: shop, body: { lines: [{ productId: products.body.products[0].id, qty: 1 }] } })
    expect(order.body.error.code).toBe('SUBSCRIPTION_LOCKED')
    // Their own account still works.
    expect((await api('POST', '/auth/password', { tok: owner, body: { currentPassword: 'demo1234', newPassword: 'demo1234' } })).status).toBe(400)
    expect((await api('GET', '/me', { tok: owner })).body.billing.state).toBe('locked')

    // Another company is not affected.
    const other = (await api('POST', '/auth/signup', { body: { email: 'free@other.test', password: 'other-pass-1', name: 'Free', company: 'Free SH.P.K.' } })).body.token
    expect((await api('POST', '/products', { tok: other, body: { name: 'Juice', salePrice: 2 } })).status).toBe(200)

    const open = (await api('GET', `/ops/invoices?workspaceId=${wsId}`, { tok: op })).body.invoices.find((i: Json) => i.status === 'open')
    const paid = await api('POST', `/ops/invoices/${open.id}/paid`, { tok: op, body: { paidOn: today } })
    expect(paid.status).toBe(200)
    expect(paid.body.invoice).toMatchObject({ status: 'paid', paid_on: today })
    expect((await api('POST', '/products', { tok: owner, body: { name: 'Water 1L', salePrice: 1.2 } })).status).toBe(200)
    expect((await api('POST', `/ops/invoices/${open.id}/paid`, { tok: op })).body.error.code).toBe('NOT_OPEN')
    expect(db.prepare('SELECT paid_until FROM workspaces WHERE id = ?').get(wsId)!.paid_until).toBe(open.period_to)
  })

  test('an invoice issued by mistake is voided with a reason, never deleted, and issued again at the new price', async () => {
    db.prepare('UPDATE workspaces SET paid_until = ? WHERE id = ?').run(addDays(today, 2), wsId)
    runBilling(today)
    const open = (await api('GET', `/ops/invoices?workspaceId=${wsId}`, { tok: op })).body.invoices.find((i: Json) => i.status === 'open')
    expect(open.amount).toBe(49)
    expect((await api('POST', `/ops/invoices/${open.id}/void`, { tok: op, body: {} })).status).toBe(400)
    await api('PATCH', `/ops/clients/${wsId}`, { tok: op, body: { price: 39 } })
    const v = await api('POST', `/ops/invoices/${open.id}/void`, { tok: op, body: { reason: 'agreed a lower price' } })
    expect(v.body.invoice).toMatchObject({ status: 'void', void_reason: 'agreed a lower price' })
    runBilling(today)
    const all = (await api('GET', `/ops/invoices?workspaceId=${wsId}`, { tok: op })).body.invoices
    expect(all.find((i: Json) => i.id === open.id).status).toBe('void')
    expect(all.find((i: Json) => i.status === 'open').amount).toBe(39)
    // The owner doesn't see voided ones.
    expect((await api('GET', '/billing', { tok: owner })).body.invoices.some((i: Json) => i.status === 'void')).toBe(false)
  })

  test('bad input is refused', async () => {
    expect((await api('PATCH', `/ops/clients/${wsId}`, { tok: op, body: { price: -5 } })).status).toBe(400)
    expect((await api('PATCH', `/ops/clients/${wsId}`, { tok: op, body: { trialEndsOn: '31/12/2026' } })).status).toBe(400)
    expect((await api('PATCH', `/ops/clients/${wsId}`, { tok: op, body: {} })).status).toBe(400)
    expect((await api('PATCH', '/ops/clients/nope', { tok: op, body: { price: 1 } })).status).toBe(404)
  })

  test('the plan limits staff logins: the next one is refused, nobody is switched off', async () => {
    const manager = await login('marta@leon.es', 'staff')
    const invite = (tok: string, n: string) => api('POST', '/team', { tok, body: { name: n, email: `${n}@leon.es`, roleKey: 'driver' } })
    // The fixture has 10 staff. Room for one more.
    expect((await api('PATCH', `/ops/clients/${wsId}`, { tok: op, body: { staffLimit: 0 } })).status).toBe(400)
    expect((await api('PATCH', `/ops/clients/${wsId}`, { tok: op, body: { staffLimit: 2.5 } })).status).toBe(400)
    expect((await api('PATCH', `/ops/clients/${wsId}`, { tok: op, body: { staffLimit: 11 } })).body.subscription).toMatchObject({ staff: 10, staffLimit: 11 })
    expect((await api('GET', '/ops/clients', { tok: op })).body.clients.find((c: Json) => c.id === wsId)).toMatchObject({ staff: 10, staff_limit: 11 })
    const eleventh = await invite(owner, 'onze')
    expect(eleventh.status).toBe(200)
    const full = await invite(owner, 'dotze')
    expect(full.status).toBe(409)
    expect(full.body.error).toMatchObject({ code: 'STAFF_LIMIT', details: { limit: 11, staff: 11 } })
    expect((await invite(manager, 'dotze')).body.error.code).toBe('STAFF_LIMIT')
    expect((await api('GET', '/team', { tok: owner })).body.members.some((m: Json) => m.email === 'dotze@leon.es')).toBe(false)

    // A disabled login frees its place; turning it back on takes one again.
    const id = eleventh.body.member.id
    expect((await api('DELETE', `/team/${id}`, { tok: owner })).status).toBe(200)
    expect((await invite(owner, 'dotze')).status).toBe(200)
    const back = await api('PATCH', `/team/${id}`, { tok: owner, body: { status: 'active', roleKey: 'warehouse' } })
    expect(back.body.error?.code).toBe('STAFF_LIMIT')
    expect((await api('GET', '/team', { tok: owner })).body.members.find((m: Json) => m.id === id)).toMatchObject({ status: 'disabled', role_key: 'driver' })

    // A smaller plan switches nobody off; it only stops new logins.
    await api('PATCH', `/ops/clients/${wsId}`, { tok: op, body: { staffLimit: 5 } })
    const team = (await api('GET', '/team', { tok: owner })).body.members
    expect(team.filter((m: Json) => m.member_type === 'employee' && m.status !== 'disabled')).toHaveLength(11)
    expect((await api('GET', '/billing', { tok: owner })).body.subscription).toMatchObject({ staff: 11, staffLimit: 5 })
    expect((await invite(owner, 'tretze')).status).toBe(409)

    // No limit again.
    await api('PATCH', `/ops/clients/${wsId}`, { tok: op, body: { staffLimit: null } })
    expect((await invite(owner, 'tretze')).status).toBe(200)
  })
})
