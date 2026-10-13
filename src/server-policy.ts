// server-policy.ts — which servers the app may talk to. A server address typed
// on the sign-in screen (api.ts, screens/login.tsx) needs https://; plain
// http:// is accepted only for this computer, the Android emulator's name for
// it (10.0.2.2) and private network addresses. Also the Content-Security-Policy
// that vite.config.js writes into the built index.html. Pure (no DOM, no
// translations), because the build imports it too.

/** localhost, 127.x, ::1, 10.x (10.0.2.2 included), 172.16–31.x and 192.168.x. */
export function isLocalHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[(.*)\]$/, '$1')
  if (h === 'localhost' || h === '::1') return true
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h)
  if (!m) return false
  const [a, b, c, d] = m.slice(1).map(Number)
  if ([a, b, c, d].some((n) => n > 255)) return false
  return a === 127 || a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

/** What is wrong with a server address: '' (nothing), 'invalid', or 'insecure' (plain http to a public host). */
export type AddressProblem = '' | 'invalid' | 'insecure'

export function serverAddressProblem(url: string): AddressProblem {
  if (url.startsWith('/') && !url.startsWith('//')) return ''   // same origin (/api)
  let u: URL
  try { u = new URL(url) } catch { return 'invalid' }
  if (!u.hostname) return 'invalid'
  if (u.protocol === 'https:') return ''
  if (u.protocol === 'http:') return isLocalHost(u.hostname) ? '' : 'insecure'
  return 'invalid'
}

/**
 * The Content-Security-Policy of the built app: web, phone and desktop.
 * - Scripts only from the app itself. 'wasm-unsafe-eval' lets the barcode
 *   reader and the receipt's QR code compile their WebAssembly; it does not
 *   allow JavaScript eval.
 * - Styles inline (React, Leaflet, printouts) and from Google Fonts; images
 *   (map tiles) from any https host.
 * - connect-src can't name the server: the phone and desktop apps ask for it at
 *   sign-in. So: any https host, and http only on this computer. A dev build
 *   (MZ_DEV_HTTP=1, docs/MOBILE.md) also allows plain http, for the emulator
 *   and a laptop on the Wi-Fi. A policy can't name address ranges, so the app
 *   itself (serverAddressProblem) keeps that to local addresses.
 * - No frame-ancestors: browsers ignore it in a <meta> tag. The server sends it
 *   as a header (backend/src/app.ts).
 */
export function contentSecurityPolicy({ devHttp = false }: { devHttp?: boolean } = {}): string {
  return [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    `connect-src 'self' https: http://localhost:* http://127.0.0.1:*${devHttp ? ' http:' : ''}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ')
}
