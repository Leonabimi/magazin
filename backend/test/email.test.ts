// email.test.ts — "Forgot password?" links and invite emails (mail.ts, auth-links.ts).
// Mail goes to the in-memory outbox (MAIL_TRANSPORT=memory); without it the
// server keeps temporary passwords, as before email existed.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { db } from '../src/db.ts'
import { outbox } from '../src/mail.ts'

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
/** The token in the newest email's link. */
const lastToken = () => {
  const m = /\?link=([A-Za-z0-9_%-]+)/.exec(outbox.at(-1)!.text)
  return decodeURIComponent(m![1])
}

describe('email links', () => {
  let owner: string
  beforeAll(async () => {
    reseed()
    process.env.MAIL_TRANSPORT = 'memory'
    process.env.PUBLIC_URL = 'https://app.example.test/'
    app = await buildApp({ logger: false })
    owner = (await login('owner@leon.es', 'demo1234', 'owner')).body.token
  })
  afterAll(async () => {
    delete process.env.MAIL_TRANSPORT
    delete process.env.PUBLIC_URL
    await app?.close()
    reseed()
  })
  beforeEach(() => { outbox.length = 0 })

  test('/health says the server sends email', async () => {
    expect((await api('GET', '/health')).body.mail).toBe(true)
  })

  test('forgot password: same answer for any email; a known one gets a link that works once', async () => {
    const unknown = await api('POST', '/auth/forgot', { body: { email: 'nobody@nowhere.test' } })
    expect(unknown.status).toBe(200)
    expect(outbox).toHaveLength(0)

    const known = await api('POST', '/auth/forgot', { body: { email: 'Nuria@Leon.es ' } })
    expect(known.body).toEqual(unknown.body)
    expect(outbox).toHaveLength(1)
    expect(outbox[0].to).toBe('nuria@leon.es')
    expect(outbox[0].text).toContain('https://app.example.test/?link=')
    expect(outbox[0].html).toContain('Set a new password')
    const token = lastToken()
    // Only a hash of the token is stored.
    expect(db.prepare('SELECT COUNT(*) c FROM auth_links WHERE token_hash = ?').get(token)!.c).toBe(0)

    const before = (await login('nuria@leon.es', 'demo1234', 'staff')).body.token
    const info = await api('GET', `/auth/link/${token}`)
    expect(info.body).toMatchObject({ purpose: 'reset', email: 'nuria@leon.es', name: 'Núria Bosch' })
    expect((await api('POST', `/auth/link/${token}`, { body: { password: 'short' } })).status).toBe(400)

    const set = await api('POST', `/auth/link/${token}`, { body: { password: 'new-pass-123' } })
    expect(set.status).toBe(200)
    expect(set.body.token).toBeTruthy()
    expect(set.body.role).toBe('finance')
    // The new password works, the old one doesn't, and older sessions ended.
    expect((await login('nuria@leon.es', 'new-pass-123', 'staff')).status).toBe(200)
    expect((await login('nuria@leon.es', 'demo1234', 'staff')).status).toBe(401)
    expect((await api('GET', '/me', { tok: before })).status).toBe(401)

    const again = await api('POST', `/auth/link/${token}`, { body: { password: 'other-pass-123' } })
    expect(again.status).toBe(422)
    expect(again.body.error.code).toBe('LINK_INVALID')
  })

  test('a new link ends the older one, and an expired link is refused', async () => {
    await api('POST', '/auth/forgot', { body: { email: 'pau@leon.es' } })
    const first = lastToken()
    await api('POST', '/auth/forgot', { body: { email: 'pau@leon.es' } })
    const second = lastToken()
    expect((await api('GET', `/auth/link/${first}`)).body.error.code).toBe('LINK_INVALID')
    expect((await api('GET', `/auth/link/${second}`)).status).toBe(200)

    db.prepare("UPDATE auth_links SET expires_at = '2000-01-01 00:00:00' WHERE used_at IS NULL").run()
    expect((await api('GET', `/auth/link/${second}`)).body.error.code).toBe('LINK_INVALID')
    expect((await api('GET', '/auth/link/not-a-real-token-at-all-xx')).body.error.code).toBe('LINK_INVALID')
  })

  test('one address gets at most 3 reset emails in 15 minutes, whoever asks; the answer stays the same', async () => {
    const ask = (ip: string) => app.inject({ method: 'POST', url: '/auth/forgot', remoteAddress: ip, headers: { 'content-type': 'application/json' }, payload: JSON.stringify({ email: 'quim@leon.es' }) })
    const answers: number[] = []
    for (let i = 0; i < 5; i++) answers.push((await ask(`198.51.100.${20 + i}`)).statusCode)
    expect(answers).toEqual([200, 200, 200, 200, 200])
    expect(outbox.filter((m) => m.to === 'quim@leon.es')).toHaveLength(3)
  })

  test('a new staff login gets an invite email instead of a temporary password', async () => {
    const r = await api('POST', '/team', { tok: owner, body: { name: 'Besa Gashi', email: 'besa@leon.es', roleKey: 'driver' } })
    expect(r.status).toBe(200)
    expect(r.body).toMatchObject({ tempPassword: null, invited: true, emailed: true })
    expect(r.body.member.status).toBe('invited')
    expect(outbox[0].to).toBe('besa@leon.es')
    expect(outbox[0].subject).toContain('Leon Distribució SL')
    expect(outbox[0].text).toContain('Pere Solà added you to Leon Distribució SL')
    // Nothing signs in before the password is set.
    expect((await login('besa@leon.es', '!', 'staff')).status).toBe(401)

    const token = lastToken()
    expect((await api('GET', `/auth/link/${token}`)).body).toMatchObject({ purpose: 'invite', workspace: 'Leon Distribució SL' })
    const joined = await api('POST', `/auth/link/${token}`, { body: { password: 'driver-pass-1' } })
    expect(joined.status).toBe(200)
    expect(joined.body.role).toBe('driver')
    const team = (await api('GET', '/team', { tok: owner })).body.members
    expect(team.find((m: Json) => m.email === 'besa@leon.es')).toMatchObject({ status: 'active' })
    expect(team.find((m: Json) => m.email === 'besa@leon.es').joined_at).toBeTruthy()
  })

  test('an admin who types a password still sets it; no email', async () => {
    const r = await api('POST', '/team', { tok: owner, body: { name: 'Drin', email: 'drin@leon.es', roleKey: 'warehouse', password: 'typed-pass-1' } })
    expect(r.body).toMatchObject({ invited: false, emailed: false, tempPassword: null })
    expect(outbox).toHaveLength(0)
    expect((await login('drin@leon.es', 'typed-pass-1', 'staff')).status).toBe(200)
  })

  test('resend invite: a new link, the old one ends; refused once joined, for the wrong role, or another tenant', async () => {
    const r = await api('POST', '/team', { tok: owner, body: { name: 'Fatos', email: 'fatos@leon.es', roleKey: 'finance' } })
    const id = r.body.member.id
    const first = lastToken()
    expect((await api('POST', `/members/${id}/invite`, { tok: owner })).status).toBe(200)
    expect(outbox).toHaveLength(2)
    expect((await api('GET', `/auth/link/${first}`)).status).toBe(422)

    // A General Manager can't send a Finance invite (Finance has rights they don't).
    const manager = (await login('marta@leon.es', 'demo1234', 'staff')).body.token
    expect((await api('POST', `/members/${id}/invite`, { tok: manager })).status).toBe(403)
    const driver = (await login('andreu@leon.es', 'demo1234', 'staff')).body.token
    expect((await api('POST', `/members/${id}/invite`, { tok: driver })).status).toBe(403)

    // Another workspace's owner gets a 404 for this member.
    const other = (await api('POST', '/auth/signup', { body: { email: 'boss@other.test', password: 'other-pass-1', name: 'Other', company: 'Other SH.P.K.' } })).body.token
    expect((await api('POST', `/members/${id}/invite`, { tok: other })).status).toBe(404)

    await api('POST', `/auth/link/${lastToken()}`, { body: { password: 'finance-pass-1' } })
    const done = await api('POST', `/members/${id}/invite`, { tok: owner })
    expect(done.status).toBe(409)
    expect(done.body.error.code).toBe('ALREADY_JOINED')
  })

  test('a new shop login is invited too, and the General Manager can resend it', async () => {
    const biz = (await api('GET', '/businesses', { tok: owner })).body.businesses[0]
    const r = await api('POST', `/businesses/${biz.id}/contacts`, { tok: owner, body: { name: 'Lule', email: 'lule@shop.test' } })
    expect(r.body).toMatchObject({ invited: true, emailed: true, tempPassword: null })
    expect(r.body.contact.status).toBe('invited')
    const manager = (await login('marta@leon.es', 'demo1234', 'staff')).body.token
    expect((await api('POST', `/members/${r.body.contact.id}/invite`, { tok: manager })).status).toBe(200)
    const joined = await api('POST', `/auth/link/${lastToken()}`, { body: { password: 'shop-pass-12' } })
    expect(joined.body.memberType).toBe('client_user')
    expect(joined.body.businessId).toBe(biz.id)
  })

  test('a reset link also accepts an invite that is waiting', async () => {
    await api('POST', '/team', { tok: owner, body: { name: 'Gent', email: 'gent@leon.es', roleKey: 'driver' } })
    await api('POST', '/auth/forgot', { body: { email: 'gent@leon.es' } })
    const set = await api('POST', `/auth/link/${lastToken()}`, { body: { password: 'gent-pass-12' } })
    expect(set.status).toBe(200)
    const team = (await api('GET', '/team', { tok: owner })).body.members
    expect(team.find((m: Json) => m.email === 'gent@leon.es').status).toBe('active')
  })
})

describe('without email', () => {
  let owner: string
  beforeAll(async () => {
    reseed()
    app = await buildApp({ logger: false })
    owner = (await login('owner@leon.es', 'demo1234', 'owner')).body.token
  })
  afterAll(async () => { await app?.close(); reseed() })

  test('forgot password says the server does not send email', async () => {
    expect((await api('GET', '/health')).body.mail).toBe(false)
    const r = await api('POST', '/auth/forgot', { body: { email: 'nuria@leon.es' } })
    expect(r.status).toBe(422)
    expect(r.body.error.code).toBe('MAIL_OFF')
  })

  test('a new login gets a temporary password, as before', async () => {
    const r = await api('POST', '/team', { tok: owner, body: { name: 'Hana', email: 'hana@leon.es', roleKey: 'driver' } })
    expect(r.body).toMatchObject({ invited: false, emailed: false })
    expect(r.body.member.status).toBe('active')
    expect((await login('hana@leon.es', r.body.tempPassword, 'staff')).status).toBe(200)
  })
})
