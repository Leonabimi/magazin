// desktop-smoke.mjs — drives the real desktop app (Electron, desktop/) the way
// a new customer would: first launch asks for the server address, then the
// owner, a driver and a client sign in and use real screens. Screenshots go
// to e2e/desktop-shots/.
//
// Expects: the web build copied into desktop/web (`cd desktop && npm run web`)
// and an API with the test fixture at MZ_API (default http://localhost:3001).
// MZ_DESKTOP_BIN=<packaged executable> tests a built app instead (CI does this
// with the unpacked installer contents). A packaged app has the Node inspector
// switched off (Electron fuses, docs/DESKTOP.md), so the test drives it through
// Chromium's DevTools port instead of Playwright's Electron launcher.
// Linux CI runs it under xvfb-run.
import { _electron as electron, chromium } from '@playwright/test'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const DESKTOP = fileURLToPath(new URL('../desktop/', import.meta.url))
const OUT = fileURLToPath(new URL('./desktop-shots/', import.meta.url))
const API = process.env.MZ_API || 'http://localhost:3001'
mkdirSync(OUT, { recursive: true })
const electronPath = process.env.MZ_DESKTOP_BIN ? '' : createRequire(join(DESKTOP, 'package.json'))('electron')
const profile = mkdtempSync(join(tmpdir(), 'magazin-desktop-'))

let n = 0
const step = (s) => console.log(`\n▶ ${s}`)
const failures = []
const check = (cond, label) => { console.log(`  ${cond ? '✓' : '✗'} ${label}`); if (!cond) failures.push(label) }

// Editors built on Electron (VS Code) export ELECTRON_RUN_AS_NODE to their
// terminals, which would start Electron as plain Node.
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const BIN = process.env.MZ_DESKTOP_BIN
const appEnv = { ...env, MAGAZIN_USER_DATA: profile, MAGAZIN_TEST: '1' }
// MZ_DESKTOP_ARGS adds switches, e.g. "--ozone-platform=headless" to run without a display (no xvfb).
const sandboxArgs = [...(process.env.CI ? ['--no-sandbox'] : []), ...(process.env.MZ_DESKTOP_ARGS || '').split(' ').filter(Boolean)]
const launch = () => BIN ? launchPackaged() : electron.launch({ executablePath: electronPath, args: [DESKTOP, ...sandboxArgs], env: appEnv })

// The packaged app over the DevTools protocol, with the few calls this test
// makes on Playwright's ElectronApplication.
async function launchPackaged() {
  // No session bus, as on CI: the app under test can't reach the notifications
  // or the keyring of the desktop you are working on.
  const noBus = { ...appEnv }
  delete noBus.DBUS_SESSION_BUS_ADDRESS
  const proc = spawn(BIN, ['--remote-debugging-port=0', ...sandboxArgs], { env: noBus, stdio: ['ignore', 'pipe', 'pipe'] })
  const exited = new Promise((resolve) => proc.once('exit', resolve))
  const endpoint = await new Promise((resolve, reject) => {
    let out = ''
    const read = (d) => { out += d; const m = /DevTools listening on (ws:\/\/\S+)/.exec(out); if (m) resolve(m[1]) }
    proc.stdout.on('data', read); proc.stderr.on('data', read)
    exited.then((code) => reject(new Error(`the app exited (${code}) before opening:\n${out}`)))
    setTimeout(() => reject(new Error(`the app opened no DevTools port in 30 s:\n${out}`)), 30_000)
  })
  const browser = await chromium.connectOverCDP(endpoint)
  // Playwright takes over downloads when it connects; give them back to the app (its Save handling is under test).
  await (await browser.newBrowserCDPSession()).send('Browser.setDownloadBehavior', { behavior: 'default' })
  const context = browser.contexts()[0]
  return {
    firstWindow: async () => context.pages()[0] || context.waitForEvent('page'),
    windows: () => context.pages(),
    evaluate: async () => { throw new Error('the main process is not reachable in a packaged app') },
    close: async () => {
      proc.kill('SIGTERM')   // Electron quits gracefully on SIGTERM, like closing the window
      await Promise.race([exited, new Promise((r) => setTimeout(r, 10_000))])
      if (proc.exitCode === null && proc.signalCode === null) proc.kill('SIGKILL')
    },
  }
}

// The page's Content-Security-Policy (src/server-policy.ts) must not block anything the app does.
const cspErrors = []
const watchCsp = (p) => p.on('console', (m) => { if (/Content.Security.Policy/i.test(m.text())) cspErrors.push(m.text()) })
let app = await launch()
let page = await app.firstWindow()
watchCsp(page)
const shot = async (name) => {
  const file = `${OUT}${String(++n).padStart(2, '0')}-${name}.png`
  // A picture to look at, not a check: some headless displays never deliver the frame.
  await page.screenshot({ path: file, timeout: 15_000 }).then(() => console.log('  shot', file), (e) => console.log(`  (no screenshot: ${String(e.message).split('\n')[0]})`))
}
const signIn = async (portal, email) => {
  await page.click(`.portal-card:has-text("${portal}")`)
  await page.fill('input[type=email]', email)
  await page.fill('input[type=password]', 'demo1234')
  await page.click('.login-cta')
  await page.waitForTimeout(1200)
  const err = await page.locator('.login-card .hint-box').innerText().catch(() => '')
  if (err) console.log('  sign-in message:', err)
}
const signOut = async () => {
  await page.locator('[aria-label="Sign out"], button:has-text("Sign out")').first().click()
  await page.waitForSelector('.login-card', { timeout: 15000 })
}

try {
  step('first launch')
  await page.waitForSelector('.login-card', { timeout: 30000 })
  await page.setViewportSize({ width: 1360, height: 860 }).catch(() => {})
  check(await page.evaluate(() => document.documentElement.getAttribute('data-platform')) === 'desktop', 'runs as the desktop app')
  check(page.url().startsWith('app://magazin/'), 'served from the app itself (works offline)')
  check(await page.locator('.login-server-open').isVisible(), 'asks for the server address')
  await shot('first-launch')

  step('connect to the server')
  await page.fill('.login-server-open input', API)
  await page.click('.login-server-open button[type=submit]')
  await page.waitForSelector('.login-server-msg.ok', { timeout: 15000 })
  check(true, 'server answered')

  step('owner signs in')
  await signIn('Owner', 'owner@leon.es')
  await page.waitForSelector('.main', { timeout: 30000 })
  // An Owner who hasn't accepted the current Terms is asked first (terms-gate.tsx).
  const gate = page.locator('[aria-labelledby="terms-title"]')
  if (await gate.isVisible({ timeout: 3000 }).catch(() => false)) {
    check(await gate.locator('button.btn-accent').isDisabled(), 'the terms must be ticked before continuing')
    await gate.locator('.terms-check input').check()
    await gate.locator('button.btn-accent').click()
    await gate.waitFor({ state: 'hidden', timeout: 10000 })
    check(true, 'the Owner accepts the terms')
  }
  await page.waitForTimeout(2500)
  check(await page.locator('.kpi, .dcard').count() > 0, 'owner dashboard renders')
  await shot('owner-dashboard')

  step('a new order shows up without a reload')
  const call = async (method, path, tok, body) => {
    const r = await fetch(`${API}${path}`, {
      method, headers: { ...(tok ? { authorization: `Bearer ${tok}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    })
    return r.json()
  }
  const shop = await call('POST', '/auth/login', null, { email: 'orders@barcremat.com', password: 'demo1234', portal: 'client' })
  const product = (await call('GET', '/products', shop.token)).products.find(p => p.active !== 0)
  const placed = await call('POST', '/orders', shop.token, { lines: [{ productId: product.id, qty: 1 }] })
  check(!!placed.order, 'a shop places an order from elsewhere')
  // Coming back to the window checks at once (otherwise within 30 s).
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  const seen = await page.waitForSelector('.toast-msg:has-text("New order to approve")', { timeout: 40000 }).then(() => true, () => false)
  check(seen, 'the owner is told about it while the app is open')
  await shot('new-order-alert')
  const badge = await app.evaluate(({ app }) => app.getBadgeCount()).catch(() => null)
  console.log('  app badge count:', badge)

  step('command palette from the keyboard')
  await page.keyboard.press(process.platform === 'darwin' ? 'Meta+K' : 'Control+K')
  await page.waitForTimeout(500)
  check(await page.locator('.cmd-back, .cmd').count() > 0, 'Ctrl/⌘+K opens the command palette')
  await shot('command-palette')
  await page.keyboard.press('Escape')

  step('orders')
  await page.locator('.sb-item:has-text("Orders")').first().click()
  await page.waitForTimeout(1500)
  await shot('owner-orders')

  step('exports save as files')
  await page.locator('.sb-item:has-text("Products")').first().click()
  await page.waitForTimeout(800)
  await page.click('button:has-text("Export")')
  let saved = false
  for (let i = 0; i < 10 && !saved; i++) { await page.waitForTimeout(300); saved = readdirSync(profile).some(f => /^products-.*\.csv$/.test(f)) }
  check(saved, 'Products → Export saved a CSV file')

  step('external links leave the app')
  const before = page.url()
  await page.evaluate(() => { const a = document.createElement('a'); a.href = 'https://example.com/'; a.target = '_blank'; document.body.appendChild(a); a.click(); a.remove() })
  await page.waitForTimeout(500)
  check(app.windows().length === 1 && page.url() === before, 'a web link does not open inside the app')

  step('session and server survive a restart')
  await app.close()
  app = await launch()
  page = await app.firstWindow()
  watchCsp(page)
  await page.waitForSelector('.main, .login-card', { timeout: 30000 })
  check(await page.locator('.main').count() === 1, 'reopened straight into the workspace')
  await page.waitForTimeout(1500)
  await shot('after-restart')

  step('driver')
  await signOut()
  check(await page.locator('.login-server-open').count() === 0, 'server address remembered')
  await signIn('Staff', 'andreu@leon.es')
  await page.waitForSelector('.port-main, .port-nav', { timeout: 30000 })
  await page.waitForTimeout(2000)
  await shot('driver-tasks')

  step('client places an order')
  await signOut()
  await signIn('Client', 'orders@barcremat.com')
  await page.waitForSelector('.port-main, .port-nav', { timeout: 30000 })
  await page.waitForTimeout(2000)
  await shot('client-portal')
  await page.locator('.port-nav-item:has-text("Catalog")').first().click()
  await page.waitForSelector('.cat-card-add[aria-label="Add to cart"]', { timeout: 15000 })
  await page.locator('.cat-card-add[aria-label="Add to cart"]').first().click()
  await page.waitForTimeout(500)
  await shot('client-catalog')
  check(cspErrors.length === 0, `no Content-Security-Policy violations${cspErrors.length ? `: ${cspErrors.join(' | ')}` : ''}`)
} catch (e) {
  failures.push(String(e?.message || e).split('\n')[0])
  console.error(e)
  await shot('failure').catch(() => {})
} finally {
  await app.close().catch(() => {})
  rmSync(profile, { recursive: true, force: true })
}

console.log(failures.length ? `\n✗ ${failures.length} check(s) failed:\n  - ${failures.join('\n  - ')}` : '\n✓ desktop app OK')
process.exit(failures.length ? 1 : 0)
