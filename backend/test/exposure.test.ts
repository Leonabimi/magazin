// exposure.test.ts — what each login may read and change beyond tenant isolation:
// a shop never sees the distributor's purchase prices or its internal notes, a
// shop's login can't be turned into staff, a login shared with another workspace
// can't be renamed from here, and the dev DB viewer really is read-only.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { db } from '../src/db.ts'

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

describe('what a login can see and change', () => {
  let owner: string, manager: string, shop: string
  beforeAll(async () => {
    reseed()
    app = await buildApp({ logger: false })
    owner = await login('owner@leon.es', 'owner')
    manager = await login('marta@leon.es', 'staff')
    shop = await login('aleix@barcremat.com', 'client')
  })
  afterAll(async () => { await app?.close(); reseed() })

  test("a shop never gets the distributor's purchase prices or suppliers", async () => {
    const staff = (await api('GET', '/products', owner)).body.products
    expect(staff.some((p: Json) => p.cost_price > 0)).toBe(true)
    const mine = (await api('GET', '/products', shop)).body.products
    expect(mine.length).toBeGreaterThan(0)
    for (const p of mine) { expect(p).not.toHaveProperty('cost_price'); expect(p).not.toHaveProperty('supplier') }
    const one = (await api('GET', `/products/${mine[0].id}`, shop)).body.product
    expect(one).not.toHaveProperty('cost_price')
    expect((await api('GET', `/products/${mine[0].id}`, owner)).body.product).toHaveProperty('cost_price')
  })

  test("a shop doesn't read the supplier's internal notes about it", async () => {
    const own = (await api('GET', '/businesses', shop)).body.businesses[0]
    expect((await api('PATCH', `/businesses/${own.id}`, owner, { notes: 'pays late — no more credit' })).status).toBe(200)
    expect((await api('GET', `/businesses/${own.id}`, owner)).body.business.notes).toBe('pays late — no more credit')
    expect((await api('GET', '/businesses', shop)).body.businesses[0]).not.toHaveProperty('notes')
    const one = (await api('GET', `/businesses/${own.id}`, shop)).body.business
    expect(one).not.toHaveProperty('notes')
    expect(one.payment_terms_days).toBeGreaterThan(0) // its own terms stay visible
  })

  test("a shop's login can't be given a staff role", async () => {
    const own = (await api('GET', '/businesses', shop)).body.businesses[0]
    const contact = (await api('GET', `/businesses/${own.id}/contacts`, owner)).body.contacts[0]
    expect((await api('PATCH', `/team/${contact.id}`, manager, { roleKey: 'manager' })).status).toBe(404)
    const me = (await api('GET', '/me', shop)).body
    expect(me.role).toBe('client')
    expect(me.permissions).not.toContain('ord.approve')
    // Staff roles still change: by the Owner (a manager lacks Finance's rights, roles.test.ts).
    const nuria = (await api('GET', '/team', owner)).body.members.find((m: Json) => m.email === 'nuria@leon.es')
    expect((await api('PATCH', `/team/${nuria.id}`, manager, { roleKey: 'warehouse' })).status).toBe(403)
    const r = await api('PATCH', `/team/${nuria.id}`, owner, { roleKey: 'warehouse' })
    expect(r.status).toBe(200)
    expect(r.body.member.role_key).toBe('warehouse')
  })

  test('a login that also works for another workspace is not renamed from this one', async () => {
    const other = (await api('POST', '/auth/signup', undefined, { email: `rival-${Date.now()}@t.test`, password: 'secret-12', name: 'Rita', company: 'Rival SL' })).body
    // Another workspace can't add Leon's driver any more (EMAIL_IN_USE); older databases may still share one.
    expect((await api('POST', '/team', other.token, { name: 'Andreu', email: 'andreu@leon.es', roleKey: 'driver' })).status).toBe(409)
    db.prepare("INSERT INTO workspace_members (id, workspace_id, user_id, member_type, role_key, status) SELECT ?, ?, id, 'employee', 'driver', 'active' FROM users WHERE email = 'andreu@leon.es'")
      .run(`m-${Date.now()}`, other.workspace.id)
    const andreu = (await api('GET', '/team', owner)).body.members.find((m: Json) => m.email === 'andreu@leon.es')
    expect((await api('PATCH', `/team/${andreu.id}`, owner, { name: 'Renamed' })).status).toBe(403)
    expect((db.prepare("SELECT name FROM users WHERE email = 'andreu@leon.es'").get() as { name: string }).name).toBe('Andreu Mas')
    expect((await api('PATCH', `/team/${andreu.id}`, owner, { phone: '+34 600 000 000' })).status).toBe(200)
  })

  test('names cannot be blanked', async () => {
    const biz = (await api('GET', '/businesses', owner)).body.businesses[0]
    expect((await api('PATCH', `/businesses/${biz.id}`, owner, { name: '  ' })).status).toBe(400)
    const prod = (await api('GET', '/products', owner)).body.products[0]
    expect((await api('PATCH', `/products/${prod.id}`, owner, { name: '' })).status).toBe(400)
    expect((await api('PATCH', `/products/${prod.id}`, owner, { name: '  Fresh name  ' })).body.product.name).toBe('Fresh name')
  })
})

describe('dev DB viewer', () => {
  beforeAll(async () => { reseed(); app = await buildApp({ logger: false }) })
  afterAll(async () => { await app?.close(); reseed() })
  const query = (sql: string) => api('POST', '/_db/api/query', undefined, { sql })

  test('a query that writes is refused, however it starts', async () => {
    const before = (db.prepare('SELECT name FROM workspaces LIMIT 1').get() as { name: string }).name
    expect((await query("WITH x AS (SELECT 1) UPDATE workspaces SET name = 'changed'")).status).toBe(400)
    expect((await query("WITH x AS (SELECT 1) DELETE FROM activity_log")).status).toBe(400)
    expect((db.prepare('SELECT name FROM workspaces LIMIT 1').get() as { name: string }).name).toBe(before)
    expect((db.prepare('SELECT COUNT(*) c FROM activity_log').get() as { c: number }).c).toBeGreaterThan(0)
  })

  test('secrets stay redacted when the query renames or wraps them', async () => {
    for (const sql of ['SELECT email, password_hash AS p FROM users', 'SELECT substr(password_hash, 1, 20) AS h FROM users', 'SELECT * FROM users']) {
      const r = await query(sql)
      expect(r.status).toBe(200)
      expect(JSON.stringify(r.body.rows)).not.toContain('$argon2id')
    }
    expect((await query('SELECT email FROM users LIMIT 1')).body.rows[0].email).toContain('@')
  })
})
