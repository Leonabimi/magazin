// server-shell.test.ts — the HTTP shell around the routes (app.ts): broken JSON
// and other client errors in the usual { error } envelope, unknown paths, the
// CORS allow-list (the phone and desktop apps always allowed), HSTS only over
// https behind a trusted proxy, and the built web app served at / with the
// right caching and its Content-Security-Policy.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, test, expect, afterEach } from 'vitest'
import type { FastifyInstance } from 'fastify'
import { buildApp } from '../src/app.ts'

let app: FastifyInstance | undefined
const ENV = ['CORS_ORIGIN', 'TRUST_PROXY', 'WEB_DIST', 'SERVE_WEB']
afterEach(async () => {
  await app?.close()
  app = undefined
  for (const k of ENV) delete process.env[k]
})
/** A fresh server with these settings (they are read when it starts). */
async function start(env: Record<string, string> = {}) {
  Object.assign(process.env, { SERVE_WEB: '0', ...env })
  app = await buildApp({ logger: false })
  return app
}

describe('client errors', () => {
  test('a body that is not JSON is a 400 in the error envelope; an empty one is accepted', async () => {
    const a = await start()
    const bad = await a.inject({ method: 'POST', url: '/auth/login', headers: { 'content-type': 'application/json' }, payload: '{"email": ' })
    expect(bad.statusCode).toBe(400)
    expect(bad.json().error).toMatchObject({ code: expect.any(String), message: expect.any(String) })
    const empty = await a.inject({ method: 'POST', url: '/auth/login', headers: { 'content-type': 'application/json' }, payload: '' })
    expect(empty.statusCode).toBe(400)
    expect(empty.json().error.code).toBe('BAD_REQUEST')
  })

  test('a schema check and any other 4xx keep the envelope and their code', async () => {
    const a = await start()
    a.post('/test/schema', { schema: { body: { type: 'object', required: ['n'], properties: { n: { type: 'integer' } } } } }, async () => ({ ok: true }))
    a.get('/test/teapot', async () => { throw Object.assign(new Error('short and stout'), { statusCode: 418, code: 'TEAPOT' }) })
    a.get('/test/plain4xx', async () => { throw Object.assign(new Error('gone'), { statusCode: 410 }) })
    const schema = await a.inject({ method: 'POST', url: '/test/schema', payload: { n: 'x' } })
    expect(schema.statusCode).toBe(400)
    expect(schema.json().error).toMatchObject({ code: 'BAD_REQUEST', details: expect.any(Array) })
    const teapot = await a.inject({ method: 'GET', url: '/test/teapot' })
    expect(teapot.statusCode).toBe(418)
    expect(teapot.json()).toEqual({ error: { code: 'TEAPOT', message: 'short and stout' } })
    expect((await a.inject({ method: 'GET', url: '/test/plain4xx' })).json()).toEqual({ error: { code: 'ERROR', message: 'gone' } })
  })

  test('an unknown path is a 404 NOT_FOUND, with or without /api', async () => {
    const a = await start()
    for (const url of ['/no-such-thing', '/api/no-such-thing']) {
      const r = await a.inject({ method: 'GET', url })
      expect(r.statusCode).toBe(404)
      expect(r.json().error.code).toBe('NOT_FOUND')
    }
    expect((await a.inject({ method: 'GET', url: '/' })).json()).toEqual({ name: 'magazin-api', status: 'ok' })
    // /api on its own, or with a query, is the API's root too.
    for (const url of ['/api', '/api?probe=1']) expect((await a.inject({ method: 'GET', url })).json()).toEqual({ name: 'magazin-api', status: 'ok' })
  })
})

describe('CORS', () => {
  const origin = async (a: FastifyInstance, o: string) =>
    (await a.inject({ method: 'OPTIONS', url: '/health', headers: { origin: o, 'access-control-request-method': 'GET' } })).headers['access-control-allow-origin']

  test('CORS_ORIGIN: only the listed sites, plus the phone and desktop apps', async () => {
    const a = await start({ CORS_ORIGIN: 'https://app.dardania.test, https://admin.dardania.test' })
    expect(await origin(a, 'https://app.dardania.test')).toBe('https://app.dardania.test')
    expect(await origin(a, 'https://admin.dardania.test')).toBe('https://admin.dardania.test')
    for (const o of ['capacitor://localhost', 'https://localhost', 'app://magazin']) expect(await origin(a, o)).toBe(o)
    expect(await origin(a, 'https://evil.test')).toBeUndefined()
  })

  test('without it (development) any origin is answered', async () => {
    const a = await start()
    expect(await origin(a, 'https://anything.test')).toBe('https://anything.test')
  })
})

describe('https', () => {
  test('HSTS only when the trusted proxy says the request came over https', async () => {
    const a = await start({ TRUST_PROXY: '1' })
    const https = await a.inject({ method: 'GET', url: '/health', headers: { 'x-forwarded-proto': 'https' } })
    expect(https.headers['strict-transport-security']).toBe('max-age=15552000')
    const http = await a.inject({ method: 'GET', url: '/health' })
    expect(http.headers['strict-transport-security']).toBeUndefined()
  })

  test('without a trusted proxy a forged X-Forwarded-Proto is ignored', async () => {
    const a = await start()
    const r = await a.inject({ method: 'GET', url: '/health', headers: { 'x-forwarded-proto': 'https' } })
    expect(r.headers['strict-transport-security']).toBeUndefined()
  })
})

describe('the web app at /', () => {
  test('the shell for browsers (no-cache, with the CSP), hashed bundles cached for a year, JSON for API clients', async () => {
    const dist = mkdtempSync(join(tmpdir(), 'magazin-dist-'))
    try {
      writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Magazin</title>')
      mkdirSync(join(dist, 'assets'))
      writeFileSync(join(dist, 'assets', 'index-AbCd1234.js'), 'console.log(1)')
      writeFileSync(join(dist, 'sw.js'), 'self.addEventListener("fetch", () => {})')
      const a = await start({ SERVE_WEB: '1', WEB_DIST: dist })

      const page = await a.inject({ method: 'GET', url: '/', headers: { accept: 'text/html' } })
      expect(page.statusCode).toBe(200)
      expect(page.body).toContain('<title>Magazin</title>')
      expect(page.headers['cache-control']).toBe('no-cache')
      expect(page.headers['content-security-policy']).toContain("frame-ancestors 'none'")
      // Any other path a browser opens (an old bookmark) gets the app too.
      const deep = await a.inject({ method: 'GET', url: '/old/bookmark', headers: { accept: 'text/html' } })
      expect(deep.statusCode).toBe(200)
      expect(deep.body).toContain('<title>Magazin</title>')

      const bundle = await a.inject({ method: 'GET', url: '/assets/index-AbCd1234.js' })
      expect(bundle.headers['cache-control']).toBe('public, max-age=31536000, immutable')
      expect(bundle.headers['content-security-policy']).toBeUndefined()
      expect((await a.inject({ method: 'GET', url: '/sw.js' })).headers['cache-control']).toBe('no-cache')

      expect((await a.inject({ method: 'GET', url: '/' })).json()).toEqual({ name: 'magazin-api', status: 'ok' })
      const api404 = await a.inject({ method: 'GET', url: '/no-such-thing' })
      expect(api404.json().error.code).toBe('NOT_FOUND')
    } finally {
      rmSync(dist, { recursive: true, force: true })
    }
  })
})
