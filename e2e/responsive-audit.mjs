// responsive-audit.mjs — signs in as every role of the Kosovo demo workspace
// (`npm run demo:kosovo` in backend/) at phone, tablet, laptop and desktop
// sizes, opens every screen, and reports what breaks: sideways scrolling (and
// the elements that cause it), JavaScript errors, failed API calls, and tap
// targets under 40 px on touch screens. A screenshot per screen lands in
// report/responsive/.
//
//   node responsive-audit.mjs                     # http://localhost:3002
//   WEB_URL=http://localhost:5173 node responsive-audit.mjs
//   ONLY=phone,desktop ROLES=owner,driver node responsive-audit.mjs
//   BROWSER=webkit node responsive-audit.mjs       # Safari's engine (iPhone, iPad, Mac)
//   APP_LANG=sq node responsive-audit.mjs          # in Albanian: longer words, same checks
import { chromium, webkit } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'

const BASE = process.env.WEB_URL || 'http://localhost:3002'
const APP_LANG = process.env.APP_LANG || 'en'
// The app's own dictionaries, to find buttons by their translated names.
const DICT = APP_LANG === 'en' ? {} : (await import(`../src/i18n-${APP_LANG}.ts`))[APP_LANG.toUpperCase()]
const tr = (s) => DICT[s] ?? s
const ENGINE = process.env.BROWSER === 'webkit' ? webkit : chromium
const OUT = new URL(`./report/responsive/${process.env.BROWSER === 'webkit' ? 'webkit-' : ''}${APP_LANG === 'en' ? '' : APP_LANG + '-'}`, import.meta.url).pathname
mkdirSync(new URL('./report/responsive/', import.meta.url).pathname, { recursive: true })
const PW = 'Dardania-2026'
const D = '@dardania-demo.com'

const VIEWPORTS = [
  { name: 'phone-small', width: 360, height: 740, touch: true },   // common Android
  { name: 'phone', width: 390, height: 844, touch: true },         // iPhone 15
  { name: 'tablet', width: 820, height: 1180, touch: true },       // iPad Air portrait
  { name: 'laptop', width: 1280, height: 720, touch: false },
  { name: 'desktop', width: 1920, height: 1080, touch: false },
].filter((v) => !process.env.ONLY || process.env.ONLY.split(',').includes(v.name))

const ROLES = [
  { key: 'owner', portal: 'Owner', email: `pronari${D}` },
  { key: 'manager', portal: 'Staff', email: `menaxheri${D}` },
  { key: 'finance', portal: 'Staff', email: `financa${D}` },
  { key: 'warehouse', portal: 'Staff', email: `magazina${D}` },
  { key: 'driver', portal: 'Staff', email: `shoferi${D}` },
  { key: 'client', portal: 'Client', email: `liria${D}` },
].filter((r) => !process.env.ROLES || process.env.ROLES.split(',').includes(r.key))

const NAV = '.sb-item, .port-nav-item'

async function login(page, role) {
  await page.goto(BASE + '/')
  await page.locator('.portal-card', { hasText: tr(role.portal) }).click()
  await page.locator('input[type=email]').fill(role.email)
  await page.locator('input[type=password]').fill(PW)
  await page.locator('input[type=password]').press('Enter')
  await page.waitForSelector('.sb-nav, .port-nav, .tabbar', { timeout: 20000 })
  await page.waitForTimeout(800)
}

/** Every nav label, whether the sidebar is on screen or folded into the drawer. */
const navLabels = (page) => page.$$eval(NAV, (els) => [...new Set(els.map((e) => e.textContent.replace(/[\d★]+$/, '').trim()).filter(Boolean))])

/** Visible and inside the window (a closed drawer sits just off the left edge). */
async function onScreen(loc) {
  if (!(await loc.count()) || !(await loc.isVisible())) return false
  const b = await loc.boundingBox()
  const vw = loc.page().viewportSize().width
  return !!b && b.x >= 0 && b.x + b.width / 2 < vw
}

async function openScreen(page, label) {
  const item = page.locator(NAV).filter({ hasText: label }).first()
  if (!(await onScreen(item))) {
    const tab = page.locator('.tabbar .tab').filter({ hasText: label }).first()
    if (await onScreen(tab)) { await tab.click(); await page.waitForTimeout(500); return true }
    const more = page.locator('.tabbar .tab').filter({ hasText: tr('More') }).first()
    const burger = page.locator(`button[aria-label="${tr('Open menu')}"]`).first()
    if (await onScreen(more)) await more.click()
    else if (await onScreen(burger)) await burger.click()
    await page.waitForTimeout(400)
  }
  if (!(await onScreen(item))) return false
  await item.click()
  await page.waitForTimeout(600)
  return true
}

/** What is wrong with the screen as it is now. */
const inspect = (page, touch, width) => page.evaluate(({ touch, width }) => {
  // Phones widen the layout to fit content that is too wide, so innerWidth
  // can grow with the bug; compare against the device width instead.
  const W = Math.min(window.innerWidth, width)
  const doc = document.documentElement
  const scrollsSideways = doc.scrollWidth > W + 1
  const sel = (el) => {
    let s = el.tagName.toLowerCase()
    if (el.id) s += '#' + el.id
    const cls = [...el.classList].slice(0, 2).join('.')
    if (cls) s += '.' + cls
    const txt = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 30)
    return txt ? `${s} "${txt}"` : s
  }
  // Elements that poke past the right edge without a scrolling ancestor to hold them.
  const clipped = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX
      if (o === 'auto' || o === 'scroll' || o === 'hidden' || o === 'clip') return true
    }
    return false
  }
  const offenders = []
  if (scrollsSideways) {
    for (const el of document.body.querySelectorAll('*')) {
      const r = el.getBoundingClientRect()
      if (r.width && r.right > W + 1 && !clipped(el)) {
        // keep only the outermost offender of each branch
        if (!offenders.some((o) => o.el.contains(el))) offenders.push({ el, right: Math.round(r.right) })
      }
      if (offenders.length > 6) break
    }
  }
  const small = []
  if (touch) {
    for (const el of document.querySelectorAll('button, a[href], [role=button], input[type=checkbox], select')) {
      // A checkbox in a label is as big as its label: a tap anywhere on it ticks the box.
      const r = (el.matches('input') && el.closest('label') || el).getBoundingClientRect()
      const st = getComputedStyle(el)
      if (!r.width || st.visibility === 'hidden' || r.bottom < 0 || r.top > window.innerHeight) continue
      if (Math.min(r.width, r.height) < 32) small.push(`${sel(el)} ${Math.round(r.width)}×${Math.round(r.height)}`)
    }
  }
  // Text that is cut off inside its own box (ellipsis is fine; overflow-wrap failures are not).
  const spill = []
  for (const el of document.querySelectorAll('h1, h2, h3, .btn, .kpi-value, .stat-value')) {
    const st = getComputedStyle(el)
    if (st.textOverflow === 'ellipsis') continue
    if (el.scrollWidth > el.clientWidth + 2 && st.overflowX !== 'visible') spill.push(sel(el))
  }
  return {
    scrollsSideways, pageWidth: doc.scrollWidth,
    offenders: offenders.map((o) => `${sel(o.el)} → ${o.right}px`),
    smallTargets: small.slice(0, 12), smallCount: small.length,
    spill: spill.slice(0, 8),
  }
}, { touch, width })

const findings = []
const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

const launchOpts = ENGINE === chromium ? { args: ['--no-sandbox'] } : {}
// Playwright's own browser, else a pre-installed Chromium (cloud containers: /opt/pw-browsers/chromium).
const browser = await ENGINE.launch(launchOpts).catch((e) => {
  if (ENGINE !== chromium) throw e
  return ENGINE.launch({ ...launchOpts, executablePath: process.env.CHROMIUM_PATH || '/opt/pw-browsers/chromium' })
})
for (const vp of VIEWPORTS) {
  for (const role of ROLES) {
    const ctx = await browser.newContext({
      viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch, isMobile: vp.touch && vp.width < 600,
      deviceScaleFactor: 1, locale: 'en-US',
    })
    ctx.setDefaultTimeout(8000)
    const page = await ctx.newPage()
    if (APP_LANG !== 'en') await page.addInitScript((l) => localStorage.setItem('mz_lang', l), APP_LANG)
    console.log(`… ${vp.name} ${role.key}`)
    const errors = []
    page.on('pageerror', (e) => errors.push('pageerror: ' + e.message))
    page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)) })
    page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 400) errors.push(`HTTP ${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`) })
    try {
      await login(page, role)
    } catch (e) {
      findings.push({ vp: vp.name, role: role.key, screen: 'login', error: String(e).slice(0, 200), errors })
      await page.screenshot({ path: `${OUT}${vp.name}-${role.key}-login-FAILED.png` })
      await ctx.close(); continue
    }
    const labels = await navLabels(page)
    for (const label of labels) {
      errors.length = 0
      let ok = false
      try { ok = await openScreen(page, label) } catch (e) { ok = false; if (process.env.DEBUG) console.log(String(e).slice(0, 1500)) }
      if (!ok) { findings.push({ vp: vp.name, role: role.key, screen: label, error: 'could not reach this screen from the navigation' }); continue }
      const r = await inspect(page, vp.touch, vp.width)
      await page.screenshot({ path: `${OUT}${vp.name}-${role.key}-${slug(label)}.png` })
      findings.push({ vp: vp.name, role: role.key, screen: label, ...r, errors: [...errors] })
    }
    await ctx.close()
  }
}
await browser.close()

writeFileSync(OUT + 'findings.json', JSON.stringify(findings, null, 2))
const bad = findings.filter((f) => f.error || f.scrollsSideways || f.errors?.length || f.spill?.length)
console.log(`${findings.length} screens checked, ${bad.length} with problems.\n`)
for (const f of bad) {
  console.log(`[${f.vp}] ${f.role} › ${f.screen}`)
  if (f.error) console.log('   ✗ ' + f.error)
  if (f.scrollsSideways) console.log(`   ↔ page is ${f.pageWidth}px wide: ${f.offenders.join(' | ')}`)
  for (const e of f.errors || []) console.log('   ! ' + e)
  if (f.spill?.length) console.log('   ✂ text cut: ' + f.spill.join(' | '))
}
const tiny = findings.filter((f) => f.smallCount)
if (tiny.length) {
  console.log('\nSmall tap targets (<32 px) on touch screens:')
  for (const f of tiny) console.log(`[${f.vp}] ${f.role} › ${f.screen}: ${f.smallCount} — ${f.smallTargets.slice(0, 4).join(' | ')}`)
}
