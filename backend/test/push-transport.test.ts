// push-transport.test.ts — sending one notification (push.ts → deliver), with
// Firebase's HTTP API and Apple's HTTP/2 API stood in and throwaway keys: what
// each answer means (sent, the app is gone, try later), Firebase's sign-in kept
// for the hour and a failed one reported, Apple's connection failing.
import { generateKeyPairSync } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { EventEmitter } from 'node:events'
import { afterAll, afterEach, describe, expect, test, vi } from 'vitest'

/** Apple's side: the status and body the next request gets, or a connection that fails. */
const apple = vi.hoisted(() => ({ status: 200, reply: '', fail: false, headers: [] as Record<string, string>[] }))
vi.mock('node:http2', () => {
  const connect = () => {
    const session = Object.assign(new EventEmitter(), { close: () => {} })
    if (apple.fail) { setImmediate(() => session.emit('error', new Error('ECONNREFUSED'))); return Object.assign(session, { request: () => Object.assign(new EventEmitter(), { setTimeout: () => {}, close: () => {}, end: () => {} }) }) }
    return Object.assign(session, {
      request: (h: Record<string, string>) => {
        apple.headers.push(h)
        const req = new EventEmitter()
        return Object.assign(req, {
          setTimeout: () => req, close: () => {},
          end: () => setImmediate(() => { req.emit('response', { ':status': apple.status }); if (apple.reply) req.emit('data', apple.reply); req.emit('end') }),
        })
      },
    })
  }
  return { connect, default: { connect } }
})

const dir = mkdtempSync(join(tmpdir(), 'magazin-push-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
afterEach(() => { vi.unstubAllGlobals(); vi.resetModules() })

const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
const ec = generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
const sa = join(dir, 'sa.json')
writeFileSync(sa, JSON.stringify({ project_id: 'magazin-test', client_email: 'push@magazin-test.iam', private_key: rsa }))
const msg = { title: 'New order to approve', body: 'ORD-30157 · Market Liria', data: { code: 'ORD-30157', orderId: 'o-1' } }

type Push = typeof import('../src/push.ts')
async function withKeys(): Promise<Push> {
  Object.assign(process.env, { FCM_SERVICE_ACCOUNT: sa, APNS_KEY: ec, APNS_KEY_ID: 'KEY1', APNS_TEAM_ID: 'TEAM1', APNS_TOPIC: 'com.magazin.app' })
  vi.resetModules()
  try { return await import('../src/push.ts') } finally {
    for (const k of ['FCM_SERVICE_ACCOUNT', 'APNS_KEY', 'APNS_KEY_ID', 'APNS_TEAM_ID', 'APNS_TOPIC']) delete process.env[k]
  }
}
/** Firebase's side: the sign-in, then each send answered in turn. */
function firebase(sends: { status: number; text?: string }[], signIn: { status: number; body: object } = { status: 200, body: { access_token: 'fcm-token', expires_in: 3600 } }) {
  const calls: string[] = []
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    calls.push(String(url))
    if (String(url).includes('oauth2')) return new Response(JSON.stringify(signIn.body), { status: signIn.status })
    const s = sends.shift() ?? { status: 200 }
    return new Response(s.text ?? '{}', { status: s.status })
  }))
  return calls
}

describe('Android (Firebase)', () => {
  test('sent; gone when the app was removed (404 or UNREGISTERED); any other answer is an error; the sign-in is kept', async () => {
    const push = await withKeys()
    const calls = firebase([{ status: 200 }, { status: 404 }, { status: 400, text: '{"error":{"details":[{"errorCode":"UNREGISTERED"}]}}' }, { status: 503, text: 'busy' }])
    expect(await push.deliver('android', 'tok-1', msg)).toBe('ok')
    expect(await push.deliver('android', 'tok-2', msg)).toBe('gone')
    expect(await push.deliver('android', 'tok-3', msg)).toBe('gone')
    expect(await push.deliver('android', 'tok-4', msg)).toBe('error')
    expect(calls.filter((u) => u.includes('oauth2'))).toHaveLength(1)
    expect(calls.filter((u) => u.includes('/projects/magazin-test/messages:send'))).toHaveLength(4)
  })

  test('a sign-in Firebase refuses is reported, not sent', async () => {
    const push = await withKeys()
    firebase([], { status: 400, body: { error: 'invalid_grant' } })
    await expect(push.deliver('android', 'tok-1', msg)).rejects.toThrow('FCM sign-in failed (400)')
  })
})

describe('iPhone (Apple)', () => {
  test('sent (one notification per order, collapsed); gone on 410 or a bad token; an error otherwise, or when the connection fails', async () => {
    const push = await withKeys()
    const send = async (status: number, reply = '') => { Object.assign(apple, { status, reply, fail: false }); return push.deliver('ios', 'apns-token', msg) }
    expect(await send(200)).toBe('ok')
    expect(apple.headers.at(-1)).toMatchObject({ ':path': '/3/device/apns-token', 'apns-topic': 'com.magazin.app', 'apns-collapse-id': 'o-1' })
    expect(await send(410)).toBe('gone')
    expect(await send(400, '{"reason":"BadDeviceToken"}')).toBe('gone')
    expect(await send(500, '{"reason":"InternalServerError"}')).toBe('error')
    // The provider token is reused (signed once for the hour).
    expect(new Set(apple.headers.map((h) => h.authorization)).size).toBe(1)
    apple.fail = true
    expect(await push.deliver('ios', 'apns-token', { ...msg, data: { code: 'x' } })).toBe('error')
    apple.fail = false
  })
})
