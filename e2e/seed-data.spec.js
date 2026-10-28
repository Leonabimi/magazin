// seed-data.spec.js — builds three independent "magazines" (supplier
// workspaces) by driving the real Magazin UI with Playwright, then runs the
// order pipeline and checks tenant isolation. Writes report/ at the end.
//
//   Prereq: API (cd backend && npm run dev) and web (npm run dev) both running.
//   Run:    cd e2e && npm run seed:data
import { test, expect } from '@playwright/test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  signUpOwner, signInPortal, gotoSection,
  inviteEmployee, addBusiness, addProduct, apiCall, API,
} from './lib/ui.js'
import { MAGAZINES, ORDER_PLAN, OWNER_PW_SUFFIX } from './fixtures/dataset.js'

test.describe.configure({ mode: 'serial' })

const REPORT = resolve(process.cwd(), 'report')
const SHOTS = resolve(REPORT, 'screenshots')
mkdirSync(SHOTS, { recursive: true })

const ROLE_KEY = { 'General Manager': 'manager', Finance: 'finance', Warehouse: 'warehouse', Driver: 'driver' }
const STAGE_ORDER = ['pending', 'approved', 'picking', 'delivery', 'delivered']

// Collected across the serial tests, emitted by the final "report" test.
const report = {
  builtAt: new Date().toISOString(),
  api: API,
  magazines: [],
  isolation: [],
  issues: [],
}
const bag = {} // tag -> { ownerToken, workspaceId, staffTokens, businesses, products, team }

// ──────────────────────────────────────────────────────────────────────
for (const mag of MAGAZINES) {
  test(`Magazine ${mag.tag} — build "${mag.name}" through the UI`, async ({ page }) => {
    const ownerPw = `${mag.tag}${OWNER_PW_SUFFIX}` // e.g. NW-pass-2026
    const rec = {
      tag: mag.tag, name: mag.name, city: mag.city,
      owner: { name: mag.owner.name, email: mag.owner.email, password: ownerPw },
      employees: [], businesses: [], products: [], clientLogins: [], orders: [],
    }

    // 1. Owner sign-up (creates a brand-new empty workspace)
    const ownerToken = await signUpOwner(page, {
      name: mag.owner.name, email: mag.owner.email, company: mag.name, password: ownerPw,
    })
    const me = await apiCall(page, ownerToken, 'GET', '/me')
    rec.workspaceId = me.body.workspace.id
    expect(me.body.role).toBe('owner')

    // 2. Employees — invite each via the Team screen, capture the temp password
    await gotoSection(page, 'Team')
    for (const emp of mag.employees) {
      const tempPassword = await inviteEmployee(page, emp)
      rec.employees.push({ ...emp, roleKey: ROLE_KEY[emp.role], tempPassword })
    }

    // 3. Businesses — add each via the Businesses screen
    await gotoSection(page, 'Businesses')
    for (const biz of mag.businesses) await addBusiness(page, biz)
    await page.locator('.page').screenshot({ path: `${SHOTS}/${mag.tag}-1-businesses.png` })

    // 4. Products — add each via the Products screen (readable SKUs like NW-P01)
    await gotoSection(page, 'Products')
    for (const [i, prod] of mag.products.entries()) {
      await addProduct(page, { ...prod, sku: `${mag.tag}-P${String(i + 1).padStart(2, '0')}` })
    }
    await page.locator('.page').screenshot({ path: `${SHOTS}/${mag.tag}-2-products.png` })

    // 5. Read back through the API and assert the counts landed
    const bizList = (await apiCall(page, ownerToken, 'GET', '/businesses')).body.businesses
    const prodList = (await apiCall(page, ownerToken, 'GET', '/products')).body.products
    const teamList = (await apiCall(page, ownerToken, 'GET', '/team')).body.members
    const staffCount = teamList.filter((m) => m.member_type === 'employee').length

    expect(bizList.length, 'businesses created').toBe(mag.businesses.length)
    expect(prodList.length, 'products created').toBe(mag.products.length)
    expect(staffCount, 'employees invited').toBe(mag.employees.length)

    rec.businesses = bizList.map((b) => ({ code: b.code, name: b.name, city: b.city, tier: b.tier, credit_limit: b.credit_limit, terms: b.payment_terms_days }))
    rec.products = prodList.map((p) => ({ sku: p.sku, name: p.name, category: p.category, price: p.sale_price, vat: p.vat_rate, on_hand: p.on_hand, par: p.par_level }))

    bag[mag.tag] = { ownerToken, workspaceId: rec.workspaceId, bizList, prodList, teamList, rec, mag }
    report.magazines.push(rec)
  })
}

// ──────────────────────────────────────────────────────────────────────
test('Order pipeline — clients place orders, staff move them through stages', async ({ page }) => {
  await page.goto('/') // any page; we only use apiCall from here

  for (let mi = 0; mi < MAGAZINES.length; mi++) {
    const mag = MAGAZINES[mi]
    const b = bag[mag.tag]
    const plan = ORDER_PLAN[mi]

    // staff tokens (one login per role, reusing captured temp passwords)
    const staffTok = {}
    for (const key of ['manager', 'finance', 'warehouse', 'driver']) {
      const emp = b.rec.employees.find((e) => e.roleKey === key)
      const r = await apiCall(page, null, 'POST', '/auth/login', { email: emp.email, password: emp.tempPassword, portal: 'staff' })
      expect(r.status, `${mag.tag} ${key} login`).toBe(200)
      staffTok[key] = r.body.token
    }
    const driverUserId = b.teamList.find((m) => m.role_key === 'driver').user_id

    for (const step of plan) {
      const biz = b.bizList[step.biz]
      const clientPw = `${mag.tag}client-2026`

      // client-portal login for this business (endpoint added during this run)
      const contact = await apiCall(page, b.ownerToken, 'POST', `/businesses/${biz.id}/contacts`, {
        name: `${biz.name} orders`, email: `client+${biz.code.toLowerCase()}@${mag.tag.toLowerCase()}.test`, password: clientPw,
      })
      expect(contact.status, `${mag.tag} client contact for ${biz.code}`).toBe(200)
      const clientEmail = `client+${biz.code.toLowerCase()}@${mag.tag.toLowerCase()}.test`
      if (!b.rec.clientLogins.find((c) => c.email === clientEmail)) {
        b.rec.clientLogins.push({ business: biz.name, email: clientEmail, password: clientPw })
      }

      // the client places the order
      const clientLogin = await apiCall(page, null, 'POST', '/auth/login', { email: clientEmail, password: clientPw, portal: 'client' })
      expect(clientLogin.status).toBe(200)
      const lines = step.lines.map(([pi, qty]) => ({ productId: b.prodList[pi].id, qty }))
      const placed = await apiCall(page, clientLogin.body.token, 'POST', '/orders', { businessId: biz.id, lines })
      expect(placed.status, `${mag.tag} place order for ${biz.code}`).toBe(200)
      const orderId = placed.body.order.id

      // staff drive it forward to the planned stage
      const target = STAGE_ORDER.indexOf(step.driveTo)
      const stepFns = [
        () => apiCall(page, staffTok.manager, 'POST', `/orders/${orderId}/approve`),
        () => apiCall(page, staffTok.finance, 'POST', `/orders/${orderId}/invoice`),
        () => apiCall(page, staffTok.warehouse, 'POST', `/orders/${orderId}/pick`),
        async () => {
          // Picking already gave it a driver (the shop's zone, else the least busy);
          // only the Owner assigns one, and only when none was free. That driver delivers it.
          const picked = (await apiCall(page, b.ownerToken, 'GET', `/orders/${orderId}`)).body.order
          let driverId = picked.driver_user_id
          if (!driverId) {
            await apiCall(page, b.ownerToken, 'POST', `/orders/${orderId}/assign-driver`, { driverUserId })
            driverId = driverUserId
          }
          const email = b.teamList.find((m) => m.user_id === driverId)?.email
          const emp = b.rec.employees.find((e) => e.email === email)
          const tok = emp ? (await apiCall(page, null, 'POST', '/auth/login', { email: emp.email, password: emp.tempPassword, portal: 'staff' })).body.token : staffTok.driver
          return apiCall(page, tok, 'POST', `/orders/${orderId}/deliver`, { signedByName: `${biz.contact || 'Receiver'}` })
        },
      ]
      for (let s = 0; s < target; s++) {
        const res = await stepFns[s]()
        expect(res.status, `${mag.tag} ${biz.code} step ${STAGE_ORDER[s + 1]}`).toBe(200)
      }

      const final = (await apiCall(page, b.ownerToken, 'GET', `/orders/${orderId}`)).body.order
      b.rec.orders.push({
        code: final.code, business: biz.name, items: final.item_count,
        total: final.total, stage: final.stage, planned_stage: step.driveTo,
      })
      expect(final.stage, `${mag.tag} ${biz.code} reached ${step.driveTo}`).toBe(step.driveTo)
    }
  }
})

// ──────────────────────────────────────────────────────────────────────
test('Owner UI renders live data — screenshots of Orders / Dispatch / Invoices', async ({ page }) => {
  const mag = MAGAZINES[0]
  await signInPortal(page, 'owner', mag.owner.email, `${mag.tag}${OWNER_PW_SUFFIX}`)
  await expect(page.locator('.sb-org b')).toHaveText(mag.name)

  await gotoSection(page, 'Orders')
  await expect(page.locator('tr:visible', { hasText: /ORD-\d+/ }).first()).toBeVisible()
  await page.locator('.page').screenshot({ path: `${SHOTS}/${mag.tag}-3-orders.png` })

  await gotoSection(page, 'Dispatch')
  await page.locator('.page').screenshot({ path: `${SHOTS}/${mag.tag}-4-dispatch.png` })

  await gotoSection(page, 'Invoices')
  await expect(page.locator('.emp-table tbody tr').first()).toBeVisible()
  await page.locator('.page').screenshot({ path: `${SHOTS}/${mag.tag}-5-invoices.png` })

  await gotoSection(page, 'Analytics')
  await page.locator('.page').screenshot({ path: `${SHOTS}/${mag.tag}-6-analytics.png` })
})

// ──────────────────────────────────────────────────────────────────────
test('Tenant isolation — Magazine IB cannot see Magazine NW / CW data', async ({ page }) => {
  const ib = MAGAZINES[1]
  const ibToken = await signInPortal(page, 'owner', ib.owner.email, `${ib.tag}${OWNER_PW_SUFFIX}`)
    .then(() => page.evaluate(() => localStorage.getItem('mz_token')))
  await expect(page.locator('.sb-org b')).toHaveText(ib.name)

  // UI: businesses screen shows only [IB] rows
  await gotoSection(page, 'Businesses')
  const bizNames = await page.locator('.biz-card .biz-card-hd > div > div').first().evaluateAll(
    (els) => els.map((e) => e.textContent),
  ).catch(() => [])
  const allBizText = await page.locator('.biz-grid').innerText()
  const isoBiz = {
    check: 'Businesses screen', onlyOwnTag: !/\[NW\]|\[CW\]/.test(allBizText) && /\[IB\]/.test(allBizText),
  }

  await gotoSection(page, 'Products')
  const allProdText = await page.locator('.biz-grid').innerText()
  const isoProd = {
    check: 'Products screen', onlyOwnTag: !/\[NW\]|\[CW\]/.test(allProdText) && /\[IB\]/.test(allProdText),
  }

  // API: IB owner asking for NW/CW resources by id -> 404
  const nw = bag.NW; const cw = bag.CW
  const probes = [
    ['GET NW business by id', 'GET', `/businesses/${nw.bizList[0].id}`],
    ['GET NW product by id', 'GET', `/products/${nw.prodList[0].id}`],
    ['GET CW business by id', 'GET', `/businesses/${cw.bizList[0].id}`],
    ['PATCH NW product', 'PATCH', `/products/${nw.prodList[0].id}`, { salePrice: 1 }],
  ]
  const apiProbes = []
  for (const [label, method, path, body] of probes) {
    const r = await apiCall(page, ibToken, method, path, body)
    apiProbes.push({ label, status: r.status, blocked: r.status === 404 })
    expect(r.status, label).toBe(404)
  }

  // IB counts match only its own dataset
  const ibBiz = (await apiCall(page, ibToken, 'GET', '/businesses')).body.businesses
  const ibProd = (await apiCall(page, ibToken, 'GET', '/products')).body.products
  expect(ibBiz.length).toBe(ib.businesses.length)
  expect(ibProd.length).toBe(ib.products.length)
  expect(ibBiz.every((b) => b.name.startsWith('[IB]'))).toBe(true)
  expect(ibProd.every((p) => p.name.startsWith('[IB]'))).toBe(true)

  report.isolation.push(isoBiz, isoProd, ...apiProbes,
    { check: 'IB business count', value: `${ibBiz.length} (own only)` },
    { check: 'IB product count', value: `${ibProd.length} (own only)` })

  expect(isoBiz.onlyOwnTag, 'businesses screen shows only [IB]').toBe(true)
  expect(isoProd.onlyOwnTag, 'products screen shows only [IB]').toBe(true)
  void bizNames
})

// ──────────────────────────────────────────────────────────────────────
test('write report/', async () => {
  report.issues = [
    {
      area: 'product category dropped',
      finding: 'The Add/Edit product form has a Category selector, but src/api.js createProduct/'
        + 'updateProduct never forwarded it — every product created through the UI landed as '
        + '"Other" (confirmed: first run stored 35/35 products as Other).',
      fix: 'src/api.js now sends category (and barcode / abv / imageUrl / perishable / age-restricted, '
        + 'which were also dropped). Backend PATCH now also accepts abv.',
    },
    {
      area: 'tier options mismatch',
      finding: 'The Add business form offers Silver / Gold / Platinum, but the DB (and the old demo '
        + 'seed) also used a "Bronze" tier — not selectable in the UI.',
      fix: 'Dataset avoids Bronze. Flagged for the team to either add Bronze to the form or drop it '
        + 'from the allowed set.',
    },
    {
      area: 'client provisioning',
      finding: 'The owner UI has no screen to create a client-portal login for a business — '
        + 'businesses could be added but their contacts could never sign in.',
      fix: 'Added POST /businesses/:id/contacts (+ GET) to the API. Used here to create the client '
        + 'logins listed under each magazine. A UI screen for it is still open work.',
    },
    {
      area: 'team invite password',
      finding: 'POST /team always generated a random temp password, so an automated/admin flow '
        + 'could not set known credentials.',
      fix: 'POST /team and POST /businesses/:id/contacts now accept an optional "password".',
    },
    {
      area: 'demo/mock data',
      finding: 'The backend shipped a hard-coded "Leon Distribució SL" workspace from npm run seed.',
      fix: 'Removed. npm run seed / seed --reset now only manage the schema; the DB starts empty. '
        + 'The old demo lives on only as src/test-fixture.js for the automated API test suites.',
    },
  ]

  const totals = report.magazines.reduce((t, m) => ({
    employees: t.employees + m.employees.length,
    businesses: t.businesses + m.businesses.length,
    products: t.products + m.products.length,
    orders: t.orders + m.orders.length,
    clientLogins: t.clientLogins + m.clientLogins.length,
  }), { employees: 0, businesses: 0, products: 0, orders: 0, clientLogins: 0 })
  report.totals = { magazines: report.magazines.length, ...totals }

  writeFileSync(resolve(REPORT, 'magazines.json'), JSON.stringify(report, null, 2))
  writeFileSync(resolve(REPORT, 'SUMMARY.md'), renderSummary(report))
  // console overview
  console.log('\n' + renderSummary(report))
})

function renderSummary(r) {
  const L = []
  L.push('# Magazin — end-to-end data build (Playwright)')
  L.push('')
  L.push(`Built ${r.totals.magazines} magazines · ${r.totals.employees} employees · `
    + `${r.totals.businesses} client companies · ${r.totals.products} products · `
    + `${r.totals.clientLogins} client logins · ${r.totals.orders} orders — all created through the live UI/stack.`)
  L.push('')
  L.push('Every account password: `<TAG>-pass-2026` for owners, `<tag>client-2026` for client logins, '
    + 'and the app-generated temp password shown below for staff.')
  L.push('')
  for (const m of r.magazines) {
    L.push(`## ${m.tag} — ${m.name}  (${m.city})`)
    L.push(`- **Owner:** ${m.owner.name} — \`${m.owner.email}\` / \`${m.owner.password}\`  ·  workspace \`${m.workspaceId}\``)
    L.push('')
    L.push('### Employees')
    L.push('| Name | Email | Role | Temp password |')
    L.push('| --- | --- | --- | --- |')
    for (const e of m.employees) L.push(`| ${e.name} | ${e.email} | ${e.role} | \`${e.tempPassword || '—'}\` |`)
    L.push('')
    L.push('### Client companies')
    L.push('| Code | Name | City | Tier | Credit | Terms |')
    L.push('| --- | --- | --- | --- | --- | --- |')
    for (const b of m.businesses) L.push(`| ${b.code} | ${b.name} | ${b.city} | ${b.tier} | €${b.credit_limit} | NET ${b.terms} |`)
    L.push('')
    L.push('### Products')
    L.push('| SKU | Name | Category | Price | VAT | On hand |')
    L.push('| --- | --- | --- | --- | --- | --- |')
    for (const p of m.products) L.push(`| ${p.sku} | ${p.name} | ${p.category} | €${p.price} | ${p.vat}% | ${p.on_hand} |`)
    L.push('')
    if (m.clientLogins.length) {
      L.push('### Client-portal logins')
      L.push('| Business | Email | Password |')
      L.push('| --- | --- | --- |')
      for (const c of m.clientLogins) L.push(`| ${c.business} | ${c.email} | \`${c.password}\` |`)
      L.push('')
    }
    if (m.orders.length) {
      L.push('### Orders (client-placed, staff-advanced)')
      L.push('| Code | Business | Items | Total | Stage |')
      L.push('| --- | --- | --- | --- | --- |')
      for (const o of m.orders) L.push(`| ${o.code} | ${o.business} | ${o.items} | €${o.total} | ${o.stage} |`)
      L.push('')
    }
  }
  L.push('## Tenant isolation checks (signed in as IB)')
  L.push('| Check | Result |')
  L.push('| --- | --- |')
  for (const i of r.isolation) {
    const v = 'blocked' in i ? (i.blocked ? `${i.status} blocked ✓` : `${i.status} LEAK ✗`)
      : 'onlyOwnTag' in i ? (i.onlyOwnTag ? 'only [IB] rows ✓' : 'OTHER TAGS VISIBLE ✗')
        : i.value
    L.push(`| ${i.check || i.label} | ${v} |`)
  }
  L.push('')
  L.push('## Issues found & fixed during this build')
  for (const is of r.issues) {
    L.push(`- **${is.area}** — ${is.finding}`)
    L.push(`  - _Fix:_ ${is.fix}`)
  }
  L.push('')
  L.push('_Screenshots in `report/screenshots/`; full HTML report via `npm run report`._')
  return L.join('\n')
}
