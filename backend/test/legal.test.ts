// legal.test.ts — the public Privacy Policy and Terms pages, and the Owner's
// one-time "I accept" for the workspace (routes/legal.ts).
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { LEGAL_VERSION } from '../src/legal.ts'

const FIXTURE = fileURLToPath(new URL('./fixture.ts', import.meta.url))
const reseed = () => execFileSync('node', [FIXTURE], { stdio: 'ignore' })

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any
let app: FastifyInstance
async function api(method: NonNullable<InjectOptions['method']>, url: string, { tok, body }: { tok?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (tok) headers.authorization = `Bearer ${tok}`
  const res = await app.inject({ method, url, headers, payload: body !== undefined ? JSON.stringify(body) : undefined })
  let json: Json = {}
  try { json = JSON.parse(res.body) } catch { /* a page */ }
  return { status: res.statusCode, body: json, text: res.body, type: String(res.headers['content-type'] || '') }
}
const login = async (email: string, portal?: string) => (await api('POST', '/auth/login', { body: { email, password: 'demo1234', portal } })).body.token as string

describe('legal pages', () => {
  beforeAll(async () => {
    reseed()
    process.env.OPERATOR_NAME = 'Magazin Test sh.p.k.'
    process.env.OPERATOR_EMAIL = 'privacy@magazin.test'
    process.env.OPERATOR_ADDRESS = 'Rr. Agim Ramadani 15, Prishtinë'
    app = await buildApp({ logger: false })
  })
  afterAll(async () => {
    for (const k of ['OPERATOR_NAME', 'OPERATOR_EMAIL', 'OPERATOR_ADDRESS']) delete process.env[k]
    await app?.close()
    reseed()
  })

  test('/privacy and /terms are public pages, Albanian first, naming who runs the service', async () => {
    for (const url of ['/privacy', '/api/privacy']) {
      const r = await api('GET', url)
      expect(r.status).toBe(200)
      expect(r.type).toContain('text/html')
      expect(r.text).toContain('<html lang="sq">')
      expect(r.text.indexOf('Politika e privatësisë')).toBeLessThan(r.text.indexOf('Privacy Policy'))
      expect(r.text).toContain('Magazin Test sh.p.k.')
      expect(r.text).toContain('privacy@magazin.test')
      expect(r.text).toContain('06/L-082')
      expect(r.text).toContain(LEGAL_VERSION)
    }
    const en = await api('GET', '/terms?lang=en')
    expect(en.text).toContain('<html lang="en">')
    expect(en.text.indexOf('Terms of Service')).toBeLessThan(en.text.indexOf('Kushtet e shërbimit'))
    expect(en.text).toContain('read-only')
  })

  test('a page never carries markup from the settings', async () => {
    process.env.OPERATOR_NAME = '<script>alert(1)</script>'
    const r = await api('GET', '/privacy')
    expect(r.text).not.toContain('<script>alert(1)</script>')
    expect(r.text).toContain('&lt;script&gt;')
    process.env.OPERATOR_NAME = 'Magazin Test sh.p.k.'
  })

  test('the Owner accepts once for the workspace; staff and shops can not, and see nothing to accept', async () => {
    const owner = await login('owner@leon.es', 'owner')
    expect((await api('GET', '/me', { tok: owner })).body.terms).toMatchObject({ version: LEGAL_VERSION, accepted: false })

    expect((await api('POST', '/legal/accept', { tok: owner, body: { version: '2000-01-01' } })).status).toBe(400)
    const ok = await api('POST', '/legal/accept', { tok: owner, body: { version: LEGAL_VERSION } })
    expect(ok.status).toBe(200)
    expect(ok.body).toMatchObject({ accepted: true })
    expect(ok.body.acceptedAt).toBeTruthy()
    expect((await api('GET', '/me', { tok: owner })).body.terms.accepted).toBe(true)
    const feed = (await api('GET', '/activity', { tok: owner })).body.activity
    expect(feed.some((a: Json) => /accepted the terms/.test(a.message))).toBe(true)

    const manager = await login('marta@leon.es', 'staff')
    expect((await api('GET', '/me', { tok: manager })).body.terms).toBeUndefined()
    expect((await api('POST', '/legal/accept', { tok: manager, body: { version: LEGAL_VERSION } })).status).toBe(403)
    expect((await api('POST', '/legal/accept', { body: { version: LEGAL_VERSION } })).status).toBe(401)
  })

  test("one workspace's acceptance is not another's; sign-up can accept at once", async () => {
    const other = (await api('POST', '/auth/signup', { body: { email: 'boss@other.test', password: 'other-pass-1', name: 'Other', company: 'Other SH.P.K.' } })).body.token
    expect((await api('GET', '/me', { tok: other })).body.terms.accepted).toBe(false)
    const ticked = await api('POST', '/auth/signup', { body: { email: 'new@third.test', password: 'third-pass-1', name: 'Third', company: 'Third SH.P.K.', acceptTerms: true } })
    expect(ticked.body.terms).toMatchObject({ accepted: true })
  })
})
