// test-api.js — full black-box integration test of the running API.
//
//   1. start the server:  npm run dev
//   2. in another shell:   npm test
//
// Reseeds the demo workspace before and after so it is repeatable and leaves
// the database clean.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
const BASE = process.env.BASE || 'http://localhost:3001'

let pass = 0
let fail = 0
const fails = []

function ok(cond, label) {
  if (cond) { pass++; process.stdout.write('.') }
  else { fail++; fails.push(label); process.stdout.write('X') }
}
function eq(a, b, label) { ok(JSON.stringify(a) === JSON.stringify(b), `${label} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`) }

async function api(method, path, { tok, body, headers } = {}) {
  const h = { ...(headers || {}) }
  if (body !== undefined) h['content-type'] = 'application/json'
  if (tok) h.authorization = `Bearer ${tok}`
  const res = await fetch(BASE + path, {
    method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  return { status: res.status, body: text ? JSON.parse(text) : {} }
}
const login = async (email, portal) =>
  (await api('POST', '/auth/login', { body: { email, password: 'demo1234', portal } })).body.token

function reseed() {
  execFileSync('node', [resolve(HERE, 'test-fixture.js')], { stdio: 'ignore' })
}

async function main() {
  // reachable?
  try { await fetch(BASE + '/health') } catch {
    console.error(`\nAPI not reachable at ${BASE} — start it with:  npm run dev\n`)
    process.exit(2)
  }
  reseed()

  // ── infra ────────────────────────────────────────────────────────────
  ok((await api('GET', '/health')).body.ok === true, 'GET /health')
  eq((await api('GET', '/nope')).status, 404, 'unknown route -> 404')
  eq((await api('GET', '/products')).status, 401, 'no token -> 401')

  // ── auth ─────────────────────────────────────────────────────────────
  const owner = await login('owner@leon.es', 'owner')
  const manager = await login('marta@leon.es', 'staff')
  const finance = await login('nuria@leon.es', 'staff')
  const wh = await login('sergi@leon.es', 'staff')
  const driver = await login('andreu@leon.es', 'staff')
  const client = await login('orders@barcremat.com', 'client')
  ok(owner && manager && finance && wh && driver && client, 'login all 6 personas')
  eq((await api('POST', '/auth/login', { body: { email: 'owner@leon.es', password: 'wrong' } })).status, 401, 'bad password -> 401')

  const me = await api('GET', '/me', { tok: owner })
  eq(me.body.workspace.name, 'Leon Distribució SL', '/me workspace')
  eq(me.body.role, 'owner', '/me role owner')
  ok(me.body.permissions.length === 24, '/me owner has 24 perms')
  const cme = await api('GET', '/me', { tok: client })
  eq(cme.body.memberType, 'client_user', '/me client memberType')
  eq(cme.body.business.name, 'Bar Cremat', '/me client business')

  // signup -> fresh empty workspace
  const su = await api('POST', '/auth/signup', { body: { email: 'founder@newco.test', password: 'secret1', name: 'Sam', company: 'NewCo SL' } })
  eq(su.status, 200, 'signup -> 200')
  eq(su.body.workspace.name, 'NewCo SL', 'signup workspace name')
  eq((await api('GET', '/products', { tok: su.body.token })).body.products.length, 0, 'signup workspace has no products')
  eq((await api('GET', '/orders', { tok: su.body.token })).body.orders.length, 0, 'signup workspace has no orders')
  eq((await api('POST', '/auth/signup', { body: { email: 'founder@newco.test', password: 'secret1' } })).status, 400, 'duplicate signup -> 400')
  eq((await api('POST', '/auth/signup', { body: { email: 'x@y.test', password: '123' } })).status, 400, 'short password -> 400')

  // ── catalog ──────────────────────────────────────────────────────────
  const prods = await api('GET', '/products', { tok: owner })
  eq(prods.body.products.length, 22, 'owner sees 22 products')
  const p0 = prods.body.products[0]
  ok(typeof p0.active === 'boolean' && typeof p0.featured === 'boolean', 'product bool flags are real booleans')
  ok(p0.available === p0.on_hand - p0.reserved, 'product.available = on_hand - reserved')
  eq((await api('GET', `/products/${p0.id}`, { tok: owner })).body.product.sku, p0.sku, 'GET /products/:id')

  eq((await api('POST', '/products', { tok: driver, body: { name: 'x', salePrice: 1 } })).status, 403, 'driver cannot create product -> 403')
  eq((await api('POST', '/products', { tok: owner, body: { name: '', salePrice: 5 } })).status, 400, 'product needs name -> 400')
  eq((await api('POST', '/products', { tok: owner, body: { name: 'Zero', salePrice: 0 } })).status, 400, 'product needs price>0 -> 400')

  const cre = await api('POST', '/products', { tok: owner, body: { name: 'Test Lager 33cl', sku: 'TST-9001', salePrice: 19.99, vatRate: 21, parLevel: 10, openingStock: 40, brand: 'Testov' } })
  eq(cre.status, 200, 'create product -> 200')
  eq(cre.body.product.on_hand, 40, 'opening stock recorded')
  const tstId = cre.body.product.id
  eq((await api('POST', '/products', { tok: owner, body: { name: 'dup', sku: 'TST-9001', salePrice: 5 } })).status, 400, 'duplicate SKU -> 400')

  const pat = await api('PATCH', `/products/${tstId}`, { tok: owner, body: { salePrice: 21.5, featured: true, active: false } })
  eq(pat.body.product.sale_price, 21.5, 'patch price')
  eq(pat.body.product.featured, true, 'patch featured')
  eq(pat.body.product.active, false, 'patch active=false')

  const rec = await api('POST', `/products/${tstId}/receive`, { tok: wh, body: { qty: 25, note: 'restock' } })
  eq(rec.body.product.on_hand, 65, 'receive stock 40+25')
  eq((await api('POST', `/products/${tstId}/receive`, { tok: owner, body: { qty: -5 } })).status, 400, 'receive negative -> 400')
  eq((await api('DELETE', `/products/${tstId}`, { tok: owner })).status, 200, 'delete product -> 200')
  eq((await api('GET', '/products', { tok: owner })).body.products.length, 22, 'deleted product hidden from list')

  // client sees only active products
  const cprods = await api('GET', '/products', { tok: client })
  ok(cprods.body.products.every((p) => p.active), 'client only sees active products')

  // ── businesses ───────────────────────────────────────────────────────
  eq((await api('GET', '/businesses', { tok: owner })).body.businesses.length, 12, 'owner sees 12 businesses')
  eq((await api('GET', '/businesses', { tok: client })).body.businesses.length, 1, 'client sees only its own business')
  const bcre = await api('POST', '/businesses', { tok: owner, body: { name: 'Cafè Prova', city: 'Girona', tier: 'Gold', creditLimit: 9000, contactName: 'Ona', email: 'ona@prova.cat', paymentTermsDays: 14 } })
  eq(bcre.status, 200, 'create business -> 200')
  eq(bcre.body.business.code, 'C-013', 'business code sequence continues')
  ok(bcre.body.business.color, 'business gets a colour')
  const bId = bcre.body.business.id
  eq((await api('PATCH', `/businesses/${bId}`, { tok: owner, body: { tier: 'Platinum', creditLimit: 20000 } })).body.business.tier, 'Platinum', 'patch business tier')
  eq((await api('DELETE', `/businesses/${bId}`, { tok: owner })).status, 200, 'delete business -> 200')
  eq((await api('POST', '/businesses', { tok: driver, body: { name: 'no' } })).status, 403, 'driver cannot create business -> 403')

  // ── order pipeline ───────────────────────────────────────────────────
  const seedOrders = await api('GET', '/orders', { tok: owner })
  eq(seedOrders.body.orders.length, 18, 'owner sees 18 seed orders')
  const o0 = seedOrders.body.orders[0]
  ok(o0.code && o0.business_name && o0.lines.length > 0, 'order row has code, business_name, lines')
  ok(o0.lines[0].sku && o0.lines[0].name && o0.lines[0].price != null, 'order line shape { sku, name, qty, price }')
  ok((await api('GET', `/orders/${o0.id}`, { tok: owner })).body.events.length > 0, 'GET /orders/:id has events')

  const cat = await api('GET', '/products', { tok: client })
  const [a, b] = cat.body.products.filter((p) => p.available > 20).slice(0, 2)
  const lines = [{ productId: a.id, qty: 3 }, { productId: b.id, qty: 2 }]
  const aResBefore = a.reserved

  const place = await api('POST', '/orders', { tok: client, body: { businessId: 'ignored-forced-to-own', lines }, headers: { 'idempotency-key': 'itest-1' } })
  eq(place.status, 200, 'place order -> 200')
  eq(place.body.order.stage, 'pending', 'new order stage pending')
  eq(place.body.order.business_name, 'Bar Cremat', 'client order forced to own business')
  const expTotal = Math.round((a.sale_price * 3 + b.sale_price * 2) * 100) / 100
  eq(place.body.order.total, expTotal, 'order total = sum(line price*qty)')
  const oid = place.body.order.id

  const replay = await api('POST', '/orders', { tok: client, body: { lines }, headers: { 'idempotency-key': 'itest-1' } })
  eq(replay.body.order.code, place.body.order.code, 'idempotency-key replays same order')
  eq((await api('GET', '/orders', { tok: owner })).body.orders.length, 19, 'exactly one new order created')

  const aAfter = (await api('GET', '/products', { tok: owner })).body.products.find((p) => p.id === a.id)
  eq(aAfter.reserved, aResBefore + 3, 'placing reserves stock')

  eq((await api('POST', '/orders', { tok: client, body: { lines: [] } })).status, 400, 'empty order -> 400')
  const short = await api('POST', '/orders', { tok: client, body: { lines: [{ productId: a.id, qty: 999999 }] } })
  eq(short.status, 409, 'stock shortage -> 409')
  eq(short.body.error.code, 'STOCK_SHORTAGE', 'shortage error code')
  ok(Array.isArray(short.body.error.details.shortages), 'shortage details.shortages array')

  eq((await api('POST', `/orders/${oid}/approve`, { tok: client })).status, 403, 'client cannot approve -> 403')
  eq((await api('POST', `/orders/${oid}/pick`, { tok: wh })).status, 422, 'pick before invoice -> 422')
  eq((await api('POST', `/orders/${oid}/approve`, { tok: manager })).body.order.stage, 'approved', 'manager approves')
  eq((await api('POST', `/orders/${oid}/approve`, { tok: manager })).status, 422, 're-approve -> 422 wrong stage')

  const inv = await api('POST', `/orders/${oid}/invoice`, { tok: finance })
  eq(inv.body.order.stage, 'picking', 'finance invoices -> picking')
  ok(inv.body.invoice.code.startsWith('INV-'), 'invoice code INV-*')
  const invCode = inv.body.invoice.code

  const onHandBefore = (await api('GET', '/products', { tok: owner })).body.products.find((p) => p.id === a.id).on_hand
  eq((await api('POST', `/orders/${oid}/pick`, { tok: wh })).body.order.stage, 'delivery', 'warehouse picks -> delivery')
  const onHandAfter = (await api('GET', '/products', { tok: owner })).body.products.find((p) => p.id === a.id).on_hand
  eq(onHandAfter, onHandBefore - 3, 'picking decrements physical stock')

  const drv = (await api('GET', '/team', { tok: manager })).body.members.find((m) => m.role_key === 'driver')
  eq((await api('POST', `/orders/${oid}/assign-driver`, { tok: manager, body: { driverUserId: 'nope' } })).status, 400, 'bad driver -> 400')
  eq((await api('POST', `/orders/${oid}/assign-driver`, { tok: manager, body: { driverUserId: drv.user_id } })).body.order.driver_name, drv.name, 'assign driver')

  eq((await api('POST', `/orders/${oid}/deliver`, { tok: driver, body: { signedByName: 'Aleix' } })).body.order.stage, 'delivered', 'driver delivers -> delivered')

  // cancel releases the reservation
  const place2 = await api('POST', '/orders', { tok: client, body: { lines: [{ productId: a.id, qty: 4 }] } })
  const resWithHold = (await api('GET', '/products', { tok: owner })).body.products.find((p) => p.id === a.id).reserved
  await api('POST', `/orders/${place2.body.order.id}/cancel`, { tok: manager, body: { reason: 'test' } })
  const resReleased = (await api('GET', '/products', { tok: owner })).body.products.find((p) => p.id === a.id).reserved
  eq(resReleased, resWithHold - 4, 'cancel releases the reservation')

  // ── team ─────────────────────────────────────────────────────────────
  const team = await api('GET', '/team', { tok: owner })
  ok(team.body.members.some((m) => m.member_type === 'owner') && team.body.members.some((m) => m.role_key === 'manager'), 'team includes owner + employees')
  eq((await api('POST', '/team', { tok: owner, body: { name: 'Nil Roca', email: 'nil@leon.es', roleKey: 'warehouse' } })).body.member.role_key, 'warehouse', 'invite employee')
  const invited = (await api('GET', '/team', { tok: owner })).body.members.find((m) => m.email === 'nil@leon.es')
  eq((await api('POST', '/team', { tok: owner, body: { name: 'Nil', email: 'nil@leon.es', roleKey: 'driver' } })).status, 400, 'duplicate invite -> 400')
  eq((await api('POST', '/team', { tok: owner, body: { name: 'Bad', email: 'bad@leon.es', roleKey: 'wizard' } })).status, 400, 'bad role -> 400')
  eq((await api('PATCH', `/team/${invited.id}`, { tok: owner, body: { roleKey: 'driver' } })).body.member.role_key, 'driver', 'patch member role')
  eq((await api('DELETE', `/team/${invited.id}`, { tok: owner })).status, 200, 'remove member -> 200')
  eq((await api('GET', '/team', { tok: driver })).status, 200, 'staff (driver) can list team')
  eq((await api('GET', '/team', { tok: client })).status, 403, 'client cannot list team -> 403')
  eq((await api('POST', '/team', { tok: manager, body: { name: 'x', email: 'x@leon.es', roleKey: 'driver' } })).status, 200, 'manager can invite (adm.users)')
  eq((await api('POST', '/team', { tok: driver, body: { name: 'y', email: 'y@leon.es', roleKey: 'driver' } })).status, 403, 'driver cannot invite -> 403')

  // ── finance ──────────────────────────────────────────────────────────
  eq((await api('GET', '/invoices', { tok: driver })).status, 403, 'driver cannot see invoices -> 403')
  const invoices = await api('GET', '/invoices', { tok: finance })
  const target = invoices.body.invoices.find((i) => i.code === invCode)
  ok(target && target.status === 'open' && target.balance === target.total, 'new invoice is open, unpaid')
  ok(typeof target.overdue === 'boolean', 'invoice has overdue flag')

  const detail = await api('GET', `/invoices/${target.id}`, { tok: finance })
  ok(detail.body.lines.length > 0, 'invoice detail has lines')

  eq((await api('POST', `/invoices/${target.id}/payments`, { tok: finance, body: { amount: target.total + 100, method: 'transfer' } })).status, 400, 'overpayment -> 400')
  const partial = await api('POST', `/invoices/${target.id}/payments`, { tok: finance, body: { amount: 10, method: 'cash', reference: 'R1' } })
  eq(partial.body.invoice.status, 'open', 'partial payment keeps invoice open')
  const rest = await api('POST', `/invoices/${target.id}/payments`, { tok: finance, body: { amount: target.total - 10, method: 'transfer' } })
  eq(rest.body.invoice.status, 'paid', 'full payment marks invoice paid')

  const anyOpen = (await api('GET', '/invoices', { tok: finance })).body.invoices.find((i) => i.status === 'open' && i.amount_paid === 0)
  if (anyOpen) eq((await api('POST', `/invoices/${anyOpen.id}/void`, { tok: finance })).status, 200, 'void unpaid invoice -> 200')

  const aging = await api('GET', '/receivables/aging', { tok: finance })
  ok(aging.body.buckets && 'outstanding' in aging.body, 'aging report shape')

  // ── cross-cutting ────────────────────────────────────────────────────
  const act = await api('GET', '/activity?limit=10', { tok: owner })
  ok(act.body.activity.length > 0 && act.body.activity[0].message && act.body.activity[0].at, 'activity feed populated')
  ok(act.body.activity.some((e) => e.message.includes('delivered')), 'activity reflects the delivery we just did')

  ok((await api('GET', '/deliveries', { tok: manager })).body.deliveries.length > 0, 'deliveries board')
  const roles = await api('GET', '/roles', { tok: manager })
  eq(roles.body.roles.length, 6, 'roles catalog has 6 roles')
  eq(roles.body.permissions.length, 24, 'permission catalog has 24 entries')

  const dash = await api('GET', '/analytics/dashboard', { tok: owner })
  ok('revenue' in dash.body && 'gross_margin' in dash.body && 'ar_outstanding' in dash.body, 'analytics dashboard shape')

  // ── done ─────────────────────────────────────────────────────────────
  reseed()
  console.log(`\n\n${pass} passed, ${fail} failed`)
  if (fail) { console.log('\nFAILURES:'); fails.forEach((f) => console.log('  - ' + f)); process.exit(1) }
  console.log('database reseeded to a clean demo state.')
}

main().catch((e) => { console.error(e); process.exit(1) })
