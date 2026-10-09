// signup.test.ts — on a production server (SIGNUP closed) nobody can create a
// workspace from the sign-in screen; the operator runs create-owner instead.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import type { FastifyInstance } from 'fastify'

process.env.SIGNUP = 'closed'   // read when the app module loads
const FIXTURE = fileURLToPath(new URL('./fixture.ts', import.meta.url))
const CREATE = fileURLToPath(new URL('../src/create-owner.ts', import.meta.url))
let app: FastifyInstance

describe('closed sign-up', () => {
  beforeAll(async () => {
    execFileSync('node', [FIXTURE], { stdio: 'ignore' })
    const { buildApp } = await import('../src/app.ts')
    app = await buildApp({ logger: false })
  })
  afterAll(async () => { await app?.close(); execFileSync('node', [FIXTURE], { stdio: 'ignore' }) })

  test('health says so, and sign-up is refused', async () => {
    expect(JSON.parse((await app.inject({ url: '/health' })).body).signup).toBe(false)
    const r = await app.inject({ method: 'POST', url: '/auth/signup', payload: { email: 'x@new.test', password: 'long-enough-1', company: 'X' } })
    expect(r.statusCode).toBe(403)
    expect(JSON.parse(r.body).error.code).toBe('SIGNUP_CLOSED')
  })

  test('create-owner makes a workspace whose owner can sign in', async () => {
    const out = execFileSync('node', [CREATE, 'boss@newco.test', 'Besa Krasniqi', 'NewCo sh.p.k.'], { env: process.env }).toString()
    const temp = out.match(/Temporary password: (\S+)/)![1]
    const login = await app.inject({ method: 'POST', url: '/auth/login', payload: { email: 'boss@newco.test', password: temp, portal: 'owner' } })
    expect(login.statusCode).toBe(200)
    const me = await app.inject({ url: '/me', headers: { authorization: `Bearer ${JSON.parse(login.body).token}` } })
    expect(JSON.parse(me.body).workspace.name).toBe('NewCo sh.p.k.')
    expect(() => execFileSync('node', [CREATE, 'boss@newco.test', 'Again', 'Dup'], { stdio: 'ignore' })).toThrow()
  })
})
