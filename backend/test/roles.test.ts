// roles.test.ts — what each staff role may do with money and shops. The analytics
// dashboard (revenue, margin, receivables) needs fin.view. Shops and their portal
// logins are added and removed by the Owner and General Manager; credit limits
// and payment terms are Finance's. Each edit is checked field by field, and only
// fields whose value changes count, because the edit form sends the rest back.
// Team logins: only someone who holds all of a role's rights manages it (routes/team.ts).
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { db } from '../src/db.ts'
import { permsFor } from '../src/permissions.ts'
import { mayManage } from '../src/routes/team.ts'

const FIXTURE = fileURLToPath(new URL('./fixture.ts', import.meta.url))
const reseed = () => execFileSync('node', [FIXTURE], { stdio: 'ignore' })

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any
let app: FastifyInstance
async function api(method: NonNullable<InjectOptions['method']>, url: string, tok?: string, body?: unknown): Promise<{ status: number; body: Json }> {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (tok) headers.authorization = `Bearer ${tok}`
  const res = await app.inject({ method, url, headers, payload: body !== undefined ? JSON.stringify(body) : undefined })
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : {} }
}
const login = async (email: string, portal: string) => (await api('POST', '/auth/login', undefined, { email, password: 'demo1234', portal })).body.token as string
const stored = (id: string) => db.prepare('SELECT * FROM businesses WHERE id = ?').get(id) as Json

const CREDIT_ONLY = 'only Finance or the Owner can change credit limits and payment terms'
const DETAILS_ONLY = 'only the Owner or General Manager can change shop details'

describe('who may do what with money and shops', () => {
  let owner: string, manager: string, finance: string, warehouse: string, driver: string, shop: string
  let cremat: Json, lluna: Json
  beforeAll(async () => {
    reseed()
    app = await buildApp({ logger: false })
    ;[owner, manager, finance, warehouse, driver, shop] = await Promise.all([
      login('owner@leon.es', 'owner'), login('marta@leon.es', 'staff'), login('nuria@leon.es', 'staff'),
      login('sergi@leon.es', 'staff'), login('andreu@leon.es', 'staff'), login('aleix@barcremat.com', 'client'),
    ])
    const all = (await api('GET', '/businesses', owner)).body.businesses
    cremat = all.find((b: Json) => b.name === 'Bar Cremat')
    lluna = all.find((b: Json) => b.name === 'Cervecería Lluna')
  })
  afterAll(async () => { await app?.close(); reseed() })

  test('the analytics dashboard: owner, manager and finance read it; warehouse, drivers and shops get 403', async () => {
    for (const tok of [owner, manager, finance]) {
      const r = await api('GET', '/analytics/dashboard', tok)
      expect(r.status).toBe(200)
      expect(r.body).toHaveProperty('ar_outstanding')
    }
    for (const tok of [warehouse, driver, shop]) {
      const r = await api('GET', '/analytics/dashboard', tok)
      expect(r.status).toBe(403)
      expect(r.body).not.toHaveProperty('revenue')
    }
  })

  test('Finance changes credit limits and payment terms, and nothing else', async () => {
    const r = await api('PATCH', `/businesses/${cremat.id}`, finance, { creditLimit: 20000, paymentTermsDays: 60 })
    expect(r.status).toBe(200)
    expect(r.body.business).toEqual(expect.objectContaining({ credit_limit: 20000, payment_terms_days: 60 }))
    // The edit form sends the shop's unchanged details back: that is fine.
    const form = { name: cremat.name, city: cremat.city, tier: cremat.tier, contactName: cremat.contact_name, email: cremat.email, notes: '', creditLimit: 21000, paymentTermsDays: 60 }
    expect((await api('PATCH', `/businesses/${cremat.id}`, finance, form)).status).toBe(200)
    expect(stored(cremat.id).credit_limit).toBe(21000)
    // A changed detail is refused, and nothing in that request is saved.
    for (const change of [{ name: 'Bar Nou' }, { tier: 'Platinum' }, { notes: 'pays late' }, { phone: '+34 600 000 000' }]) {
      const refused = await api('PATCH', `/businesses/${cremat.id}`, finance, { ...change, creditLimit: 22000 })
      expect(refused.status, JSON.stringify(change)).toBe(403)
      expect(refused.body.error).toEqual(expect.objectContaining({ code: 'FORBIDDEN', message: DETAILS_ONLY }))
    }
    expect(stored(cremat.id)).toEqual(expect.objectContaining({ name: 'Bar Cremat', tier: cremat.tier, credit_limit: 21000 }))
  })

  test('Finance cannot add or remove shops, or see and create their portal logins', async () => {
    const add = await api('POST', '/businesses', finance, { name: 'Bar Finance', city: 'Barcelona' })
    expect(add.status).toBe(403)
    expect(db.prepare("SELECT COUNT(*) c FROM businesses WHERE name = 'Bar Finance'").get()).toEqual({ c: 0 })
    expect((await api('DELETE', `/businesses/${lluna.id}`, finance)).status).toBe(403)
    expect(stored(lluna.id).deleted_at).toBeNull()
    expect((await api('GET', `/businesses/${cremat.id}/contacts`, finance)).status).toBe(403)
    expect((await api('POST', `/businesses/${cremat.id}/contacts`, finance, { name: 'X', email: 'x.finance@barcremat.com', password: 'long-enough-1' })).status).toBe(403)
    expect(db.prepare("SELECT COUNT(*) c FROM users WHERE email = 'x.finance@barcremat.com'").get()).toEqual({ c: 0 })
  })

  test('the General Manager edits shop details but not credit', async () => {
    const r = await api('PATCH', `/businesses/${lluna.id}`, manager, { name: 'Cervecería Lluna Nova', notes: 'back door' })
    expect(r.status).toBe(200)
    expect(r.body.business).toEqual(expect.objectContaining({ name: 'Cervecería Lluna Nova', notes: 'back door' }))
    // Unchanged credit values sent back with the details are fine…
    const same = await api('PATCH', `/businesses/${lluna.id}`, manager, { city: 'Terrassa', creditLimit: lluna.credit_limit, paymentTermsDays: lluna.payment_terms_days })
    expect(same.status).toBe(200)
    expect(same.body.business.city).toBe('Terrassa')
    // …a changed one is refused, with nothing else in that request saved.
    for (const change of [{ creditLimit: lluna.credit_limit + 1000 }, { paymentTermsDays: 90 }]) {
      const refused = await api('PATCH', `/businesses/${lluna.id}`, manager, { ...change, city: 'Sabadell' })
      expect(refused.status, JSON.stringify(change)).toBe(403)
      expect(refused.body.error).toEqual(expect.objectContaining({ code: 'FORBIDDEN', message: CREDIT_ONLY }))
    }
    expect(stored(lluna.id)).toEqual(expect.objectContaining({ city: 'Terrassa', credit_limit: lluna.credit_limit, payment_terms_days: lluna.payment_terms_days }))
  })

  test('the General Manager adds a shop with no credit (Finance sets it), its portal login, and removes it', async () => {
    for (const terms of [{ creditLimit: 5000 }, { paymentTermsDays: 60 }]) {
      const refused = await api('POST', '/businesses', manager, { name: 'Bar Massa Crèdit', city: 'Reus', ...terms })
      expect(refused.status, JSON.stringify(terms)).toBe(403)
      expect(refused.body.error.message).toBe(CREDIT_ONLY)
    }
    expect(db.prepare("SELECT COUNT(*) c FROM businesses WHERE name = 'Bar Massa Crèdit'").get()).toEqual({ c: 0 })
    // The defaults may be sent as they are.
    const add = await api('POST', '/businesses', manager, { name: 'Bar Nou Manager', city: 'Reus', creditLimit: 0, paymentTermsDays: 30 })
    expect(add.status).toBe(200)
    expect(add.body.business).toEqual(expect.objectContaining({ credit_limit: 0, payment_terms_days: 30 }))
    const biz = add.body.business
    const login = await api('POST', `/businesses/${biz.id}/contacts`, manager, { name: 'Pep', email: 'pep@barnou.test', password: 'long-enough-1' })
    expect(login.status).toBe(200)
    expect((await api('GET', `/businesses/${biz.id}/contacts`, manager)).body.contacts.map((c: Json) => c.email)).toEqual(['pep@barnou.test'])
    // Finance then sets the credit.
    expect((await api('PATCH', `/businesses/${biz.id}`, finance, { creditLimit: 3000, paymentTermsDays: 14 })).status).toBe(200)
    expect((await api('DELETE', `/businesses/${biz.id}`, manager)).status).toBe(200)
  })

  test('warehouse and drivers change no shop', async () => {
    for (const tok of [warehouse, driver]) {
      expect((await api('PATCH', `/businesses/${cremat.id}`, tok, { creditLimit: 1 })).status).toBe(403)
      expect((await api('PATCH', `/businesses/${cremat.id}`, tok, { name: 'X' })).status).toBe(403)
      expect((await api('POST', '/businesses', tok, { name: 'X', city: 'Y' })).status).toBe(403)
      expect((await api('GET', `/businesses/${cremat.id}/contacts`, tok)).status).toBe(403)
    }
    expect((await api('PATCH', `/businesses/${cremat.id}`, shop, { creditLimit: 99999 })).status).toBe(403)
  })

  test('the owner does both, and an unchanged edit writes nothing', async () => {
    const add = await api('POST', '/businesses', owner, { name: 'Bar Owner', city: 'Vic', creditLimit: 9000, paymentTermsDays: 14 })
    expect(add.status).toBe(200)
    expect(add.body.business).toEqual(expect.objectContaining({ credit_limit: 9000, payment_terms_days: 14 }))
    const id = add.body.business.id
    const r = await api('PATCH', `/businesses/${id}`, owner, { name: 'Bar Owner II', creditLimit: 9500, paymentTermsDays: 30 })
    expect(r.body.business).toEqual(expect.objectContaining({ name: 'Bar Owner II', credit_limit: 9500, payment_terms_days: 30 }))
    const logged = () => (db.prepare("SELECT COUNT(*) c FROM activity_log WHERE kind = 'business.updated'").get() as { c: number }).c
    const before = logged()
    expect((await api('PATCH', `/businesses/${id}`, owner, { name: 'Bar Owner II', creditLimit: 9500 })).status).toBe(200)
    expect(logged()).toBe(before)
  })

  // A General Manager has adm.users, but a login with rights beyond their own
  // (Finance: payments, refunds, voids) is the Owner's to create or take over.
  test('a role may be managed only by someone who holds all of its rights; the Owner manages anyone', () => {
    const asManager = { memberType: 'employee' as const, perms: permsFor('manager') }
    expect(Object.fromEntries(['manager', 'finance', 'warehouse', 'driver', 'client', 'owner', 'wizard'].map((r) => [r, mayManage(asManager, r)])))
      .toEqual({ manager: true, finance: false, warehouse: false, driver: true, client: true, owner: false, wizard: false })
    expect(mayManage({ memberType: 'owner', perms: new Set() }, 'finance')).toBe(true)
  })

  test("team logins: a manager adds a driver, but can't create, reset, re-role or disable a Finance login", async () => {
    const members = async () => (await api('GET', '/team', owner)).body.members as Json[]
    const refused = (r: { status: number; body: Json }) => [r.status, r.body.error?.code]
    const team = await members()
    const nuria = team.find((m) => m.email === 'nuria@leon.es')!       // Finance
    const andreu = team.find((m) => m.email === 'andreu@leon.es')!     // Driver
    const boss = team.find((m) => m.member_type === 'owner')!

    expect(refused(await api('POST', '/team', manager, { name: 'Fin Two', email: 'fin2@leon.es', roleKey: 'finance' }))).toEqual([403, 'FORBIDDEN'])
    expect(db.prepare('SELECT COUNT(*) c FROM users WHERE email = ?').get('fin2@leon.es')).toEqual({ c: 0 })
    expect((await api('POST', '/team', manager, { name: 'Wh Two', email: 'wh2@leon.es', roleKey: 'warehouse' })).status).toBe(403) // adjusts and moves stock
    const drv = await api('POST', '/team', manager, { name: 'Driver Two', email: 'drv2@leon.es', roleKey: 'driver' })
    expect(drv.status).toBe(200)
    expect([drv.body.member.role_key, !!drv.body.tempPassword]).toEqual(['driver', true])

    expect(refused(await api('POST', `/members/${nuria.id}/reset-password`, manager))).toEqual([403, 'FORBIDDEN'])
    expect((await api('POST', `/members/${boss.id}/reset-password`, manager)).status).toBe(403)
    expect((await api('POST', `/members/${andreu.id}/reset-password`, manager)).status).toBe(200)

    expect(refused(await api('PATCH', `/team/${nuria.id}`, manager, { roleKey: 'driver' }))).toEqual([403, 'FORBIDDEN'])
    expect(refused(await api('PATCH', `/team/${nuria.id}`, manager, { status: 'disabled' }))).toEqual([403, 'FORBIDDEN'])
    expect(refused(await api('PATCH', `/team/${drv.body.member.id}`, manager, { roleKey: 'finance' }))).toEqual([403, 'FORBIDDEN'])
    expect((await api('PATCH', `/team/${drv.body.member.id}`, manager, { phone: '+34 600 111 222' })).status).toBe(200)
    expect(refused(await api('DELETE', `/team/${nuria.id}`, manager))).toEqual([403, 'FORBIDDEN'])
    expect((await members()).find((m) => m.id === nuria.id)).toMatchObject({ role_key: 'finance', status: 'active' })
    expect((await api('DELETE', `/team/${drv.body.member.id}`, manager)).status).toBe(200)

    // The Owner does all of it; a disabled Finance login stays the Owner's to bring back.
    const fin = await api('POST', '/team', owner, { name: 'Fin Three', email: 'fin3@leon.es', roleKey: 'finance' })
    expect(fin.status).toBe(200)
    expect((await api('POST', `/members/${fin.body.member.id}/reset-password`, owner)).status).toBe(200)
    expect((await api('DELETE', `/team/${fin.body.member.id}`, owner)).status).toBe(200)
    expect(refused(await api('POST', '/team', manager, { name: 'Fin Three', email: 'fin3@leon.es', roleKey: 'driver' }))).toEqual([403, 'FORBIDDEN'])
    expect((await api('POST', '/team', owner, { name: 'Fin Three', email: 'fin3@leon.es', roleKey: 'finance' })).status).toBe(200)
    // Without adm.users nobody gets this far.
    expect((await api('POST', '/team', finance, { name: 'X', email: 'x2@leon.es', roleKey: 'driver' })).status).toBe(403)
  })
})
