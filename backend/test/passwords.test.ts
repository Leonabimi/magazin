// passwords.test.ts — Argon2id hashing, legacy bcrypt verification, and the
// transparent upgrade of legacy hashes on login.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import bcrypt from 'bcryptjs'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/app.ts'
import { hashPassword, verifyPassword, verifyLoginPassword, verifyPasswordAsync, verifyLoginPasswordAsync, needsRehash } from '../src/auth.ts'
import { db } from '../src/db.ts'

const FIXTURE = fileURLToPath(new URL('./fixture.ts', import.meta.url))
const reseed = () => execFileSync('node', [FIXTURE], { stdio: 'ignore' })

describe('password hashing', () => {
  test('new hashes are Argon2id PHC strings at the OWASP minimums', () => {
    const h = hashPassword('correct horse')
    expect(h).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]{22}\$[A-Za-z0-9+/]{43}$/)
    expect(needsRehash(h)).toBe(false)
  })

  test('salts are random, and only the right password verifies', () => {
    const a = hashPassword('pw-123456')
    const b = hashPassword('pw-123456')
    expect(a).not.toBe(b)
    expect(verifyPassword('pw-123456', a)).toBe(true)
    expect(verifyPassword('pw-123457', a)).toBe(false)
  })

  test('legacy bcrypt hashes still verify and are flagged for upgrade', () => {
    const legacy = bcrypt.hashSync('old-password', 10)
    expect(verifyPassword('old-password', legacy)).toBe(true)
    expect(verifyPassword('nope', legacy)).toBe(false)
    expect(needsRehash(legacy)).toBe(true)
  })

  test('garbage or missing hashes never verify', () => {
    expect(verifyPassword('x', '')).toBe(false)
    expect(verifyPassword('x', null)).toBe(false)
    expect(verifyPassword('x', '$argon2id$v=19$bogus')).toBe(false)
  })

  test('the checks sign-in uses, off the main thread, answer exactly as the others', async () => {
    const real = hashPassword('pw-123456')
    const legacy = bcrypt.hashSync('old-password', 4)
    expect(await verifyPasswordAsync('pw-123456', real)).toBe(true)
    expect(await verifyPasswordAsync('pw-123457', real)).toBe(false)
    expect(await verifyPasswordAsync('old-password', legacy)).toBe(true)
    expect(await verifyPasswordAsync('x', '$argon2id$v=19$bogus')).toBe(false)
    expect(await verifyLoginPasswordAsync('pw-123456', real)).toBe(true)
    for (const missing of [undefined, null, '', '!']) expect(await verifyLoginPasswordAsync('pw-123456', missing)).toBe(false)
    // Many at once wait their turn (two at a time) and each gets its own answer.
    const many = await Promise.all(Array.from({ length: 7 }, (_, i) => verifyPasswordAsync(i % 2 ? 'pw-123456' : 'nope', real)))
    expect(many).toEqual([false, true, false, true, false, true, false])
  })
})

describe('signing in with an email nobody has', () => {
  let app: FastifyInstance
  beforeAll(async () => { reseed(); app = await buildApp({ logger: false }) })
  afterAll(async () => { await app?.close(); reseed() })

  test('the login check still runs one hash, and is false', () => {
    const real = hashPassword('pw-123456')
    expect(verifyLoginPassword('pw-123456', real)).toBe(true)
    expect(verifyLoginPassword('pw-123457', real)).toBe(false)
    for (const missing of [undefined, null, '', '!']) expect(verifyLoginPassword('pw-123456', missing)).toBe(false)
  })

  test('answers exactly like a wrong password, after as long', async () => {
    const attempt = async (email: string) => {
      const t0 = performance.now()
      const res = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'not-the-password' } })
      return { ms: performance.now() - t0, status: res.statusCode, body: res.json() }
    }
    const known: number[] = [], unknown: number[] = []
    for (let i = 0; i < 5; i++) {   // interleaved, so a busy moment hits both
      const k = await attempt('marta@leon.es')
      const u = await attempt(`nobody-${i}@leon.es`)
      expect(u.status).toBe(401)
      expect(u.body).toEqual(k.body)
      known.push(k.ms); unknown.push(u.ms)
    }
    const median = (xs: number[]) => [...xs].sort((x, y) => x - y)[2]
    // Without the dummy hash an unknown email answered about a hundred times faster.
    expect(median(unknown)).toBeGreaterThan(median(known) * 0.3)
  })
})

describe('login upgrades a legacy hash', () => {
  let app: FastifyInstance
  beforeAll(async () => { reseed(); app = await buildApp({ logger: false }) })
  afterAll(async () => { await app?.close(); reseed() })

  test('a bcrypt user can sign in and is re-hashed to Argon2id', async () => {
    const email = 'owner@leon.es'
    db.prepare('UPDATE users SET password_hash = ? WHERE email = ?').run(bcrypt.hashSync('demo1234', 10), email)

    const res = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'demo1234', portal: 'owner' } })
    expect(res.statusCode).toBe(200)

    const { password_hash } = db.prepare<[string], { password_hash: string }>('SELECT password_hash FROM users WHERE email = ?').get(email)!
    expect(password_hash.startsWith('$argon2id$')).toBe(true)

    const again = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'demo1234', portal: 'owner' } })
    expect(again.statusCode).toBe(200)
  })
})
