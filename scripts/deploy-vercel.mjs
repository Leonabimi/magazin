// deploy-vercel.mjs — publishes the web app on Vercel, with /api forwarded to
// a Magazin server. Vercel only serves the files; the API and its database
// run wherever BACKEND points (this laptop through a tunnel for testing, the
// production server later — see docs/DEPLOY.md).
//
//   BACKEND=https://xyz.trycloudflare.com node scripts/deploy-vercel.mjs
//   BACKEND=https://app.yourcompany.com node scripts/deploy-vercel.mjs
//
// Needs the Vercel CLI, signed in (`vercel login`). The first run creates the
// project "magazin"; later runs replace it at the same address.
// VERCEL_TEMPORARY=1 publishes without an account: a temporary deployment
// that can be claimed into an account later (its address is new each time).
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'

const backend = (process.env.BACKEND || '').replace(/\/+$/, '')
if (!/^https:\/\/[^/]+$/.test(backend)) {
  console.error('Set BACKEND to the server address, e.g. BACKEND=https://app.example.com')
  process.exit(1)
}
const health = await fetch(`${backend}/api/health`).then((r) => r.json()).catch(() => null)
if (!health?.ok) { console.error(`${backend}/api/health does not answer — is the server (and tunnel) running?`); process.exit(1) }

const root = new URL('..', import.meta.url).pathname
// The folder's name is the Vercel project's name; its .vercel link is kept so
// every run updates the same project.
const out = new URL('../.vercel-deploy/magazin/', import.meta.url).pathname
// Same-origin /api (no VITE_API_URL). Demo helpers (one-click demo logins,
// the offline fallback, the tour) are on: this is the test link. Every other
// build leaves them off unless VITE_DEMO=1; VITE_DEMO=0 turns them off here too.
execFileSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit', env: { ...process.env, VITE_DEMO: process.env.VITE_DEMO ?? '1', VITE_API_URL: '' } })
mkdirSync(out, { recursive: true })
for (const f of readdirSync(out)) if (f !== '.vercel') rmSync(out + f, { recursive: true, force: true })
cpSync(new URL('../dist/', import.meta.url).pathname, out, { recursive: true })
writeFileSync(out + 'vercel.json', JSON.stringify({
  rewrites: [
    { source: '/api/:path*', destination: `${backend}/api/:path*` },
    // The public Privacy Policy and Terms pages (backend/src/legal.ts), for the app stores.
    { source: '/:page(privacy|terms)', destination: `${backend}/api/:page` },
    { source: '/((?!assets/|.*\\.[a-z0-9]+$).*)', destination: '/index.html' },   // the app's own routes
  ],
  headers: [
    { source: '/assets/(.*)', headers: [{ key: 'cache-control', value: 'public, max-age=31536000, immutable' }] },
    { source: '/(sw.js|index.html)?', headers: [{ key: 'cache-control', value: 'no-cache' }] },
    { source: '/(.*)', headers: [
      { key: 'x-content-type-options', value: 'nosniff' },
      { key: 'referrer-policy', value: 'strict-origin-when-cross-origin' },
      { key: 'x-frame-options', value: 'DENY' },
    ] },
  ],
}, null, 2))
const temporary = process.env.VERCEL_TEMPORARY === '1'
execFileSync('vercel', ['deploy', ...(temporary ? ['--temporary'] : ['--prod']), '--yes', out], { stdio: 'inherit' })
console.log(`\nAPI: ${backend}`)
