// @vitest-environment jsdom
// error-report.test.ts — the app sends its own crashes to the server once per
// 5 minutes each, skips noise (network, extensions), and never throws.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { appVersion, ignorable, reportError, resetErrorReports } from './error-report.ts'

let sent: { url: string; body: Record<string, string> }[] = []
beforeEach(() => {
  sent = []
  resetErrorReports()
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: { body?: string }) => {
    sent.push({ url, body: JSON.parse(init?.body || '{}') })
    return { ok: true, status: 202, text: async () => '{"ok":true}' }
  }))
})
afterEach(() => { vi.unstubAllGlobals(); document.head.innerHTML = '' })

const flush = () => new Promise((r) => setTimeout(r, 0))

describe('reportError', () => {
  test('sends the message, stack, screen and build once; the same error again only after 5 minutes', async () => {
    const s = document.createElement('script')
    s.type = 'module'; s.src = 'https://app.test/assets/index-BcPwydKO.js'
    document.head.appendChild(s)
    const e = new Error('x is undefined')
    expect(reportError(e, '/orders', 1_000)).toBe(true)
    expect(reportError(e, '/orders', 2_000)).toBe(false)
    expect(reportError(e, '/orders', 1_000 + 5 * 60_000 + 1)).toBe(true)
    await flush()
    expect(sent).toHaveLength(2)
    expect(sent[0].url).toMatch(/\/errors$/)
    expect(sent[0].body).toMatchObject({ message: 'x is undefined', path: '/orders', version: 'BcPwydKO' })
    expect(sent[0].body.stack).toContain('x is undefined')
  })

  test('noise is not sent; strings and odd values are', async () => {
    expect(ignorable('Script error.')).toBe(true)
    expect(ignorable('ResizeObserver loop completed with undelivered notifications.')).toBe(true)
    expect(reportError(new Error('Failed to fetch'))).toBe(false)
    expect(reportError('plain text error')).toBe(true)
    expect(reportError({ weird: 1 })).toBe(true)
    await flush()
    expect(sent.map((x) => x.body.message)).toEqual(['plain text error', '{"weird":1}'])
  })

  test('a server that refuses or is gone changes nothing', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('down') }))
    expect(() => reportError(new Error('boom'))).not.toThrow()
    await flush()
  })

  test('the build is "dev" when run from source', () => {
    expect(appVersion()).toBe('dev')
  })
})

describe('never throws', () => {
  test('a page it can’t read is version "dev"; something that can’t be described is skipped', () => {
    const q = vi.spyOn(document, 'querySelector').mockImplementation(() => { throw new Error('detached') })
    expect(appVersion()).toBe('dev')
    q.mockRestore()
    const loop: Record<string, unknown> = {}
    loop.self = loop
    expect(reportError(loop)).toBe(false)
    expect(sent).toEqual([])
  })
})
