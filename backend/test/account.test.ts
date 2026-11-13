// account.test.ts — "delete my account" (required by the App Store and Google
// Play for apps that let people sign up) and "download all my data". The owner's
// deletion waits 30 days, can be cancelled, then removes the whole workspace and
// nothing else; a staff or client deletion anonymises that login at once and
// keeps the supplier's records intact. An owner who also works for another
// company is disabled there, so nobody dispatches to a login that can't sign in.
// The hourly pass that deletes them reports a failure to the operator.
// The export holds the workspace's own data and no secrets, for the Owner only.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll, vi } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { db } from '../src/db.ts'
import { runScheduledDeletions, scheduleDeletions } from '../src/workspace-data.ts'
import { runBilling, kosovoToday } from '../src/billing.ts'
import { addDays } from '../src/util.ts'

const FIXTURE = fileURLToPath(new URL('./fixture.ts', import.meta.url))
const reseed = () => execFileSync('node', [FIXTURE], { stdio: 'ignore' })

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any
let app: FastifyInstance
async function api(method: NonNullable<InjectOptions['method']>, url: string, { tok, body }: { tok?: string; body?: unknown } = {}): Promise<{ status: number; body: Json; headers: Record<string, unknown> }> {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (tok) headers.authorization = `Bearer ${tok}`
  const res = await app.inject({ method, url, headers, payload: body !== undefined ? JSON.stringify(body) : undefined })
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : {}, headers: res.headers }
}
const login = (email: string, password: string, portal?: string) => api('POST', '/auth/login', { body: { email, password, portal } })
const count = (sql: string, ...args: unknown[]) => (db.prepare(sql).get(...args) as { c: number }).c
const daysFromNow = (n: number) => new Date(Date.now() + n * 86_400_000)

describe('delete account', () => {
  beforeAll(async () => { reseed(); app = await buildApp({ logger: false }) })
  afterAll(async () => { await app?.close(); reseed() })

  test('the owner asks to delete their workspace: it waits 30 days, can be cancelled, then goes — and only it', async () => {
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
    expect(del.body.deleted).toBe('scheduled')
    expect(del.body.on).toBe(daysFromNow(30).toISOString().slice(0, 10))

    // For 30 days nothing is deleted: the workspace works, and the Owner sees the date.
    const me = (await api('GET', '/me', { tok: owner })).body
    expect(me.deletion.on).toBe(del.body.on)
    expect(count('SELECT COUNT(*) c FROM orders WHERE workspace_id = ?', wsId)).toBe(1)
    expect((await api('POST', '/orders', { tok: shop, body: { lines: [{ productId: prod.id, qty: 1 }] } })).status).toBe(200)
    expect((await api('GET', '/me', { tok: shop })).body.deletion).toBeUndefined()
    expect(runScheduledDeletions(daysFromNow(29))).toEqual([])

    // A paying workspace waiting to be deleted is billed no new month.
    db.prepare('UPDATE workspaces SET plan_price = 50, trial_ends_on = ?, paid_until = NULL WHERE id = ?').run(addDays(kosovoToday(), 2), wsId)
    runBilling()
    expect(count('SELECT COUNT(*) c FROM platform_invoices WHERE workspace_id = ?', wsId)).toBe(0)

    // Only the Owner may cancel; cancelling ends the wait, and the bill comes again.
    expect((await api('POST', '/auth/delete-account/cancel', { tok: shop })).status).toBe(403)
    expect((await api('POST', '/auth/delete-account/cancel', { tok: owner })).status).toBe(200)
    expect((await api('GET', '/me', { tok: owner })).body.deletion).toBeNull()
    expect(runScheduledDeletions(daysFromNow(31))).toEqual([])
    runBilling()
    expect(count('SELECT COUNT(*) c FROM platform_invoices WHERE workspace_id = ?', wsId)).toBe(1)
    expect(count("SELECT COUNT(*) c FROM activity_log WHERE workspace_id = ? AND kind IN ('workspace.deletion_requested', 'workspace.deletion_cancelled')", wsId)).toBe(2)

    // Asked again, and 30 days pass: now everything goes.
    expect((await api('POST', '/auth/delete-account', { tok: owner, body: { password: 'owner-pass-1', confirm: 'Gone SL' } })).body.deleted).toBe('scheduled')
    expect(runScheduledDeletions(daysFromNow(31))).toEqual([wsId])
    for (const t of ['workspaces WHERE id', 'orders WHERE workspace_id', 'products WHERE workspace_id', 'businesses WHERE workspace_id', 'workspace_members WHERE workspace_id', 'activity_log WHERE workspace_id']) {
      expect(count(`SELECT COUNT(*) c FROM ${t} = ?`, wsId), t).toBe(0)
    }
    expect((await api('GET', '/me', { tok: owner })).status).toBe(401)
    expect((await login('gone@newco.test', 'owner-pass-1')).status).toBe(401)
    expect((await login('sam@shopone.test', 'client-pass-1')).status).toBe(401)
    expect(count("SELECT COUNT(*) c FROM users WHERE email IN ('gone@newco.test', 'sam@shopone.test')")).toBe(0)
    // Magazin's own invoice to the company stays in the operator's books.
    expect(count('SELECT COUNT(*) c FROM platform_invoices WHERE workspace_id = ?', wsId)).toBe(1)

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
    expect((await api('POST', '/auth/delete-account', { tok: su.body.token, body: { password: 'owner-pass-1', confirm: 'Gone Two' } })).body.deleted).toBe('scheduled')
    // Was a foreign-key failure at commit: the deferred check undid the whole deletion, every hour.
    expect(runScheduledDeletions(daysFromNow(31))).toEqual([wsId])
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
    const wsId = (await api('GET', '/me', { tok: su.body.token })).body.workspace.id
    const me = db.prepare("SELECT id FROM users WHERE email = 'twohats@newco.test'").get() as { id: string }
    const leon = db.prepare("SELECT id FROM workspaces WHERE id != ? AND id IN (SELECT workspace_id FROM workspace_members WHERE role_key = 'manager') LIMIT 1").get(wsId) as { id: string }
    db.prepare("INSERT INTO workspace_members (id, workspace_id, user_id, member_type, role_key, status) VALUES (?, ?, ?, 'employee', 'finance', 'active')").run(`m2-${Date.now()}`, leon.id, me.id)
    expect((await api('POST', '/auth/delete-account', { tok: su.body.token, body: { password: 'owner-pass-1', confirm: 'Two Hats' } })).body.deleted).toBe('scheduled')
    expect(runScheduledDeletions(daysFromNow(31))).toEqual([wsId])
    expect((await login('twohats@newco.test', 'owner-pass-1', 'staff')).status).toBe(401)
    expect(db.prepare('SELECT name, password_hash FROM users WHERE id = ?').get(me.id)).toEqual({ name: 'Deleted user', password_hash: '!' })
    expect(db.prepare('SELECT status FROM workspace_members WHERE user_id = ? AND workspace_id = ?').get(me.id, leon.id)).toEqual({ status: 'disabled' })
  })

  test('the hourly pass says how many it deleted; one that fails is reported to the operator like a crash', async () => {
    const su = await api('POST', '/auth/signup', { body: { email: 'hourly@newco.test', password: 'owner-pass-1', name: 'Hana', company: 'Hourly SH' } })
    const wsId = (await api('GET', '/me', { tok: su.body.token })).body.workspace.id
    db.prepare("UPDATE workspaces SET deletion_requested_at = datetime('now', '-31 days') WHERE id = ?").run(wsId)
    const every = vi.spyOn(globalThis, 'setInterval').mockImplementation((() => ({ unref() {} })) as never)
    const logs: string[] = []
    try {
      scheduleDeletions((m) => logs.push(m))
      expect(logs).toEqual(['deleted 1 workspace(s) whose 30 days were over'])
      expect(count('SELECT COUNT(*) c FROM workspaces WHERE id = ?', wsId)).toBe(0)
      expect(every).toHaveBeenCalledWith(expect.any(Function), 60 * 60 * 1000)
      scheduleDeletions((m) => logs.push(m))                       // nothing due: nothing said
      expect(logs).toHaveLength(1)
      vi.spyOn(db, 'prepare').mockImplementationOnce(() => { throw new Error('disk I/O error') })
      scheduleDeletions((m) => logs.push(m))
      expect(logs.at(-1)).toBe('scheduled workspace deletion failed: disk I/O error')
    } finally { vi.restoreAllMocks() }
    expect(db.prepare("SELECT source, message FROM error_reports WHERE path = 'deletion'").get()).toEqual({ source: 'server', message: 'scheduled workspace deletion failed: disk I/O error' })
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

describe('download all my data', () => {
  beforeAll(async () => { reseed(); app = await buildApp({ logger: false }) })
  afterAll(async () => { await app?.close(); reseed() })

  test("the owner gets every table of their own workspace, with no other workspace's rows and no secrets", async () => {
    const other = (await api('POST', '/auth/signup', { body: { email: 'other@export.test', password: 'owner-pass-1', name: 'Olga', company: 'Other SL' } })).body
    await api('POST', '/products', { tok: other.token, body: { name: 'Their product', salePrice: 2, openingStock: 5 } })
    const owner = (await login('owner@leon.es', 'demo1234', 'owner')).body.token
    const wsId = (await api('GET', '/me', { tok: owner })).body.workspace.id

    const r = await api('GET', '/workspace/export', { tok: owner })
    expect(r.status).toBe(200)
    expect(String(r.headers['content-disposition'])).toMatch(/^attachment; filename="magazin-export-\d{4}-\d\d-\d\d\.json"$/)
    const x = r.body
    expect(x.format).toBe('magazin-export')
    expect(x.workspace.id).toBe(wsId)
    expect(x.orders.length).toBe(count('SELECT COUNT(*) c FROM orders WHERE workspace_id = ?', wsId))
    expect(x.order_lines.length).toBe(count('SELECT COUNT(*) c FROM order_lines l JOIN orders o ON o.id = l.order_id WHERE o.workspace_id = ?', wsId))
    expect(x.invoices.length).toBe(count('SELECT COUNT(*) c FROM invoices WHERE workspace_id = ?', wsId))
    expect(x.products.length).toBeGreaterThan(0)
    expect(x.people.find((p: Json) => p.email === 'owner@leon.es')?.member_type).toBe('owner')

    // Every table that belongs to a workspace is there.
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((t) => t.name)
      .filter((t) => (db.prepare(`PRAGMA table_info("${t}")`).all() as { name: string }[]).some((c) => c.name === 'workspace_id'))
      .filter((t) => !['workspaces', 'workspace_members', 'push_devices', 'idempotency_keys', 'counters', 'error_reports'].includes(t))
    for (const t of tables) expect(Array.isArray(x[t]), t).toBe(true)

    const text = JSON.stringify(x)
    expect(text).not.toContain(other.workspace.id)
    expect(text).not.toContain('Their product')
    expect(text).not.toContain('other@export.test')
    for (const key of ['password_hash', 'token_hash', 'token_version', 'fiscal_key']) expect(text).not.toContain(`"${key}"`)
    expect(count("SELECT COUNT(*) c FROM activity_log WHERE workspace_id = ? AND kind = 'workspace.exported'", wsId)).toBe(1)
  })

  test('staff and shops may not download it', async () => {
    for (const [email, portal] of [['marta@leon.es', 'staff'], ['nuria@leon.es', 'staff'], ['orders@barcremat.com', 'client']]) {
      const tok = (await login(email, 'demo1234', portal)).body.token
      expect((await api('GET', '/workspace/export', { tok })).status, email).toBe(403)
    }
    expect((await api('GET', '/workspace/export')).status).toBe(401)
  })
})
