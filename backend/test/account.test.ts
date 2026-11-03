// account.test.ts — "delete my account" (required by the App Store and Google
// Play for apps that let people sign up). The owner's deletion removes the
// whole workspace and nothing else; a staff or client deletion anonymises
// that login and keeps the supplier's records intact. An owner who also works for
// another company is disabled there, so nobody dispatches to a login that can't sign in.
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
async function api(method: NonNullable<InjectOptions['method']>, url: string, { tok, body }: { tok?: string; body?: unknown } = {}): Promise<{ status: number; body: Json }> {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (tok) headers.authorization = `Bearer ${tok}`
  const res = await app.inject({ method, url, headers, payload: body !== undefined ? JSON.stringify(body) : undefined })
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : {} }
}
const login = (email: string, password: string, portal?: string) => api('POST', '/auth/login', { body: { email, password, portal } })
const count = (sql: string, ...args: unknown[]) => (db.prepare(sql).get(...args) as { c: number }).c

describe('delete account', () => {
  beforeAll(async () => { reseed(); app = await buildApp({ logger: false }) })
  afterAll(async () => { await app?.close(); reseed() })

  test('owner deletes their workspace — and only theirs', async () => {
    const su = await api('POST', '/auth/signup', { body: { email: 'gone@newco.test', password: 'owner-pass-1', name: 'Gina', company: 'Gone SL' } })
    expect(su.status).toBe(200)
    const owner = su.body.token
    const wsId = (await api('GET', '/me', { tok: owner })).body.workspace.id

    // Some data: a product, a client with a portal login and an order, and a
    // driver who also works for another workspace (Leon's andreu).
    const prod = (await api('POST', '/products', { tok: owner, body: { name: 'Water 1L', salePrice: 1.2, openingStock: 50 } })).body.product
    const biz = (await api('POST', '/businesses', { tok: owner, body: { name: 'Shop One' } })).body.business
    expect((await api('POST', `/businesses/${biz.id}/contacts`, { tok: owner, body: { name: 'Sam', email: 'sam@shopone.test', password: 'client-pass-1' } })).status).toBe(200)
    // A login another workspace made can't be added any more (EMAIL_IN_USE); databases
    // from before that rule may still share one.
    expect((await api('POST', '/team', { tok: owner, body: { name: 'Andreu', email: 'andreu@leon.es', roleKey: 'driver' } })).status).toBe(409)
    db.prepare("INSERT INTO workspace_members (id, workspace_id, user_id, member_type, role_key, status) SELECT ?, ?, id, 'employee', 'driver', 'active' FROM users WHERE email = 'andreu@leon.es'")
      .run(`m-${Date.now()}`, wsId)
    const shop = (await login('sam@shopone.test', 'client-pass-1', 'client')).body.token
    expect((await api('POST', '/orders', { tok: shop, body: { lines: [{ productId: prod.id, qty: 2 }] } })).status).toBe(200)

    const leonOrders = count('SELECT COUNT(*) c FROM orders WHERE workspace_id != ?', wsId)

    // Wrong password or wrong workspace name: nothing happens.
    expect((await api('POST', '/auth/delete-account', { tok: owner, body: { password: 'nope', confirm: 'Gone SL' } })).status).toBe(400)
    expect((await api('POST', '/auth/delete-account', { tok: owner, body: { password: 'owner-pass-1', confirm: 'Other' } })).status).toBe(400)
    expect(count('SELECT COUNT(*) c FROM orders WHERE workspace_id = ?', wsId)).toBe(1)

    const del = await api('POST', '/auth/delete-account', { tok: owner, body: { password: 'owner-pass-1', confirm: 'gone sl' } })
    expect(del.status).toBe(200)
    expect(del.body.deleted).toBe('workspace')

    for (const t of ['workspaces WHERE id', 'orders WHERE workspace_id', 'products WHERE workspace_id', 'businesses WHERE workspace_id', 'workspace_members WHERE workspace_id', 'activity_log WHERE workspace_id']) {
      expect(count(`SELECT COUNT(*) c FROM ${t} = ?`, wsId), t).toBe(0)
    }
    expect((await api('GET', '/me', { tok: owner })).status).toBe(401)
    expect((await login('gone@newco.test', 'owner-pass-1')).status).toBe(401)
    expect((await login('sam@shopone.test', 'client-pass-1')).status).toBe(401)
    expect(count("SELECT COUNT(*) c FROM users WHERE email IN ('gone@newco.test', 'sam@shopone.test')")).toBe(0)

    // The other workspace is untouched, and so is the login it shares.
    expect(count('SELECT COUNT(*) c FROM orders WHERE workspace_id != ?', wsId)).toBe(leonOrders)
    expect((await login('andreu@leon.es', 'demo1234', 'staff')).status).toBe(200)
  })

  test("a deleted workspace's login that another company's records still name is anonymised, not deleted", async () => {
    const su = await api('POST', '/auth/signup', { body: { email: 'gone2@newco.test', password: 'owner-pass-1', name: 'Gent', company: 'Gone Two' } })
    const wsId = (await api('GET', '/me', { tok: su.body.token })).body.workspace.id
    // Marta approved orders at Leon, left Leon, and now works only for Gone Two.
    const marta = db.prepare("SELECT id FROM users WHERE email = 'marta@leon.es'").get() as { id: string }
    db.prepare('DELETE FROM workspace_members WHERE user_id = ?').run(marta.id)
    db.prepare("INSERT INTO workspace_members (id, workspace_id, user_id, member_type, role_key, status) VALUES (?, ?, ?, 'employee', 'manager', 'active')").run(`m-${Date.now()}`, wsId, marta.id)
    const approvedByHer = count('SELECT COUNT(*) c FROM orders WHERE approved_by = ?', marta.id)
    expect(approvedByHer).toBeGreaterThan(0)
    const del = await api('POST', '/auth/delete-account', { tok: su.body.token, body: { password: 'owner-pass-1', confirm: 'Gone Two' } })
    expect(del.status).toBe(200)                       // was a 500: the deferred check undid the whole deletion
    expect(count('SELECT COUNT(*) c FROM workspaces WHERE id = ?', wsId)).toBe(0)
    // Leon's order still says who approved it; the login itself can't be used and says nothing about her.
    expect(count('SELECT COUNT(*) c FROM orders WHERE approved_by = ?', marta.id)).toBe(approvedByHer)
    const row = db.prepare('SELECT email, name, password_hash FROM users WHERE id = ?').get(marta.id) as { email: string; name: string; password_hash: string }
    expect(row.email).not.toBe('marta@leon.es')
    expect(row.password_hash).toBe('!')
    expect((await login('marta@leon.es', 'demo1234')).status).toBe(401)
  })

  test('an owner who also works for another company: their login goes, and that company sees them as disabled, not active', async () => {
    const su = await api('POST', '/auth/signup', { body: { email: 'twohats@newco.test', password: 'owner-pass-1', name: 'Dua', company: 'Two Hats' } })
    const me = db.prepare("SELECT id FROM users WHERE email = 'twohats@newco.test'").get() as { id: string }
    const leon = db.prepare("SELECT id FROM workspaces WHERE id != ? AND id IN (SELECT workspace_id FROM workspace_members WHERE role_key = 'manager') LIMIT 1").get((await api('GET', '/me', { tok: su.body.token })).body.workspace.id) as { id: string }
    db.prepare("INSERT INTO workspace_members (id, workspace_id, user_id, member_type, role_key, status) VALUES (?, ?, ?, 'employee', 'finance', 'active')").run(`m2-${Date.now()}`, leon.id, me.id)
    const del = await api('POST', '/auth/delete-account', { tok: su.body.token, body: { password: 'owner-pass-1', confirm: 'Two Hats' } })
    expect(del.status).toBe(200)
    expect((await login('twohats@newco.test', 'owner-pass-1', 'staff')).status).toBe(401)
    expect(db.prepare('SELECT name, password_hash FROM users WHERE id = ?').get(me.id)).toEqual({ name: 'Deleted user', password_hash: '!' })
    expect(db.prepare('SELECT status FROM workspace_members WHERE user_id = ? AND workspace_id = ?').get(me.id, leon.id)).toEqual({ status: 'disabled' })
  })

  test('a driver deletes their login; the deliveries they made stay on record', async () => {
    const owner = (await login('owner@leon.es', 'demo1234', 'owner')).body.token
    const ivet = (await login('ivet@leon.es', 'demo1234', 'staff')).body.token
    const ivetId = db.prepare<[string], { id: string }>('SELECT id FROM users WHERE email = ?').get('ivet@leon.es')!.id
    const ordersBefore = (await api('GET', '/orders', { tok: owner })).body.orders.length

    expect((await api('POST', '/auth/delete-account', { tok: ivet, body: { password: 'wrong' } })).status).toBe(400)
    const del = await api('POST', '/auth/delete-account', { tok: ivet, body: { password: 'demo1234' } })
    expect(del.status).toBe(200)
    expect(del.body.deleted).toBe('login')

    expect((await api('GET', '/me', { tok: ivet })).status).toBe(401)
    expect((await login('ivet@leon.es', 'demo1234')).status).toBe(401)
    const u = db.prepare<[string], { name: string; email: string; phone: string | null }>('SELECT name, email, phone FROM users WHERE id = ?').get(ivetId)!
    expect(u.name).toBe('Deleted user')
    expect(u.email).not.toContain('ivet')
    expect(u.phone).toBeNull()
    expect((await api('GET', '/orders', { tok: owner })).body.orders.length).toBe(ordersBefore)
    // The email is free again: the owner can invite a new person with it.
    expect((await api('POST', '/team', { tok: owner, body: { name: 'Ivet Again', email: 'ivet@leon.es', roleKey: 'driver' } })).status).toBe(200)
  })
})
