// Temporary read-only UI audit — collects fonts/sizes/colors/buttons/numbers per screen.
import { test } from '@playwright/test'
import { writeFileSync, mkdirSync } from 'node:fs'
const OUT = process.env.AUDIT_OUT
mkdirSync(OUT + '/shots', { recursive: true })
const results = {}

async function login(page, portal, email, pw) {
  await page.goto('/')
  await page.locator('.portal-card', { hasText: portal }).click()
  await page.locator('input[type=email]').fill(email)
  await page.locator('input[type=password]').fill(pw)
  const cta = { Owner: 'Continue to workspace', Staff: 'Enter your workspace', Client: 'Enter client portal' }[portal]
  await page.getByRole('button', { name: cta }).click()
  await page.waitForSelector('.sb-nav, .port-nav', { timeout: 20000 })
  await page.waitForTimeout(800)
}

async function audit(page, name) {
  await page.waitForTimeout(500)
  await page.screenshot({ path: `${OUT}/shots/${name}.png`, fullPage: true })
  results[name] = await page.evaluate(() => {
    const vis = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' }
    const fam = {}, size = {}, weight = {}, colors = {}, radii = {}
    const textEls = [...document.querySelectorAll('body *')].filter(el => vis(el) && [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()))
    for (const el of textEls) {
      const s = getComputedStyle(el)
      const f = s.fontFamily.split(',')[0].replace(/"/g, '').trim()
      fam[f] = (fam[f] || 0) + 1
      size[s.fontSize] = (size[s.fontSize] || 0) + 1
      weight[s.fontWeight] = (weight[s.fontWeight] || 0) + 1
      colors[s.color] = (colors[s.color] || 0) + 1
    }
    const btns = [...document.querySelectorAll('button, [role=button], a.btn')].filter(vis)
    const btnInfo = btns.map(b => { const r = b.getBoundingClientRect(); const s = getComputedStyle(b); return { t: (b.innerText || b.getAttribute('aria-label') || b.title || '').trim().slice(0, 40), h: Math.round(r.height), w: Math.round(r.width), fs: s.fontSize, r: s.borderRadius, bg: s.backgroundColor, cls: b.className.toString().slice(0, 50) } })
    for (const b of btns) { const r = getComputedStyle(b).borderRadius; radii[r] = (radii[r] || 0) + 1 }
    const tiny = btnInfo.filter(b => b.h < 28 || b.w < 28)
    const unlabeled = btnInfo.filter(b => !b.t)
    // number formats
    const txt = document.body.innerText
    const money = [...new Set(txt.match(/[€$£]\s?-?[\d.,]+[kKmM]?|-?[\d.,]+\s?[€$£]/g) || [])].slice(0, 40)
    const pct = [...new Set(txt.match(/-?\d+(?:[.,]\d+)?\s?%/g) || [])].slice(0, 30)
    const nanUndef = (txt.match(/NaN|undefined|null|Infinity|\[object/g) || [])
    const overflow = [...document.querySelectorAll('body *')].filter(el => vis(el) && el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).overflowX === 'visible' && el.children.length === 0).slice(0, 10).map(el => el.innerText.slice(0, 40))
    return { fam, size, weight, nColors: Object.keys(colors).length, radii, nBtns: btns.length, tiny: tiny.slice(0, 15), unlabeled: unlabeled.slice(0, 10), btnHeights: [...new Set(btnInfo.map(b => b.h))].sort((a, b) => a - b), btnFont: [...new Set(btnInfo.map(b => b.fs))], money, pct, nanUndef, overflow, title: document.title }
  })
}
async function nav(page, c, label) { await page.locator(c).getByText(label, { exact: true }).first().click(); await page.waitForTimeout(500) }

const tours = [
  ['Owner', 'owner@northwind.test', 'NW-pass-2026', '.sb-nav', 'owner', ['Dashboard','Businesses','Team','Products','Orders','Dispatch','Invoices','Analytics','Roles & permissions','Audit log','Workspace settings']],
  ['Staff', 'marc@northwind.test', 'grove-4299', '.port-nav', 'manager', ['My tasks','Team load','Product catalog','Alerts']],
  ['Staff', 'pau@northwind.test', 'cedar-1220', '.port-nav', 'finance', ['My tasks','Receivables']],
  ['Staff', 'nadia@northwind.test', 'grove-6198', '.port-nav', 'warehouse', ['My tasks','Inventory']],
  ['Staff', 'ismael@northwind.test', 'amber-3830', '.port-nav', 'driver', ['My tasks',"Today's route"]],
  ['Client', 'client+c-005@nw.test', 'NWclient-2026', '.port-nav', 'client', ['Dashboard','Catalog','My orders','Live tracking','Invoices','Account']],
]
test('login', async ({ page }) => { await page.goto('/'); await audit(page, 'login') })
for (const [portal, email, pw, c, role, screens] of tours) {
  test(role, async ({ page }) => {
    const errors = []
    page.on('console', m => m.type() === 'error' && errors.push(m.text().slice(0, 160)))
    page.on('pageerror', e => errors.push('PAGEERR ' + e.message.slice(0, 160)))
    await login(page, portal, email, pw)
    for (const s of screens) { await nav(page, c, s); await audit(page, `${role}-${s.replace(/[^a-z]/gi, '_')}`) }
    if (role === 'owner') { await nav(page, c, 'Orders'); await page.locator('.cp-order').first().click(); await audit(page, 'owner-order_detail') }
    results[role + '_errors'] = [...new Set(errors)]
  })
}
test.afterAll(() => writeFileSync(`${OUT}/audit.json`, JSON.stringify(results, null, 1)))
