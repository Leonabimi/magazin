// config.test.ts — settings the server reads once when it starts (each test loads
// a fresh copy of the module): a weak JWT_SECRET stops a production server and
// is warned about in development; push is on for the platforms whose keys are
// set, a key may be a file path, and a service account that isn't JSON turns
// Android push off with a warning.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, test, vi } from 'vitest'

const KEYS = ['JWT_SECRET', 'NODE_ENV', 'FCM_SERVICE_ACCOUNT', 'APNS_KEY', 'APNS_KEY_ID', 'APNS_TEAM_ID', 'APNS_TOPIC', 'APNS_SANDBOX']
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]))
afterEach(() => {
  for (const k of KEYS) if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]
  vi.restoreAllMocks()
  vi.resetModules()
})
/** The module as a server started with these settings would have it. */
async function startWith<T>(path: string, env: Record<string, string | undefined>): Promise<T> {
  for (const [k, v] of Object.entries(env)) if (v === undefined) delete process.env[k]; else process.env[k] = v
  vi.resetModules()
  return import(path) as Promise<T>
}

describe('the signing key', () => {
  test('a weak JWT_SECRET stops a production server', async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as typeof process.exit)
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    await startWith('../src/auth.ts', { JWT_SECRET: 'too-short', NODE_ENV: 'production' })
    expect(error).toHaveBeenCalledWith(expect.stringContaining('FATAL: JWT_SECRET is missing or weak'))
    expect(exit).toHaveBeenCalledWith(1)
  })

  test('in development a missing one is warned about; a strong one says nothing', async () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as typeof process.exit)
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await startWith('../src/auth.ts', { JWT_SECRET: undefined, NODE_ENV: 'development' })
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('tokens are forgeable'))
    warn.mockClear()
    await startWith('../src/auth.ts', { JWT_SECRET: 'x'.repeat(40), NODE_ENV: 'production' })
    expect(warn).not.toHaveBeenCalled()
    expect(exit).not.toHaveBeenCalled()
  })
})

describe('push keys', () => {
  type Push = typeof import('../src/push.ts')
  test('no keys: no push, and a message for a platform without keys is not tried', async () => {
    const push = await startWith<Push>('../src/push.ts', { FCM_SERVICE_ACCOUNT: undefined, APNS_KEY: undefined })
    expect(push.pushPlatforms()).toEqual([])
    const fetch = vi.spyOn(globalThis, 'fetch')
    const msg = { title: 'New order to approve', body: 'ORD-30157', data: { code: 'ORD-30157' } }
    expect(await push.deliver('android', 'tok', msg)).toBe('error')
    expect(await push.deliver('ios', 'tok', msg)).toBe('error')
    expect(fetch).not.toHaveBeenCalled()
  })

  test('a service account that is not JSON, or lacks a field, turns Android push off', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    let push = await startWith<Push>('../src/push.ts', { FCM_SERVICE_ACCOUNT: '{"project_id": ', APNS_KEY: undefined })
    expect(warn).toHaveBeenCalledWith('FCM_SERVICE_ACCOUNT is not valid JSON — Android push is off')
    expect(push.pushPlatforms()).toEqual([])
    push = await startWith<Push>('../src/push.ts', { FCM_SERVICE_ACCOUNT: JSON.stringify({ project_id: 'p', client_email: 'x@p.iam' }) })
    expect(push.pushPlatforms()).toEqual([])
  })

  test('both platforms when both are set; a key may be given as a file path', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'magazin-keys-'))
    try {
      const keyFile = join(dir, 'AuthKey_ABC123.p8')
      writeFileSync(keyFile, '-----BEGIN PRIVATE KEY-----\nMIG...\n-----END PRIVATE KEY-----\n')
      const saFile = join(dir, 'service-account.json')
      writeFileSync(saFile, JSON.stringify({ project_id: 'magazin', client_email: 'push@magazin.iam', private_key: '-----BEGIN PRIVATE KEY-----' }))
      const push = await startWith<Push>('../src/push.ts', {
        FCM_SERVICE_ACCOUNT: saFile, APNS_KEY: keyFile, APNS_KEY_ID: 'ABC123', APNS_TEAM_ID: 'TEAM1', APNS_TOPIC: 'com.magazin.app', APNS_SANDBOX: '1',
      })
      expect(push.pushPlatforms()).toEqual(['android', 'ios'])
      // Without the key id, team or topic Apple can't be reached.
      expect((await startWith<Push>('../src/push.ts', { APNS_TOPIC: undefined })).pushPlatforms()).toEqual(['android'])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
