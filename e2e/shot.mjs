// shot.mjs — one screenshot of one screen, as one role of the Kosovo demo, so
// a change can be looked at without writing a Playwright script. Prints the
// file it wrote, the nav labels it found, and any JavaScript errors or failed
// API calls on the way.
//
//   node shot.mjs <role> [nav label] [size]
//   node shot.mjs owner Invoices                 # laptop size (1280×720)
//   node shot.mjs driver "My cash" phone         # phone, phone-small, tablet, laptop, desktop
//   node shot.mjs client                         # just after sign-in
//   APP_LANG=sq FULL=1 node shot.mjs finance "Driver cash"   # Albanian UI (give the English label), whole page
//   WEB_URL=http://localhost:3001 OUT=/tmp/x.png node shot.mjs manager
//
// roles: owner manager finance warehouse driver client. Needs the app running
// (default http://localhost:5173) and `npm run demo:kosovo` in backend/.
// Screenshots land in report/shots/ (not committed). Without Playwright's own
// browser it falls back to CHROMIUM_PATH or /opt/pw-browsers/chromium.
import { chromium } from '@playwright/test'
import { mkdirSync } from 'node:fs'

const [role = 'owner', label = '', size = 'laptop'] = process.argv.slice(2)
const BASE = process.env.WEB_URL || 'http://localhost:5173'
const D = '@dardania-demo.com'
const ROLES = {
  owner: ['Owner', `pronari${D}`], manager: ['Staff', `menaxheri${D}`], finance: ['Staff', `financa${D}`],
  warehouse: ['Staff', `magazina${D}`], driver: ['Staff', `shoferi${D}`], client: ['Client', `liria${D}`],
}
const SIZES = {
  'phone-small': [360, 740, true], phone: [390, 844, true], tablet: [820, 1180, true], laptop: [1280, 720, false], desktop: [1920, 1080, false],
}
if (!ROLES[role] || !SIZES[size]) {
  console.log(`usage: node shot.mjs <${Object.keys(ROLES).join('|')}> [nav label] [${Object.keys(SIZES).join('|')}]`)
  process.exit(1)
}
const [portal, email] = ROLES[role]
const [width, height, touch] = SIZES[size]
const lang = process.env.APP_LANG || 'en'
const dict = lang === 'en' ? {} : (await import(`../src/i18n-${lang}.ts`))[lang.toUpperCase()]
const tr = (s) => dict[s] ?? s

// Playwright's own browser, else a pre-installed Chromium (cloud containers: /opt/pw-browsers/chromium).
const launch = (o = {}) => chromium.launch({ args: ['--no-sandbox'], ...o })
const browser = await launch().catch(() => launch({ executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' }))
const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, isMobile: touch, locale: lang === 'sq' ? 'sq-AL' : 'en-US' })
const problems = []
page.on('pageerror', (e) => problems.push(`JS error: ${e.message}`))
page.on('response', (r) => { if (r.status() >= 400 && /\/api\/|:3001\//.test(r.url())) problems.push(`HTTP ${r.status()} ${r.request().method()} ${r.url()}`) })
await page.addInitScript((l) => { try { localStorage.setItem('mz_lang', l) } catch { /* storage unavailable */ } }, lang)

try {
  await page.goto(BASE + '/')
  await page.locator('.portal-card', { hasText: tr(portal) }).click()
  await page.locator('input[type=email]').fill(email)
  await page.locator('input[type=password]').fill('Dardania-2026')
  await page.locator('input[type=password]').press('Enter')
  await page.waitForSelector('.sb-nav, .port-nav, .tabbar', { timeout: 20000 })
  await page.waitForTimeout(800)
  const NAV = '.sb-item, .port-nav-item, .tabbar button, .tabbar a'
  const labels = await page.$$eval(NAV, (els) => [...new Set(els.map((e) => e.textContent.replace(/[\d★]+$/, '').trim()).filter(Boolean))])
  console.log(`nav: ${labels.join(' · ')}`)
  if (label) {
    // The first matching nav item inside the window (a closed drawer sits just off-screen).
    const onScreen = async () => {
      for (const el of await page.locator(NAV, { hasText: tr(label) }).all()) {
        const b = await el.boundingBox()
        if (b && b.width > 0 && b.x >= 0 && b.x + b.width <= width && b.y >= 0 && b.y < height) return el
      }
      return null
    }
    let item = await onScreen()
    if (!item) {
      const menu = page.locator('.mbar-menu, .topbar-menu').filter({ visible: true }).first()   // phone/tablet: open the drawer
      if (await menu.count()) { await menu.click(); await page.waitForTimeout(400) }
      item = await onScreen()
    }
    if (!item) throw new Error(`no nav item "${label}" on screen; nav: ${labels.join(', ')}`)
    await item.click()
    await page.waitForTimeout(1200)
  }
  const out = process.env.OUT || new URL(`./report/shots/${role}-${(label || 'home').replace(/\W+/g, '-').toLowerCase()}-${size}.png`, import.meta.url).pathname
  mkdirSync(out.replace(/[^/]+$/, ''), { recursive: true })
  await page.screenshot({ path: out, fullPage: process.env.FULL === '1' })
  console.log(`wrote ${out}`)
} catch (e) {
  problems.push(`failed: ${e.message.split('\n')[0]}`)
} finally {
  console.log(problems.length ? problems.join('\n') : 'no JS errors or failed API calls')
  await browser.close()
}
process.exit(problems.some((p) => p.startsWith('failed')) ? 1 : 0)
