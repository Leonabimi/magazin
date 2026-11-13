// errors.test.ts — crashes are kept for the operator and emailed at most hourly
// (errors.ts), those outside any request too (then an uncaught one restarts the
// server), the app reports its own (POST /errors), and only the logins in
// OPERATOR_EMAILS read the list (routes/ops.ts).
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { db } from '../src/db.ts'
import { outbox } from '../src/mail.ts'
import { fingerprint, pruneErrors, recordError, watchProcess } from '../src/errors.ts'
import { requireAuth } from '../src/auth.ts'

const FIXTURE = fileURLToPath(new URL('./fixture.ts', import.meta.url))
const reseed = () => execFileSync('node', [FIXTURE], { stdio: 'ignore' })

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any
let app: FastifyInstance
async function api(method: NonNullable<InjectOptions['method']>, url: string, { tok, body, ip }: { tok?: string; body?: unknown; ip?: string } = {}): Promise<{ status: number; body: Json }> {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (tok) headers.authorization = `Bearer ${tok}`
  const res = await app.inject({ method, url, headers, payload: body !== undefined ? JSON.stringify(body) : undefined, remoteAddress: ip })
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : {} }
}
const login = async (email: string, portal?: string) => (await api('POST', '/auth/login', { body: { email, password: 'demo1234', portal } })).body.token as string
const errors = () => db.prepare('SELECT * FROM error_reports ORDER BY first_at').all() as Json[]

describe('fingerprints', () => {
  test('numbers, ids and codes do not make a new error; another place does', () => {
    const a = fingerprint('server', 'Order ORD-30157 not found for 3f2b1c4d-1111-2222-3333-444455556666', 'Error\n    at f (/app/src/x.ts:10:5)', 'GET /orders/:id')
    const b = fingerprint('server', 'Order ORD-30999 not found for 9a9a9a9a-1111-2222-3333-444455556666', 'Error\n    at f (/app/src/x.ts:12:7)', 'GET /orders/:id')
    const c = fingerprint('server', 'Order ORD-30157 not found for x', 'Error\n    at g (/app/src/y.ts:10:5)', 'GET /orders/:id')
    expect(a).toBe(b)
    expect(a).not.toBe(c)
    // A new build of the app (another bundle hash) is still the same place.
    expect(fingerprint('app', 'x is undefined', 'f@https://a.test/assets/index-BcPwydKO.js:1:200'))
      .toBe(fingerprint('app', 'x is undefined', 'f@https://a.test/assets/index-Zz9Yy8Xx.js:1:300'))
  })
})

describe('error reports', () => {
  let owner: string
  beforeAll(async () => {
    reseed()
    process.env.MAIL_TRANSPORT = 'memory'
    process.env.ALERT_EMAIL = 'ops@magazin.test'
    process.env.OPERATOR_EMAILS = ' Owner@Leon.es , someone@else.test'
    app = await buildApp({ logger: false })
    let n = 0
    app.get('/boom/:id', { preHandler: requireAuth }, async () => { throw new Error(`database exploded ${++n}`) })
    owner = await login('owner@leon.es', 'owner')
  })
  afterAll(async () => {
    for (const k of ['MAIL_TRANSPORT', 'ALERT_EMAIL', 'OPERATOR_EMAILS']) delete process.env[k]
    await app?.close()
    reseed()
  })
  beforeEach(() => { outbox.length = 0 })

  test('a server crash answers 500 without details, is kept once with a count, and emails once an hour', async () => {
    const r = await api('GET', '/boom/1', { tok: owner })
    expect(r.status).toBe(500)
    expect(r.body.error).toEqual({ code: 'INTERNAL', message: 'internal server error' })
    await api('GET', '/boom/2', { tok: owner })
    const rows = errors()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ source: 'server', count: 2, path: 'GET /boom/:id' })
    expect(rows[0].message).toMatch(/^database exploded/)
    expect(outbox).toHaveLength(1)
    expect(outbox[0].to).toBe('ops@magazin.test')
    expect(outbox[0].subject).toContain('database exploded')

    // An hour later the next one alerts again.
    db.prepare("UPDATE error_reports SET emailed_at = datetime('now', '-61 minutes')").run()
    await api('GET', '/boom/3', { tok: owner })
    expect(outbox).toHaveLength(2)
    expect(outbox[1].text).toContain('seen 3 times')
  })

  test('the app reports its own errors, signed in or not; nonsense and floods are refused', async () => {
    const anon = await api('POST', '/errors', { body: { message: 'Cannot read properties of undefined', stack: 'at x (index-AAAA1111.js:1:2)', path: '/#orders', version: 'AAAA1111' } })
    expect(anon.status).toBe(202)
    const driver = await login('andreu@leon.es', 'staff')
    await api('POST', '/errors', { tok: driver, body: { message: 'Driver screen broke' } })
    const app2 = errors().find((e) => e.message === 'Driver screen broke')
    expect(app2.source).toBe('app')
    expect(app2.workspace_id).toBeTruthy()
    expect(app2.user_id).toBeTruthy()
    expect((await api('POST', '/errors', { body: { stack: 'no message' } })).status).toBe(400)

    let last = 0
    for (let i = 0; i < 31; i++) last = (await api('POST', '/errors', { ip: '10.9.9.9', body: { message: `flood ${i}` } })).status
    expect(last).toBe(429)
  })

  test('only the operators read the list; anyone else gets 404', async () => {
    const list = await api('GET', '/ops/errors', { tok: owner })
    expect(list.status).toBe(200)
    expect(list.body.errors.length).toBeGreaterThan(0)
    expect(list.body.errors.find((e: Json) => e.source === 'server').workspace_name).toBe('Leon Distribució SL')
    expect((await api('GET', '/me', { tok: owner })).body.operator).toBe(true)

    const manager = await login('marta@leon.es', 'staff')
    expect((await api('GET', '/me', { tok: manager })).body.operator).toBe(false)
    expect((await api('GET', '/ops/errors', { tok: manager })).status).toBe(404)
    const other = (await api('POST', '/auth/signup', { body: { email: 'boss@other.test', password: 'other-pass-1', name: 'Other', company: 'Other SH.P.K.' } })).body.token
    expect((await api('GET', '/ops/errors', { tok: other })).status).toBe(404)
    expect((await api('POST', `/ops/errors/${list.body.errors[0].id}/resolve`, { tok: other })).status).toBe(404)
    expect((await api('GET', '/ops/errors')).status).toBe(401)
  })

  test('nobody can sign up or be invited as an operator, and a staff login with that email is no operator', async () => {
    const su = await api('POST', '/auth/signup', { body: { email: 'Someone@Else.test', password: 'grab-it-123', name: 'X', company: 'X' } })
    expect(su.status).toBe(403)
    expect((await api('POST', '/team', { tok: owner, body: { name: 'X', email: 'someone@else.test', roleKey: 'driver', password: 'grab-it-123' } })).status).toBe(403)
    const biz = (await api('GET', '/businesses', { tok: owner })).body.businesses[0]
    expect((await api('POST', `/businesses/${biz.id}/contacts`, { tok: owner, body: { email: 'someone@else.test', password: 'grab-it-123' } })).status).toBe(403)

    process.env.OPERATOR_EMAILS = 'owner@leon.es,marta@leon.es'
    const manager = await login('marta@leon.es', 'staff')
    expect((await api('GET', '/me', { tok: manager })).body.operator).toBe(false)
    expect((await api('GET', '/ops/errors', { tok: manager })).status).toBe(404)
    process.env.OPERATOR_EMAILS = ' Owner@Leon.es , someone@else.test'
  })

  test('"Mark fixed" hides it until it happens again', async () => {
    const id = errors().find((e) => e.source === 'server').id
    expect((await api('POST', `/ops/errors/${id}/resolve`, { tok: owner })).status).toBe(200)
    expect((await api('GET', '/ops/errors', { tok: owner })).body.errors.some((e: Json) => e.id === id)).toBe(false)
    expect((await api('GET', '/ops/errors?all=1', { tok: owner })).body.errors.find((e: Json) => e.id === id).resolved_at).toBeTruthy()
    await api('GET', '/boom/9', { tok: owner })
    expect((await api('GET', '/ops/errors', { tok: owner })).body.errors.find((e: Json) => e.id === id).resolved_at).toBeNull()
    expect((await api('POST', '/ops/errors/nope/resolve', { tok: owner })).status).toBe(404)
  })

  test('crashes outside any request are kept; after an uncaught one the server exits; recording never throws', () => {
    // The handlers watchProcess installs, called directly (not raised in the test runner's own process).
    const handlers: Record<string, (e: unknown) => void> = {}
    const on = vi.spyOn(process, 'on').mockImplementation(((event: string, f: (e: unknown) => void) => { handlers[event] = f; return process }) as typeof process.on)
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as typeof process.exit)
    vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval'] })
    try {
      const logged: string[] = []
      const log = { error: (_o: object, msg: string) => { logged.push(msg) } }
      watchProcess(log)
      handlers.unhandledRejection('the nightly job gave up')
      handlers.unhandledRejection(new Error('the backup timer failed'))
      handlers.uncaughtException(new Error('a timer blew up'))
      expect(logged).toEqual(['unhandled rejection', 'unhandled rejection', 'uncaught exception'])
      const background = errors().filter((e) => e.path === 'background')
      expect(background.map((e) => e.message).sort()).toEqual(['a timer blew up', 'the backup timer failed', 'the nightly job gave up'])
      expect(outbox.map((m) => m.subject)).toEqual(expect.arrayContaining([expect.stringContaining('a timer blew up')]))
      // The server stays up a moment for the alert email, then exits for Docker to restart it.
      expect(exit).not.toHaveBeenCalled()
      vi.advanceTimersByTime(3000)
      expect(exit).toHaveBeenCalledWith(1)

      // No ALERT_EMAIL: kept, nobody emailed.
      const mails = outbox.length
      delete process.env.ALERT_EMAIL
      recordError({ source: 'app', message: 'kept quietly' }, log)
      process.env.ALERT_EMAIL = 'ops@magazin.test'
      expect(errors().some((e) => e.message === 'kept quietly')).toBe(true)
      expect(outbox).toHaveLength(mails)

      // A report that can't be stored is logged; the caller carries on.
      expect(recordError({ source: 'neither' as 'app', message: 'x' }, log)).toBeNull()
      expect(logged.at(-1)).toBe('could not record an error')
    } finally {
      vi.useRealTimers()
      on.mockRestore()
      exit.mockRestore()
    }
  })

  test('reports from apps not signed in are kept but never emailed, and all alerts together stop at 10 an hour', async () => {
    db.prepare("UPDATE error_reports SET emailed_at = datetime('now', '-2 hours')").run()
    expect((await api('POST', '/errors', { ip: '10.7.7.7', body: { message: 'Signed-out screen broke' } })).status).toBe(202)
    expect(errors().some((e) => e.message === 'Signed-out screen broke')).toBe(true)
    expect(outbox).toHaveLength(0)
    // Twelve different server errors in a row: ten emails, all twelve listed.
    const letter = (i: number) => String.fromCharCode(97 + i)
    for (let i = 0; i < 12; i++) recordError({ source: 'server', message: `kind ${letter(i)} of failure`, path: `job ${letter(i)}` })
    expect(outbox).toHaveLength(10)
    expect(errors().filter((e) => /^kind . of failure$/.test(e.message))).toHaveLength(12)
  })

  test('made-up reports from apps not signed in stop being kept after 100 new kinds an hour', () => {
    const fresh = () => (db.prepare("SELECT COUNT(*) c FROM error_reports WHERE source = 'app' AND user_id IS NULL AND first_at >= datetime('now', '-1 hour')").get() as { c: number }).c
    const name = (i: number) => String.fromCharCode(97 + (i % 26)) + String.fromCharCode(97 + Math.floor(i / 26))
    for (let i = 0; fresh() < 100; i++) expect(recordError({ source: 'app', message: `made up ${name(i)}` })).not.toBeNull()
    expect(recordError({ source: 'app', message: 'one too many' })).toBeNull()
    // A kind already kept still counts up, and signed-in reports are always kept.
    expect(recordError({ source: 'app', message: 'made up aa' })?.count).toBe(2)
    const user = (db.prepare("SELECT id FROM users WHERE email = 'owner@leon.es'").get() as { id: string }).id
    expect(recordError({ source: 'app', message: 'one more from a real login', userId: user })).not.toBeNull()
    db.prepare("DELETE FROM error_reports WHERE message LIKE 'made up %'").run()
  })

  test('errors not seen for 90 days are deleted; a deleted workspace leaves its errors without a name', () => {
    recordError({ source: 'app', message: 'old one', workspaceId: 'no-such-workspace', userId: 'no-such-user' })
    const old = errors().find((e) => e.message === 'old one')
    expect(old.workspace_id).toBeNull()
    db.prepare("UPDATE error_reports SET last_at = datetime('now', '-91 days') WHERE id = ?").run(old.id)
    expect(pruneErrors()).toBe(1)
    expect(errors().some((e) => e.message === 'old one')).toBe(false)
  })
})
