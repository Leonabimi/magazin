// server-policy.test.ts — which server addresses the app accepts (plain http
// only on this computer or the local network) and the Content-Security-Policy
// the build writes into index.html.
import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { contentSecurityPolicy, isLocalHost, serverAddressProblem } from './server-policy.ts'

describe('local hosts', () => {
  test('this computer, the Android emulator and private network addresses', () => {
    for (const h of ['localhost', 'LOCALHOST', '127.0.0.1', '127.1.2.3', '[::1]', '10.0.2.2', '10.20.30.40', '172.16.0.1', '172.31.255.254', '192.168.1.20'])
      expect(isLocalHost(h), h).toBe(true)
  })
  test('public addresses and look-alikes are not', () => {
    for (const h of ['example.com', 'localhost.example.com', '8.8.8.8', '172.15.0.1', '172.32.0.1', '192.169.1.1', '11.0.0.1', '0.0.0.0', '192.168.1.300', '192.168.1.1.nip.io', ''])
      expect(isLocalHost(h), h).toBe(false)
  })
})

describe('server address', () => {
  test('https anywhere, http on a local host, the same-origin /api', () => {
    for (const u of ['https://app.magazin.com', 'https://203.0.113.5:8443/api', 'http://localhost:3001', 'http://127.0.0.1:3001',
      'http://10.0.2.2:3001', 'http://192.168.1.20:3001', 'http://172.20.1.5', 'http://[::1]:3001', '/api'])
      expect(serverAddressProblem(u), u).toBe('')
  })
  test('plain http to a public host is insecure', () => {
    for (const u of ['http://app.magazin.com', 'http://8.8.8.8:3001', 'http://192.168.1.20.evil.com', 'http://10.0.0.1@evil.com', 'http://localhost.evil.com'])
      expect(serverAddressProblem(u), u).toBe('insecure')
  })
  test('numeric and hex hosts are read the way the browser reads them', () => {
    expect(serverAddressProblem('http://2130706433:3001')).toBe('')        // = 127.0.0.1
    expect(serverAddressProblem('http://0x08080808')).toBe('insecure')     // = 8.8.8.8
  })
  test('anything else is not a server address', () => {
    for (const u of ['', 'app.magazin.com', '//evil.com', 'ftp://files.example.com', 'javascript:alert(1)', 'file:///etc/passwd', 'https://'])
      expect(serverAddressProblem(u), u).toBe('invalid')
  })
})

describe('Content-Security-Policy', () => {
  const directives = (p: string) => Object.fromEntries(p.split('; ').map((d) => { const [k, ...v] = d.split(' '); return [k, v] }))
  const csp = directives(contentSecurityPolicy())
  test('scripts only from the app: no inline script, no eval (WebAssembly may compile)', () => {
    expect(csp['script-src']).toEqual(["'self'", "'wasm-unsafe-eval'"])
    expect(contentSecurityPolicy()).not.toMatch(/'unsafe-eval'|'unsafe-hashes'/)
    expect(csp['object-src']).toEqual(["'none'"])
    expect(csp['base-uri']).toEqual(["'self'"])
    expect(csp['default-src']).toEqual(["'self'"])
  })
  test('Google Fonts, map tiles, inline styles for printouts and the map', () => {
    expect(csp['style-src']).toEqual(["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'])
    expect(csp['font-src']).toEqual(["'self'", 'data:', 'https://fonts.gstatic.com'])
    expect(csp['img-src']).toEqual(["'self'", 'data:', 'blob:', 'https:'])
  })
  test('any https server, plain http only to this computer unless it is a dev build', () => {
    expect(csp['connect-src']).toEqual(["'self'", 'https:', 'http://localhost:*', 'http://127.0.0.1:*'])
    expect(directives(contentSecurityPolicy({ devHttp: true }))['connect-src']).toContain('http:')
  })
  test('nothing a <meta> policy may not carry', () => {
    for (const d of ['frame-ancestors', 'report-uri', 'sandbox']) expect(csp[d]).toBeUndefined()
  })
  test('index.html has no inline script for the policy to block', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
    const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
    expect(scripts.length).toBeGreaterThan(0)
    for (const [, attrs, body] of scripts) { expect(attrs).toMatch(/\bsrc=/); expect(body.trim()).toBe('') }
    expect(html).not.toMatch(/\son[a-z]+=/i)   // no onload= and the like
  })
  test('the build puts the policy right after the charset', async () => {
    const { default: config } = await import('../vite.config.js')
    const plugin = config.plugins.flat().find((p: { name?: string }) => p?.name === 'magazin-csp')
    const html = plugin.transformIndexHtml.handler('<head>\n    <meta charset="utf-8" />\n</head>')
    expect(html).toContain(`<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${contentSecurityPolicy()}" />`)
    expect(() => plugin.transformIndexHtml.handler('<head></head>')).toThrow(/charset/)
  })
})
