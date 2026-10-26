// golden-path.mjs — one order through every role, in the real UI of a running
// app with the Kosovo demo data: the shop orders from its portal, the General
// Manager approves, Finance invoices, the Warehouse picks, the driver (on a phone)
// delivers with cash at the door and hands the cash over, Finance sees the
// payment, and the shop sees its order delivered and its invoice paid. The API
// is only used to check what each step did. It places a real order, so point it
// at a test server (the default is the dev server), never at one people use.
//
//   WEB_URL=http://localhost:5173 node golden-path.mjs        (BROWSER=webkit for Safari's engine)
import { chromium, webkit } from '@playwright/test'

const BASE = process.env.WEB_URL || 'http://localhost:5173'
const API = `${BASE}/api`
const PW = 'Dardania-2026'
const D = '@dardania-demo.com'
const ENGINE = process.env.BROWSER === 'webkit' ? webkit : chromium
const PHONE = { width: 390, height: 844 }
const LAPTOP = { width: 1280, height: 900 }

const problems = []
const results = []
const browser = await ENGINE.launch({ args: ENGINE === chromium ? ['--no-sandbox'] : [] })

async function apiLogin(email, portal) {
  const r = await fetch(`${API}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: PW, portal }) })
  return (await r.json()).token
}
const apiGet = async (tok, path) => (await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${tok}` } })).json()

async function signIn(portal, email, viewport = LAPTOP) {
  const ctx = await browser.newContext({ viewport, hasTouch: viewport === PHONE, isMobile: viewport === PHONE && ENGINE === chromium })
  const page = await ctx.newPage()
  page.on('pageerror', (e) => problems.push(`${email}: page error: ${e.message}`))
  page.on('response', (r) => { if (r.url().includes('/api/') && r.status() >= 500) problems.push(`${email}: ${r.status()} ${r.request().method()} ${r.url()}`) })
  await page.goto(BASE)
  await page.locator('.portal-card', { hasText: { owner: 'Owner', staff: 'Staff', client: 'Client' }[portal] }).click()
  const form = page.locator('form.login-form')
  await form.getByLabel(portal === 'client' ? 'Contact email' : 'Work email').fill(email)
  await form.getByLabel('Password').fill(PW)
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/auth/login') && r.status() === 200),
    form.locator('button[type="submit"]').click(),
  ])
  await page.waitForLoadState('networkidle')
  return { ctx, page }
}

async function step(name, fn) {
  const t0 = Date.now()
  try {
    const note = await fn()
    results.push({ name, ok: true, ms: Date.now() - t0, note })
    console.log(`PASS  ${name}  (${Date.now() - t0} ms)${note ? `  ${note}` : ''}`)
  } catch (e) {
    results.push({ name, ok: false, ms: Date.now() - t0, note: String(e.message).split('\n')[0] })
    console.log(`FAIL  ${name}  ${String(e.message).split('\n')[0]}`)
    throw e
  }
}

/** Presses the role's button on the row/card of one order and waits for the API to accept it. */
async function pressOnOrder(page, code, label, urlPart) {
  const row = page.locator('tr:visible, .ocard:visible, [class*="card"]:visible', { hasText: code }).filter({ has: page.getByRole('button', { name: label }) }).first()
  await row.waitFor({ timeout: 20_000 })
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().includes(urlPart) && r.request().method() === 'POST', { timeout: 20_000 }),
    row.getByRole('button', { name: label }).first().click(),
  ])
  if (res.status() !== 200) throw new Error(`${label}: HTTP ${res.status()} ${await res.text()}`)
}

const owner = await apiLogin(`pronari${D}`, 'owner')
let order = null
let shopSession = null

try {
  await step('Shop orders from its portal (Market Liria, laptop)', async () => {
    shopSession = await signIn('client', `liria${D}`)
    const { page } = shopSession
    await page.getByRole('button', { name: /^Catalog/ }).first().click()
    const adds = page.getByRole('button', { name: 'Add to cart' })
    await adds.first().waitFor()
    for (let i = 0; i < 6; i++) await adds.nth(i).click()
    await page.getByRole('button', { name: /^Cart/ }).first().click()
    const place = page.getByRole('button', { name: 'Place order' })
    await place.waitFor()
    if (await place.isDisabled()) {
      // Under the minimum order: add more of what is in the cart.
      for (let i = 0; i < 10 && await place.isDisabled(); i++) await page.getByRole('button', { name: /Increase|\+/ }).first().click().catch(() => {})
    }
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/orders') && r.request().method() === 'POST'),
      place.click(),
    ])
    if (res.status() !== 200) throw new Error(`Place order: HTTP ${res.status()} ${await res.text()}`)
    order = (await res.json()).order
    if (order.stage !== 'pending') throw new Error(`placed order is ${order.stage}`)
    return `${order.code}, ${order.lines.length} lines, €${order.total}`
  })

  await step('General Manager approves it (My tasks, laptop)', async () => {
    const { page, ctx } = await signIn('staff', `menaxheri${D}`)
    await pressOnOrder(page, order.code, 'Approve', `/orders/${order.id}/approve`)
    await ctx.close()
  })

  await step('Finance issues the invoice', async () => {
    const { page, ctx } = await signIn('staff', `financa${D}`)
    await pressOnOrder(page, order.code, 'Generate invoice', `/orders/${order.id}/invoice`)
    await ctx.close()
    const inv = (await apiGet(owner, '/invoices')).invoices.find((i) => i.order_id === order.id)
    if (!inv) throw new Error('no invoice for the order')
    return `${inv.code}, €${inv.total}`
  })

  let driverEmail = null
  await step('Warehouse picks it; a driver is given automatically', async () => {
    const { page, ctx } = await signIn('staff', `magazina${D}`)
    await pressOnOrder(page, order.code, 'Mark picked', `/orders/${order.id}/pick`)
    await ctx.close()
    const o = (await apiGet(owner, `/orders/${order.id}`)).order
    if (o.stage !== 'delivery' || !o.driver_user_id) throw new Error(`after picking: stage ${o.stage}, driver ${o.driver_name}`)
    const team = (await apiGet(owner, '/team')).members
    driverEmail = team.find((m) => m.user_id === o.driver_user_id || m.id === o.driver_user_id)?.email
    if (!driverEmail) throw new Error(`driver ${o.driver_name} not found in /team`)
    return `driver ${o.driver_name}`
  })

  await step('Driver delivers on a phone, takes the cash, hands it over', async () => {
    const { page, ctx } = await signIn('staff', driverEmail, PHONE)
    const o = (await apiGet(owner, `/orders/${order.id}`)).order
    await page.getByText(order.code).first().click()
    await page.getByRole('tab', { name: 'Proof' }).or(page.getByRole('button', { name: 'Proof' })).first().click()
    await page.getByLabel('Cash received (€)').fill(String(o.amount_due).replace('.', ','))
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.url().includes(`/orders/${order.id}/deliver`) && r.request().method() === 'POST'),
      page.getByRole('button', { name: 'Confirm delivery' }).last().click(),
    ])
    if (res.status() !== 200) throw new Error(`deliver: HTTP ${res.status()} ${await res.text()}`)
    const sent = JSON.parse(res.request().postData() || '{}')
    if (Math.abs(Number(sent.cashCollected) - o.amount_due) > 0.004) throw new Error(`cash sent ${sent.cashCollected}, due ${o.amount_due}`)
    await page.keyboard.press('Escape').catch(() => {})
    // On a phone "My cash" sits in the side menu (off screen); the tab bar has "Cash".
    await page.locator('.tabbar, nav').getByRole('button', { name: /^Cash$/ }).first().click()
    // The Cash screen shows Hand over, or (a day Finance already counted) who counted it.
    const handOver = page.getByRole('button', { name: /^Hand over/ })
    await handOver.or(page.getByText(/^Counted by /)).first().waitFor({ timeout: 15_000 })
    let handed = 'handed over'
    if (await handOver.count()) {
      const [h] = await Promise.all([
        page.waitForResponse((r) => r.url().includes('/cash/mine/handover') && r.request().method() === 'POST'),
        handOver.first().click(),
      ])
      if (h.status() !== 200) throw new Error(`hand over: HTTP ${h.status()} ${await h.text()}`)
    } else handed = 'no Hand over: the day was already counted'
    await ctx.close()
    return `€${o.amount_due} collected (typed as "${String(o.amount_due).replace('.', ',')}"), ${handed}`
  })

  await step('Finance counts the driver’s cash; the invoice is paid', async () => {
    const inv = (await apiGet(owner, '/invoices')).invoices.find((i) => i.order_id === order.id)
    if (inv.status !== 'paid') throw new Error(`invoice ${inv.code} is ${inv.status}, paid ${inv.amount_paid}`)
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Belgrade' })
    const days = (await apiGet(owner, `/cash/drivers?day=${today}`)).days || []
    const day = days.find((d) => d.total > 0 && d.declared != null && !d.confirmedAt)
    if (!day) {
      // Counted earlier today: this delivery's cash must show as late on that day.
      const counted = days.find((d) => d.confirmedAt && d.late >= order.total - 0.004)
      if (!counted) throw new Error(`no driver day waiting for a count on ${today}, and no late cash: ${JSON.stringify(days).slice(0, 300)}`)
      return `${inv.code} paid; ${counted.driverName}'s day was counted before, so €${counted.late} shows as late (a day is counted once)`
    }
    const { page, ctx } = await signIn('staff', `financa${D}`)
    await page.getByRole('button', { name: /^Driver cash/ }).first().click()
    await page.getByLabel(`Counted: ${day.driverName}`).fill(String(day.total).replace('.', ','))
    const [res] = await Promise.all([
      page.waitForResponse((r) => r.url().includes('/cash/drivers/confirm') && r.request().method() === 'POST'),
      page.getByRole('button', { name: 'Confirm' }).first().click(),
    ])
    if (res.status() !== 200) throw new Error(`count: HTTP ${res.status()} ${await res.text()}`)
    await ctx.close()
    const after = ((await apiGet(owner, `/cash/drivers?day=${today}`)).days || []).find((d) => d.driverId === day.driverId)
    if (!after?.confirmedAt || Math.abs(after.difference) > 0.004) throw new Error(`after the count: ${JSON.stringify(after)}`)
    return `${inv.code} paid; ${day.driverName}: expected €${after.expected}, counted €${after.counted}, difference €${after.difference}`
  })

  await step('Shop sees the order delivered and the invoice paid', async () => {
    const { page } = shopSession
    await page.reload()
    await page.waitForLoadState('networkidle')
    await page.getByRole('button', { name: /^My orders/ }).first().click()
    await page.locator('tr:visible', { hasText: order.code }).filter({ hasText: 'Delivered' }).first().waitFor({ timeout: 15_000 })
    const mine = await apiLogin(`liria${D}`, 'client')
    const o = (await apiGet(mine, `/orders/${order.id}`)).order
    const inv = (await apiGet(mine, '/invoices')).invoices.find((i) => i.order_id === order.id)
    if (o.stage !== 'delivered' || inv?.status !== 'paid') throw new Error(`shop sees ${o.stage}, invoice ${inv?.status}`)
    await shopSession.ctx.close()
  })
} catch { /* reported by step() */ }

await browser.close()
console.log(problems.length ? `\nProblems seen in the browser:\n${problems.join('\n')}` : '\nNo page errors and no server errors in the browser.')
console.log(`${results.filter((r) => r.ok).length}/${results.length} steps passed`)
process.exit(results.every((r) => r.ok) && !problems.length && results.length === 7 ? 0 : 1)
