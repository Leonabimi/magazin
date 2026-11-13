// team-business-edges.test.ts — Team and Businesses with incomplete or unusual
// requests: an invite with no email (role defaults to manager), sending an
// invite again with email off, the Owner's own membership, an unknown role, a
// phone and name changed; a shop with no name, removed while orders are open,
// and portal logins with no email or for someone who already has access.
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

describe('Team and Businesses with unusual requests', () => {
  let owner: string, team: Json[]
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    owner = await login('owner@leon.es', 'owner')
    team = (await api('GET', '/team', owner)).body.members
  })
  afterAll(async () => { await app?.close(); reseed() })
  const member = (email: string) => team.find((m) => m.email === email)

  test('an invite needs an email; with no role it is a General Manager', async () => {
    expect((await api('POST', '/team', owner, { name: 'Drita' })).body.error.message).toBe('a valid email is required')
    process.env.MAIL_TRANSPORT = 'memory'          // emailed: the invite waits for its link
    try {
      expect((await api('POST', '/team', owner, { name: 'Drita Krasniqi', email: 'drita@leon.es' })).status).toBe(200)
    } finally { delete process.env.MAIL_TRANSPORT }
    const drita = (await api('GET', '/team', owner)).body.members.find((m: Json) => m.email === 'drita@leon.es')
    expect(drita).toMatchObject({ role_key: 'manager', status: 'invited' })
    // Sending it again needs the server's email.
    const again = await api('POST', `/members/${drita.id}/invite`, owner)
    expect(again.status).toBe(422)
    expect(again.body.error.code).toBe('MAIL_OFF')
  })

  test("the Owner's own membership isn't edited here; an unknown role is refused; phone and name change", async () => {
    const own = member('owner@leon.es')
    expect((await api('PATCH', `/team/${own.id}`, owner, { phone: '1' })).body.error.message).toBe('the owner membership cannot be edited here')
    const sergi = member('sergi@leon.es')
    expect((await api('PATCH', `/team/${sergi.id}`, owner, { roleKey: 'boss' })).body.error.message).toBe('invalid role')
    const r = await api('PATCH', `/team/${sergi.id}`, owner, { phone: '+383 44 000 111', name: '  Sergi Puig  ' })
    expect(r.status).toBe(200)
    expect(r.body.member).toMatchObject({ phone: '+383 44 000 111', name: 'Sergi Puig' })
    // Cleared here, the person's own number shows again.
    expect((await api('PATCH', `/team/${sergi.id}`, owner, { phone: '' })).status).toBe(200)
    expect(db.prepare('SELECT phone FROM workspace_members WHERE id = ?').get(sergi.id)).toEqual({ phone: null })
  })

  test('a shop needs a name; one with orders in progress is not removed', async () => {
    expect((await api('POST', '/businesses', owner, { name: '   ' })).body.error.message).toBe('name is required')
    const busy = db.prepare("SELECT business_id AS id FROM orders WHERE stage IN ('pending','approved','picking','delivery') AND workspace_id = (SELECT workspace_id FROM workspace_members WHERE member_type = 'owner' AND user_id = (SELECT id FROM users WHERE email = 'owner@leon.es')) LIMIT 1").get() as { id: string }
    const r = await api('DELETE', `/businesses/${busy.id}`, owner)
    expect(r.status).toBe(400)
    expect(r.body.error.message).toBe('business has orders in progress — close them before removing')
  })

  test('a portal login needs an email; one for someone who already has access is refused', async () => {
    const shop = (await api('POST', '/businesses', owner, { name: 'Kiosk pa email' })).body.business
    expect((await api('POST', `/businesses/${shop.id}/contacts`, owner, { name: 'Ana' })).body.error.message).toBe('a valid email is required')
    const bar = (await api('GET', '/businesses', owner)).body.businesses.find((b: Json) => b.name === 'Bar Cremat')
    const twice = await api('POST', `/businesses/${bar.id}/contacts`, owner, { name: 'Again', email: 'orders@barcremat.com' })
    expect(twice.status).toBe(400)
    expect(twice.body.error.message).toBe('this person already has access to this workspace')
  })
})
