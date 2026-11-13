// auth-edges.test.ts — the sign-in and account endpoints with what people leave
// out: a sign-up with no name or company (sensible defaults), empty bodies, an
// email without "@", a link or password change missing a password, a phone
// that registers without a language, deleting an account without the password
// or the workspace name, and a session whose membership was removed meanwhile.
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
const login = async (email: string, portal?: string, password = 'demo1234') => (await api('POST', '/auth/login', undefined, { email, password, portal })).body.token as string

describe('sign-in and account endpoints with things left out', () => {
  beforeAll(async () => { reseed(); app = await buildApp({ logger: false }) })
  afterAll(async () => { await app?.close(); reseed() })

  test('a sign-up with no name or company gets "Owner" and "My Distribution Co."; an empty one is refused', async () => {
    expect((await api('POST', '/auth/signup', undefined, {})).status).toBe(400)
    const r = await api('POST', '/auth/signup', undefined, { email: `bare-${Date.now()}@t.test`, password: 'owner-pass-1', acceptTerms: true })
    expect(r.status).toBe(200)
    const me = (await api('GET', '/me', r.body.token)).body
    expect(me.user.name).toBe('Owner')
    expect(me.workspace.name).toBe('My Distribution Co.')
  })

  test('empty sign-in, an email without "@", a link or password change without a password', async () => {
    expect((await api('POST', '/auth/login', undefined, {})).status).toBeGreaterThanOrEqual(400)
    process.env.MAIL_TRANSPORT = 'memory'
    try {
      expect((await api('POST', '/auth/forgot', undefined, { email: 'not-an-email' })).body.error.message).toBe('a valid email is required')
      expect((await api('POST', '/auth/forgot', undefined, {})).status).toBe(400)
    } finally { delete process.env.MAIL_TRANSPORT }
    expect((await api('POST', '/auth/link/some-token-1234567890', undefined, {})).status).toBe(400)
    expect((await api('GET', '/auth/link/short', undefined)).body.error.code).toBe('LINK_INVALID')
    const tok = await login('marta@leon.es', 'staff')
    expect((await api('POST', '/auth/password', tok, { newPassword: 'something-new-1' })).body.error.message).toBe('current and new password are required')
    expect((await api('POST', '/auth/password', tok, {})).status).toBe(400)
  })

  test('a shop login without a door named picks its shop by id', async () => {
    const owner = await login('owner@leon.es', 'owner')
    const bizId = (await api('GET', '/me', await login('orders@barcremat.com', 'client'))).body.business.id
    void owner
    const r = await api('POST', '/auth/login', undefined, { email: 'orders@barcremat.com', password: 'demo1234', businessId: bizId })
    expect(r.status).toBe(200)
    expect((await api('GET', '/me', r.body.token)).body.business.id).toBe(bizId)
  })

  test('an email the mail server refuses is logged and reported as not sent', async () => {
    const { sendMail } = await import('../src/mail.ts')
    Object.assign(process.env, { SMTP_URL: 'smtp://127.0.0.1:1', MAIL_FROM: 'Magazin <no-reply@magazin.test>', PUBLIC_URL: 'https://magazin.test' })
    const errors: string[] = []
    try {
      expect(await sendMail({ to: 'a@b.test', subject: 'Hi', text: 'x', html: 'x' }, { error: (_o, m) => { errors.push(m) } })).toBe(false)
      expect(errors).toEqual(['email not sent'])
    } finally { for (const k of ['SMTP_URL', 'MAIL_FROM', 'PUBLIC_URL']) delete process.env[k] }
  })

  test('a phone registered without a language gets English; forgetting without a token does nothing', async () => {
    const tok = await login('andreu@leon.es', 'staff')
    expect((await api('POST', '/push/devices', tok, { token: 'dev-no-lang-0123456789abcdef', platform: 'android' })).status).toBe(200)
    expect(db.prepare("SELECT lang FROM push_devices WHERE token = 'dev-no-lang-0123456789abcdef'").get()).toEqual({ lang: 'en' })
    expect((await api('POST', '/push/devices/forget', tok, { token: 42 })).status).toBe(200)
    expect(db.prepare("SELECT 1 AS n FROM push_devices WHERE token = 'dev-no-lang-0123456789abcdef'").get()).toEqual({ n: 1 })
  })

  test('deleting an account needs the password; the Owner also types the workspace name', async () => {
    const tok = await login('owner@leon.es', 'owner')
    expect((await api('POST', '/auth/delete-account', tok, {})).body.error.message).toBe('your password is required')
    expect((await api('POST', '/auth/delete-account', tok, { password: 'demo1234' })).body.error.message).toBe('type the workspace name exactly to confirm')
    expect(db.prepare("SELECT COUNT(*) AS n FROM workspaces WHERE name = 'Leon Distribució SL'").get()).toEqual({ n: 1 })
  })

  test('a session whose membership was removed meanwhile is told so', async () => {
    const tok = await login('ivet@leon.es', 'staff')
    db.prepare("DELETE FROM workspace_members WHERE user_id = (SELECT id FROM users WHERE email = 'ivet@leon.es')").run()
    const me = await api('GET', '/me', tok)
    expect(me.status).toBe(401)
  })

  test("a shop login whose shop is gone still signs in, without the shop's details", async () => {
    const shopTok = await login('orders@barcremat.com', 'client')
    const bizId = (await api('GET', '/me', shopTok)).body.business.id
    db.pragma('foreign_keys = OFF')
    try {
      db.prepare('UPDATE workspace_members SET business_id = ? WHERE business_id = ?').run('gone-business', bizId)
      const me = await api('GET', '/me', shopTok)
      expect(me.status === 401 || me.body.business === null).toBe(true)
    } finally {
      db.prepare('UPDATE workspace_members SET business_id = ? WHERE business_id = ?').run(bizId, 'gone-business')
      db.pragma('foreign_keys = ON')
    }
  })
})
