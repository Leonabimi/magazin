// api.test.ts — drives the real app
// in-process (buildApp + inject) against the throwaway test database.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { db } from '../src/db.ts'
import { money } from '../src/util.ts'

const FIXTURE = fileURLToPath(new URL('./fixture.ts', import.meta.url))
const reseed = () => execFileSync('node', [FIXTURE], { stdio: 'ignore' })

// API responses are inspected dynamically, the way a client would read them.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any

let app: FastifyInstance
const ok = (cond: unknown, label: string) => expect(Boolean(cond), label).toBe(true) // truthy, like the old harness
const eq = (a: unknown, b: unknown, label: string) => expect(JSON.stringify(a), label).toBe(JSON.stringify(b))

interface ApiOpts { tok?: string; body?: unknown; headers?: Record<string, string> }
async function api(method: NonNullable<InjectOptions['method']>, url: string, { tok, body, headers }: ApiOpts = {}): Promise<{ status: number; body: Json }> {
  const h: Record<string, string> = { ...(headers || {}) }
  if (body !== undefined) h['content-type'] = 'application/json'
  if (tok) h.authorization = `Bearer ${tok}`
  const res = await app.inject({ method, url, headers: h, payload: body !== undefined ? JSON.stringify(body) : undefined })
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : {} }
}
const login = async (email: string, portal: string): Promise<string> =>
  (await api('POST', '/auth/login', { body: { email, password: 'demo1234', portal } })).body.token

describe("API integration", () => {
  let owner: Json, manager: Json, finance: Json, wh: Json, driver: Json, client: Json, me: Json, cme: Json, su: Json, prods: Json, p0: Json, cre: Json, tstId: Json, pat: Json, rec: Json, cprods: Json, bcre: Json, bId: Json, seedOrders: Json, o0: Json, cat: Json, a: Json, b: Json, lines: Json, aResBefore: Json, place: Json, expTotal: Json, oid: Json, replay: Json, aAfter: Json, short: Json, inv: Json, invCode: Json, onHandBefore: Json, onHandAfter: Json, drv: Json, place2: Json, resWithHold: Json, resReleased: Json, team: Json, invited: Json, invoices: Json, target: Json, detail: Json, partial: Json, rest: Json, anyOpen: Json, aging: Json, act: Json, roles: Json, dash: Json


  beforeAll(async () => {
    reseed()
    app = await buildApp({ logger: false })
  })
  afterAll(async () => {
    await app?.close()
    reseed()
  })

  test("infra", async () => {
    ok((await api('GET', '/health')).body.ok === true, 'GET /health')
    eq((await api('GET', '/nope')).status, 404, 'unknown route -> 404')
    eq((await api('GET', '/products')).status, 401, 'no token -> 401')
    eq((await api('GET', '/api/health')).body.name, 'magazin-api', 'GET /api/health (same-origin prefix)')
    eq((await api('GET', '/api/products')).status, 401, '/api prefix reaches the same routes')
    const h = (await app.inject({ method: 'GET', url: '/health' })).headers
    eq(h['x-frame-options'], 'DENY', 'responses forbid framing')
    eq(h['x-content-type-options'], 'nosniff', 'responses forbid MIME sniffing')
    eq(h['strict-transport-security'], undefined, 'no HSTS over plain http')
  })

  test("auth", async () => {
    owner = await login('owner@leon.es', 'owner')
    manager = await login('marta@leon.es', 'staff')
    finance = await login('nuria@leon.es', 'staff')
    wh = await login('sergi@leon.es', 'staff')
    driver = await login('andreu@leon.es', 'staff')
    client = await login('orders@barcremat.com', 'client')
    ok(owner && manager && finance && wh && driver && client, 'login all 6 personas')
    eq((await api('POST', '/auth/login', { body: { email: 'owner@leon.es', password: 'wrong' } })).status, 401, 'bad password -> 401')

    me = await api('GET', '/me', { tok: owner })
    eq(me.body.workspace.name, 'Leon Distribució SL', '/me workspace')
    eq(me.body.workspace.timeZone, 'Europe/Madrid', "/me names the workspace's time zone (the app's 'today')")
    eq(me.body.role, 'owner', '/me role owner')
    ok(me.body.permissions.length === 25, '/me owner has 25 perms')
    cme = await api('GET', '/me', { tok: client })
    eq(cme.body.memberType, 'client_user', '/me client memberType')
    eq(cme.body.business.name, 'Bar Cremat', '/me client business')

    // signup -> fresh empty workspace
    su = await api('POST', '/auth/signup', { body: { email: 'founder@newco.test', password: 'secret-12', name: 'Sam', company: 'NewCo SL' } })
    eq(su.status, 200, 'signup -> 200')
    eq(su.body.workspace.name, 'NewCo SL', 'signup workspace name')
    eq((await api('GET', '/products', { tok: su.body.token })).body.products.length, 0, 'signup workspace has no products')
    eq((await api('GET', '/orders', { tok: su.body.token })).body.orders.length, 0, 'signup workspace has no orders')
    eq((await api('POST', '/auth/signup', { body: { email: 'founder@newco.test', password: 'secret-12' } })).status, 400, 'duplicate signup -> 400')
    eq((await api('POST', '/auth/signup', { body: { email: 'x@y.test', password: '123' } })).status, 400, 'short password -> 400')
  })

  test("catalog", async () => {
    prods = await api('GET', '/products', { tok: owner })
    eq(prods.body.products.length, 22, 'owner sees 22 products')
    p0 = prods.body.products[0]
    ok(typeof p0.active === 'boolean' && typeof p0.featured === 'boolean', 'product bool flags are real booleans')
    ok(p0.available === p0.on_hand - p0.reserved, 'product.available = on_hand - reserved')
    eq((await api('GET', `/products/${p0.id}`, { tok: owner })).body.product.sku, p0.sku, 'GET /products/:id')

    eq((await api('POST', '/products', { tok: driver, body: { name: 'x', salePrice: 1 } })).status, 403, 'driver cannot create product -> 403')
    eq((await api('POST', '/products', { tok: owner, body: { name: '', salePrice: 5 } })).status, 400, 'product needs name -> 400')
    eq((await api('POST', '/products', { tok: owner, body: { name: 'Zero', salePrice: 0 } })).status, 400, 'product needs price>0 -> 400')

    cre = await api('POST', '/products', { tok: owner, body: { name: 'Test Lager 33cl', sku: 'TST-9001', salePrice: 19.99, vatRate: 21, parLevel: 10, openingStock: 40, brand: 'Testov' } })
    eq(cre.status, 200, 'create product -> 200')
    eq(cre.body.product.on_hand, 40, 'opening stock recorded')
    tstId = cre.body.product.id
    eq((await api('POST', '/products', { tok: owner, body: { name: 'dup', sku: 'TST-9001', salePrice: 5 } })).status, 400, 'duplicate SKU -> 400')

    pat = await api('PATCH', `/products/${tstId}`, { tok: owner, body: { salePrice: 21.5, featured: true, active: false } })
    eq(pat.body.product.sale_price, 21.5, 'patch price')
    eq(pat.body.product.featured, true, 'patch featured')
    eq(pat.body.product.active, false, 'patch active=false')

    rec = await api('POST', `/products/${tstId}/receive`, { tok: wh, body: { qty: 25, note: 'restock' } })
    eq(rec.body.product.on_hand, 65, 'receive stock 40+25')
    eq((await api('POST', `/products/${tstId}/receive`, { tok: owner, body: { qty: -5 } })).status, 400, 'receive negative -> 400')
    eq((await api('DELETE', `/products/${tstId}`, { tok: owner })).status, 200, 'delete product -> 200')
    eq((await api('GET', '/products', { tok: owner })).body.products.length, 22, 'deleted product hidden from list')

    // client sees only active products
    cprods = await api('GET', '/products', { tok: client })
    ok(cprods.body.products.every((p: Json) => p.active), 'client only sees active products')
  })

  test("businesses", async () => {
    eq((await api('GET', '/businesses', { tok: owner })).body.businesses.length, 12, 'owner sees 12 businesses')
    eq((await api('GET', '/businesses', { tok: client })).body.businesses.length, 1, 'client sees only its own business')
    bcre = await api('POST', '/businesses', { tok: owner, body: { name: 'Cafè Prova', city: 'Girona', tier: 'Gold', creditLimit: 9000, contactName: 'Ona', email: 'ona@prova.cat', paymentTermsDays: 14 } })
    eq(bcre.status, 200, 'create business -> 200')
    eq(bcre.body.business.code, 'C-013', 'business code sequence continues')
    ok(bcre.body.business.color, 'business gets a colour')
    bId = bcre.body.business.id
    eq((await api('PATCH', `/businesses/${bId}`, { tok: owner, body: { tier: 'Platinum', creditLimit: 20000 } })).body.business.tier, 'Platinum', 'patch business tier')
    eq((await api('DELETE', `/businesses/${bId}`, { tok: owner })).status, 200, 'delete business -> 200')
    eq((await api('POST', '/businesses', { tok: driver, body: { name: 'no' } })).status, 403, 'driver cannot create business -> 403')
  })

  test("order pipeline", async () => {
    seedOrders = await api('GET', '/orders', { tok: owner })
    eq(seedOrders.body.orders.length, 18, 'owner sees 18 seed orders')
    o0 = seedOrders.body.orders[0]
    ok(o0.code && o0.business_name && o0.lines.length > 0, 'order row has code, business_name, lines')
    ok(o0.lines[0].sku && o0.lines[0].name && o0.lines[0].price != null, 'order line shape { sku, name, qty, price }')
    ok((await api('GET', `/orders/${o0.id}`, { tok: owner })).body.events.length > 0, 'GET /orders/:id has events')

    cat = await api('GET', '/products', { tok: client })
    ;([a, b] = cat.body.products.filter((p: Json) => p.available > 20).slice(0, 2))
    lines = [{ productId: a.id, qty: 3 }, { productId: b.id, qty: 2 }]
    aResBefore = a.reserved

    place = await api('POST', '/orders', { tok: client, body: { businessId: 'ignored-forced-to-own', lines, notes: '  Deliver before 10:00 ' + 'x'.repeat(600) }, headers: { 'idempotency-key': 'itest-1' } })
    eq(place.status, 200, 'place order -> 200')
    eq(place.body.order.stage, 'pending', 'new order stage pending')
    eq(place.body.order.business_name, 'Bar Cremat', 'client order forced to own business')
    expTotal = Math.round((a.sale_price * 3 + b.sale_price * 2) * 100) / 100
    eq(place.body.order.total, expTotal, 'order total = sum(line price*qty)')
    oid = place.body.order.id
    ok(place.body.order.notes.startsWith('Deliver before 10:00 x') && place.body.order.notes.length === 500, 'order note trimmed and capped at 500')

    replay = await api('POST', '/orders', { tok: client, body: { lines }, headers: { 'idempotency-key': 'itest-1' } })
    eq(replay.body.order.code, place.body.order.code, 'idempotency-key replays same order')
    eq((await api('GET', '/orders', { tok: owner })).body.orders.length, 19, 'exactly one new order created')

    aAfter = (await api('GET', '/products', { tok: owner })).body.products.find((p: Json) => p.id === a.id)
    eq(aAfter.reserved, aResBefore + 3, 'placing reserves stock')

    eq((await api('POST', '/orders', { tok: client, body: { lines: [] } })).status, 400, 'empty order -> 400')
    short = await api('POST', '/orders', { tok: client, body: { lines: [{ productId: a.id, qty: 999999 }] } })
    eq(short.status, 409, 'stock shortage -> 409')
    eq(short.body.error.code, 'STOCK_SHORTAGE', 'shortage error code')
    ok(Array.isArray(short.body.error.details.shortages), 'shortage details.shortages array')

    eq((await api('POST', `/orders/${oid}/approve`, { tok: client })).status, 403, 'client cannot approve -> 403')
    eq((await api('POST', `/orders/${oid}/pick`, { tok: wh })).status, 422, 'pick before invoice -> 422')
    eq((await api('POST', `/orders/${oid}/approve`, { tok: manager })).body.order.stage, 'approved', 'manager approves')
    eq((await api('POST', `/orders/${oid}/approve`, { tok: manager })).status, 422, 're-approve -> 422 wrong stage')

    inv = await api('POST', `/orders/${oid}/invoice`, { tok: finance })
    eq(inv.body.order.stage, 'picking', 'finance invoices -> picking')
    ok(inv.body.invoice.code.startsWith('INV-'), 'invoice code INV-*')
    invCode = inv.body.invoice.code

    onHandBefore = (await api('GET', '/products', { tok: owner })).body.products.find((p: Json) => p.id === a.id).on_hand
    eq((await api('POST', `/orders/${oid}/pick`, { tok: wh })).body.order.stage, 'delivery', 'warehouse picks -> delivery')
    onHandAfter = (await api('GET', '/products', { tok: owner })).body.products.find((p: Json) => p.id === a.id).on_hand
    eq(onHandAfter, onHandBefore - 3, 'picking decrements physical stock')

    drv = (await api('GET', '/team', { tok: manager })).body.members.find((m: Json) => m.role_key === 'driver')
    eq((await api('POST', `/orders/${oid}/assign-driver`, { tok: manager, body: { driverUserId: drv.user_id } })).status, 403, 'only the owner changes the driver')
    eq((await api('POST', `/orders/${oid}/assign-driver`, { tok: owner, body: { driverUserId: 'nope' } })).status, 400, 'bad driver -> 400')
    eq((await api('POST', `/orders/${oid}/assign-driver`, { tok: owner, body: { driverUserId: drv.user_id } })).body.order.driver_name, drv.name, 'assign driver')

    eq((await api('POST', `/orders/${oid}/deliver`, { tok: driver, body: { signedByName: 'Aleix' } })).body.order.stage, 'delivered', 'driver delivers -> delivered')

    // cancel releases the reservation
    place2 = await api('POST', '/orders', { tok: client, body: { lines: [{ productId: a.id, qty: 4 }] } })
    resWithHold = (await api('GET', '/products', { tok: owner })).body.products.find((p: Json) => p.id === a.id).reserved
    await api('POST', `/orders/${place2.body.order.id}/cancel`, { tok: manager, body: { reason: 'test' } })
    resReleased = (await api('GET', '/products', { tok: owner })).body.products.find((p: Json) => p.id === a.id).reserved
    eq(resReleased, resWithHold - 4, 'cancel releases the reservation')
  })

  test("team", async () => {
    team = await api('GET', '/team', { tok: owner })
    ok(team.body.members.some((m: Json) => m.member_type === 'owner') && team.body.members.some((m: Json) => m.role_key === 'manager'), 'team includes owner + employees')
    eq((await api('POST', '/team', { tok: owner, body: { name: 'Nil Roca', email: 'nil@leon.es', roleKey: 'warehouse' } })).body.member.role_key, 'warehouse', 'invite employee')
    invited = (await api('GET', '/team', { tok: owner })).body.members.find((m: Json) => m.email === 'nil@leon.es')
    eq((await api('POST', '/team', { tok: owner, body: { name: 'Nil', email: 'nil@leon.es', roleKey: 'driver' } })).status, 400, 'duplicate invite -> 400')
    eq((await api('POST', '/team', { tok: owner, body: { name: 'Bad', email: 'bad@leon.es', roleKey: 'wizard' } })).status, 400, 'bad role -> 400')
    eq((await api('PATCH', `/team/${invited.id}`, { tok: owner, body: { roleKey: 'driver' } })).body.member.role_key, 'driver', 'patch member role')
    eq((await api('DELETE', `/team/${invited.id}`, { tok: owner })).status, 200, 'remove member -> 200')
    eq((await api('GET', '/team', { tok: driver })).status, 200, 'staff (driver) can list team')
    eq((await api('GET', '/team', { tok: client })).status, 403, 'client cannot list team -> 403')
    eq((await api('POST', '/team', { tok: manager, body: { name: 'x', email: 'x@leon.es', roleKey: 'driver' } })).status, 200, 'manager can invite (adm.users)')
    eq((await api('POST', '/team', { tok: driver, body: { name: 'y', email: 'y@leon.es', roleKey: 'driver' } })).status, 403, 'driver cannot invite -> 403')
  })

  test("finance", async () => {
    eq((await api('GET', '/invoices', { tok: driver })).status, 403, 'driver cannot see invoices -> 403')
    {
      const cInv = await api('GET', '/invoices', { tok: client })
      eq(cInv.status, 200, 'client can list its invoices')
      ok(cInv.body.invoices.every((i: Json) => i.business_id === cme.body.business.id), 'client only sees its own business invoices')
    }
    invoices = await api('GET', '/invoices', { tok: finance })
    target = invoices.body.invoices.find((i: Json) => i.code === invCode)
    ok(target && target.status === 'open' && target.balance === target.total, 'new invoice is open, unpaid')
    ok(typeof target.overdue === 'boolean', 'invoice has overdue flag')

    detail = await api('GET', `/invoices/${target.id}`, { tok: finance })
    ok(detail.body.lines.length > 0, 'invoice detail has lines')

    eq((await api('POST', `/invoices/${target.id}/payments`, { tok: finance, body: { amount: target.total + 100, method: 'transfer' } })).status, 400, 'overpayment -> 400')
    partial = await api('POST', `/invoices/${target.id}/payments`, { tok: finance, body: { amount: 10, method: 'cash', reference: 'R1' } })
    eq(partial.body.invoice.status, 'open', 'partial payment keeps invoice open')
    rest = await api('POST', `/invoices/${target.id}/payments`, { tok: finance, body: { amount: target.total - 10, method: 'transfer' } })
    eq(rest.body.invoice.status, 'paid', 'full payment marks invoice paid')

    anyOpen = (await api('GET', '/invoices', { tok: finance })).body.invoices.find((i: Json) => i.status === 'open' && i.amount_paid === 0)
    if (anyOpen) eq((await api('POST', `/invoices/${anyOpen.id}/void`, { tok: finance })).status, 200, 'void unpaid invoice -> 200')

    aging = await api('GET', '/receivables/aging', { tok: finance })
    ok(aging.body.buckets && 'outstanding' in aging.body, 'aging report shape')
  })

  test("cross-cutting", async () => {
    act = await api('GET', '/activity?limit=10', { tok: owner })
    ok(act.body.activity.length > 0 && act.body.activity[0].message && act.body.activity[0].at, 'activity feed populated')
    ok(act.body.activity.some((e: Json) => e.message.includes('delivered')), 'activity reflects the delivery we just did')

    ok((await api('GET', '/deliveries', { tok: manager })).body.deliveries.length > 0, 'deliveries board')
    roles = await api('GET', '/roles', { tok: manager })
    eq(roles.body.roles.length, 6, 'roles catalog has 6 roles')
    eq(roles.body.permissions.length, 25, 'permission catalog has 25 entries')

    dash = await api('GET', '/analytics/dashboard', { tok: owner })
    ok('revenue' in dash.body && 'gross_margin' in dash.body && 'ar_outstanding' in dash.body, 'analytics dashboard shape')
  })

  test("pulse: open apps learn when to reload", async () => {
    const pulse = async (tok: string) => {
      const r = await api('GET', '/pulse', { tok })
      eq(r.status, 200, 'pulse answers')
      return r.body.v as string
    }
    eq((await api('GET', '/pulse')).status, 401, 'pulse needs a sign-in')
    const o1 = await pulse(owner), c1 = await pulse(client)
    eq(await pulse(owner), o1, 'stable while nothing changes')
    const pending = (await api('GET', '/orders', { tok: owner })).body.orders.find((x: Json) => x.stage === 'pending')
    ok(pending, 'fixture has a pending order')
    eq((await api('POST', `/orders/${pending.id}/approve`, { tok: manager })).status, 200, 'manager approves')
    ok(await pulse(owner) !== o1, "the owner's pulse moves after a workspace write")
    const theirs = pending.business_id === client.business?.id || (await api('GET', '/orders', { tok: client })).body.orders.some((x: Json) => x.id === pending.id)
    if (theirs) ok(await pulse(client) !== c1, "the client's pulse moves when their own order moves")
    else eq(await pulse(client), c1, "another shop's order does not move this client's pulse")
  })

  test("order list: delta sync and the closed-order window", async () => {
    const first = await api('GET', '/orders', { tok: owner })
    ok(first.body.cursor && first.body.delta === false, 'full list comes with a cursor')
    const pending = first.body.orders.find((x: Json) => x.stage === 'pending')
    const since = (cursor: string) => api('GET', `/orders?since=${encodeURIComponent(cursor)}`, { tok: owner })
    // Nothing changed yet (events written in the last second may repeat — merged by id).
    ok((await since(first.body.cursor)).body.orders.every((o: Json) => first.body.orders.some((f: Json) => f.id === o.id && f.stage === o.stage)), 'idle delta brings nothing new')
    eq((await api('POST', `/orders/${pending.id}/approve`, { tok: manager })).status, 200, 'approve one')
    const d = await since(first.body.cursor)
    ok(d.body.delta === true && d.body.orders.some((o: Json) => o.id === pending.id && o.stage === 'approved'), 'delta carries the changed order')
    ok(d.body.orders.length < first.body.orders.length, 'delta is not the whole list')
    ok(d.body.orders.every((o: Json) => o.lines), 'delta orders carry their lines')
    // A client's delta stays inside their own business.
    const mine = await api('GET', `/orders?since=${encodeURIComponent(first.body.cursor)}`, { tok: client })
    ok(mine.body.orders.every((o: Json) => o.business_id === mine.body.orders[0]?.business_id), "client delta is scoped to the client's business")
    // Delivered long ago → outside the default window, still there with ?all=1.
    const old = first.body.orders.find((x: Json) => x.stage === 'delivered')
    db.prepare("UPDATE orders SET placed_at = datetime('now', '-500 days') WHERE id = ?").run(old.id)
    ok(!(await api('GET', '/orders', { tok: owner })).body.orders.some((o: Json) => o.id === old.id), 'old closed orders leave the default list')
    ok((await api('GET', '/orders?all=1', { tok: owner })).body.orders.some((o: Json) => o.id === old.id), '?all=1 still returns them')
    eq((await api('GET', `/orders/${old.id}`, { tok: owner })).status, 200, 'and they open by id')
  })

  test("workspace settings head every invoice", async () => {
    const ws = (await api('GET', '/workspace', { tok: owner })).body.workspace
    ok(ws.name, 'owner reads the company details')
    eq((await api('GET', '/workspace', { tok: client })).status, 200, 'a client may read them too (they head the invoices)')
    eq((await api('PATCH', '/workspace', { tok: client, body: { vatId: 'X' } })).status, 403, 'a client cannot change them')
    eq((await api('PATCH', '/workspace', { tok: finance, body: { vatId: 'X' } })).status, 403, 'nor can staff without adm.billing')
    eq((await api('PATCH', '/workspace', { tok: owner, body: { iban: 'ES91 2100 0418 4502 0005 1333' } })).status, 400, 'an IBAN with a typo is refused')
    eq((await api('PATCH', '/workspace', { tok: owner, body: { name: '  ' } })).status, 400, 'the name cannot be blanked')
    const saved = await api('PATCH', '/workspace', { tok: owner, body: {
      vatId: 'b-6123 4567', iban: 'es91 2100 0418 4502 0005 1332', address: 'C/ Indústria 12, 08025 Barcelona',
      email: 'facturas@leon.es', phone: '+34 932 000 000', invoiceNote: 'Registro Mercantil de Barcelona, T. 1, F. 1',
    } })
    eq(saved.status, 200, 'owner saves the details')
    eq(saved.body.workspace.vat_id, 'B-61234567', 'tax id normalised')
    eq(saved.body.workspace.iban, 'ES9121000418450200051332', 'IBAN normalised')

    const biz = (await api('GET', '/businesses', { tok: owner })).body.businesses[0]
    eq((await api('PATCH', `/businesses/${biz.id}`, { tok: owner, body: { vatId: 'b12345678' } })).body.business.vat_id, 'B12345678', "customer's tax id saved")
    const inv = (await api('GET', '/invoices', { tok: owner })).body.invoices.find((i: Json) => i.business_id === biz.id)
    if (inv) {
      const d = (await api('GET', `/invoices/${inv.id}`, { tok: owner })).body
      eq(d.supplier.vat_id, 'B-61234567', "the invoice carries the supplier's tax id")
      eq(d.supplier.iban, 'ES9121000418450200051332', '…and the bank account')
      eq(d.invoice.business_vat_id, 'B12345678', "…and the customer's tax id")
    }
  })

  test("catalog import from a spreadsheet", async () => {
    const existing = (await api('GET', '/products', { tok: owner })).body.products[0]
    const imp = (rows: Json[], dryRun = false) => api('POST', '/products/import', { tok: owner, body: { rows, dryRun } })
    eq((await api('POST', '/products/import', { tok: client, body: { rows: [{ sku: 'X' }] } })).status, 403, 'clients cannot import')
    const bad = await imp([
      { sku: 'NEW-1', name: 'Agua 50cl', salePrice: '0,80', vatRate: '10', openingStock: '120' },
      { sku: 'NEW-2', name: 'No price' },
      { sku: 'new-1', name: 'Dup', salePrice: '1' },
      { sku: 'NEW-3', name: 'Bad VAT', salePrice: '2', vatRate: '7' },
    ])
    eq(bad.body.applied, false, 'a file with errors saves nothing')
    eq(bad.body.errors.map((e: Json) => e.row).join(','), '3,4,5', 'each bad row is named (header is row 1)')
    eq((await api('GET', '/products', { tok: owner })).body.products.some((p: Json) => p.sku === 'NEW-1'), false, 'nothing was created')

    const rows = [
      { sku: 'NEW-1', name: 'Agua 50cl', category: 'Water', salePrice: '0,80', vatRate: '10', costPrice: '0,35', openingStock: '120' },
      { sku: existing.sku, salePrice: '99,90' },
    ]
    const dry = await imp(rows, true)
    ok(dry.body.applied === false && dry.body.created === 1 && dry.body.updated === 1, 'dry run counts 1 new, 1 updated')
    const done = await imp(rows)
    ok(done.body.applied && done.body.created === 1 && done.body.updated === 1, 'import applied')
    const after = (await api('GET', '/products', { tok: owner })).body.products
    const n1 = after.find((p: Json) => p.sku === 'NEW-1')
    ok(n1 && n1.sale_price === 0.8 && n1.vat_rate === 10 && n1.on_hand === 120 && n1.category === 'Water', 'new product with comma decimals and opening stock')
    const ex = after.find((p: Json) => p.sku === existing.sku)
    ok(ex.sale_price === 99.9 && ex.name === existing.name && ex.on_hand === existing.on_hand, 'existing product: price updated, name and stock kept')

    // The most a file may hold, every column filled: about 1.4 MB, above the 1 MB default limit.
    const big = Array.from({ length: 5000 }, (_, i) => ({
      sku: `BIG-${String(i).padStart(5, '0')}`, name: `Big import product number ${i} 0.5L × 24`, category: 'Soft drinks', salePrice: '5,00', vatRate: '21',
      costPrice: '3,10', openingStock: '100', parLevel: '20', unit: 'case', unitsPerCase: '24', brand: `Brand ${i % 40}`, barcode: String(3830000000000 + i), volume: '0.5L',
    }))
    ok(JSON.stringify({ rows: big }).length > 1024 * 1024, 'the file is over 1 MB')
    const bigDry = await imp(big, true)
    ok(bigDry.status === 200 && bigDry.body.created === 5000 && bigDry.body.errors.length === 0, '5,000 products in one file are checked')
    eq((await imp([...big, { sku: 'ONE-TOO-MANY', name: 'x', salePrice: '1' }], true)).status, 400, 'more than 5,000 are refused')
  })

  test("country: new workspaces are Kosovo (VAT 18/8/0), switchable", async () => {
    const tok = su.body.token
    const me = (await api('GET', '/me', { tok })).body
    eq(me.workspace.country, 'XK', 'a new workspace trades in Kosovo')
    eq(me.workspace.vatRates.join(','), '0,8,18', 'Kosovo VAT rates')
    eq(me.workspace.taxIdLabel, 'NUI', 'tax id is the NUI')
    eq((await api('POST', '/products', { tok, body: { name: 'Lager 33cl', salePrice: 1.2, vatRate: 21 } })).status, 400, 'a Spanish rate is refused')
    const p = (await api('POST', '/products', { tok, body: { name: 'Lager 33cl', salePrice: 1.2 } })).body.product
    eq(p.vat_rate, 18, 'default VAT is the standard 18%')
    eq((await api('PATCH', `/products/${p.id}`, { tok, body: { vatRate: 8 } })).body.product.vat_rate, 8, 'reduced 8% accepted')
    eq((await api('PATCH', '/workspace', { tok, body: { country: 'XX' } })).status, 400, 'unknown country refused')
    eq((await api('PATCH', '/workspace', { tok, body: { country: 'ES' } })).body.workspace.country, 'ES', 'owner switches to Spain')
    eq((await api('PATCH', `/products/${p.id}`, { tok, body: { vatRate: 21 } })).body.product.vat_rate, 21, '21% is valid in Spain')
    eq((await api('GET', '/me', { tok: owner })).body.workspace.country, 'ES', 'the Spanish fixture stays Spanish')
  })

  test("passwords", async () => {
    const change = (tok: string, currentPassword: string, newPassword: string) =>
      api('POST', '/auth/password', { tok, body: { currentPassword, newPassword } })
    eq((await change(finance, 'wrong-one', 'longer-pass-1')).status, 400, 'wrong current password -> 400')
    eq((await change(finance, 'demo1234', 'short')).status, 400, 'too-short new password -> 400')
    const oldFinance = finance
    const changed = await change(finance, 'demo1234', 'nuria-new-pass')
    eq(changed.status, 200, 'change own password')
    ok(changed.body.token, 'the device that changed it gets a fresh token')
    eq((await api('GET', '/me', { tok: oldFinance })).status, 401, 'the old session is signed out')
    finance = changed.body.token
    eq((await api('GET', '/me', { tok: finance })).status, 200, 'the fresh token works')
    eq((await api('POST', '/auth/login', { body: { email: 'nuria@leon.es', password: 'demo1234' } })).status, 401, 'old password stops working')
    eq((await api('POST', '/auth/login', { body: { email: 'nuria@leon.es', password: 'nuria-new-pass' } })).status, 200, 'new password works')

    const members = (await api('GET', '/team', { tok: owner })).body.members
    const andreu = members.find((m: Json) => m.email === 'andreu@leon.es')
    const ownerMember = members.find((m: Json) => m.member_type === 'owner')
    eq((await api('POST', `/members/${andreu.id}/reset-password`, { tok: finance })).status, 403, 'staff without adm.users cannot reset')
    const reset = await api('POST', `/members/${andreu.id}/reset-password`, { tok: owner })
    ok(reset.status === 200 && reset.body.tempPassword, 'owner resets a driver password')
    ok(/^[a-z]+-[a-z]+-\d{4}$/.test(reset.body.tempPassword), 'temp password is word-word-digits')
    eq((await api('POST', '/auth/login', { body: { email: 'andreu@leon.es', password: reset.body.tempPassword } })).status, 200, 'temp password signs in')
    const driverTok = (await api('POST', '/auth/login', { body: { email: 'andreu@leon.es', password: reset.body.tempPassword, portal: 'staff' } })).body.token
    eq((await api('GET', '/me', { tok: driverTok })).status, 200, 'driver signed in')
    await api('POST', `/members/${andreu.id}/reset-password`, { tok: owner })
    eq((await api('GET', '/me', { tok: driverTok })).status, 401, 'a reset signs out the devices that were signed in')
    eq((await api('POST', '/team', { tok: owner, body: { name: 'Short Pw', email: 'shortpw@leon.es', role: 'driver', password: 'abc' } })).status, 400,
      'an admin-chosen password that is too short is refused, not silently replaced')
    eq((await api('POST', `/members/${ownerMember.id}/reset-password`, { tok: owner })).status, 403, 'owner login cannot be reset this way')
  })

  test("login rate limit", async () => {
    const tryLogin = (password: string) => api('POST', '/auth/login', { body: { email: 'jordi@leon.es', password } })
    for (let i = 0; i < 8; i++) eq((await tryLogin('nope')).status, 401, `failed attempt ${i + 1}`)
    const locked = await tryLogin('demo1234')
    eq(locked.status, 429, 'locked after repeated failures, even with the right password')
    eq(locked.body.error.code, 'TOO_MANY_ATTEMPTS', 'clear error code')
    eq((await api('POST', '/auth/login', { body: { email: 'marta@leon.es', password: 'demo1234' } })).status, 200, 'other accounts unaffected')
  })

  test("offline delivery syncs with its real time, and a replay is harmless", async () => {
    const all = (await api('GET', '/orders', { tok: owner })).body.orders
    const o = all.find((x: Json) => x.stage === 'delivery')
    ok(o, 'fixture has an order out for delivery')
    const when = new Date(Date.now() - 2 * 3600_000).toISOString()
    const r = await api('POST', `/orders/${o.id}/deliver`, { tok: owner, body: { signedByName: 'Offline sig', deliveredAt: when } })
    eq(r.status, 200, 'queued delivery accepted')
    ok(Math.abs(Date.parse(r.body.order.delivered_at) - Date.parse(when)) < 2000, 'delivered_at is the offline time, not the sync time')
    // Booked to the order's driver: the owner sending it again is not that driver's replay.
    const again = await api('POST', `/orders/${o.id}/deliver`, { tok: owner, body: { deliveredAt: when } })
    eq(again.status, 422, "a delivery booked to someone else, sent again, is WRONG_STAGE (no duplicate)")
  })

  test("the driver's own delivery sent again is done once; another time, or someone else, gets WRONG_STAGE", async () => {
    const biz = (await api('GET', '/businesses', { tok: owner })).body.businesses[0]
    const prod = (await api('GET', '/products', { tok: owner })).body.products.sort((x: Json, y: Json) => y.available - x.available)[0]
    const o = (await api('POST', '/orders', { tok: owner, body: { businessId: biz.id, lines: [{ productId: prod.id, qty: 1 }] } })).body.order
    eq((await api('POST', `/orders/${o.id}/approve`, { tok: manager })).status, 200, 'approved')
    const invoice = (await api('POST', `/orders/${o.id}/invoice`, { tok: finance })).body.invoice
    eq((await api('POST', `/orders/${o.id}/pick`, { tok: wh })).status, 200, 'picked')
    const driver = await login('marc@leon.es', 'staff')   // Andreu's password was reset above
    const driverId = (await api('GET', '/me', { tok: driver })).body.user.id
    eq((await api('POST', `/orders/${o.id}/assign-driver`, { tok: owner, body: { driverUserId: driverId } })).status, 200, 'assigned')
    const body = { signedByName: 'Offline sig', cashCollected: 5, deliveredAt: new Date(Date.now() - 3600_000).toISOString() }
    eq((await api('POST', `/orders/${o.id}/deliver`, { tok: driver, body })).status, 200, 'the driver delivers, with cash')
    const trail = () => db.prepare(`SELECT (SELECT COUNT(*) FROM payments WHERE invoice_id = ? OR order_id = ?) AS pays,
      (SELECT COUNT(*) FROM order_events WHERE order_id = ?) AS events, (SELECT delivered_at FROM orders WHERE id = ?) AS at`).get(invoice.id, o.id, o.id, o.id)
    const before = trail()
    const again = await api('POST', `/orders/${o.id}/deliver`, { tok: driver, body })
    eq([again.status, again.body.order?.stage, again.body.order?.amount_due], [200, 'delivered', Math.max(0, money(o.total - 5))], 'the same delivery from the same driver: done')
    eq(trail(), before, 'and nothing changes: no second payment, event or time')
    const tries: [string, string, Json][] = [
      ['at another time', driver, { ...body, deliveredAt: new Date(Date.now() - 1800_000).toISOString() }],
      ['without its time', driver, { signedByName: 'x', cashCollected: 5 }],
      ['by someone else', owner, body],
    ]
    for (const [label, tok, b] of tries) {
      const r = await api('POST', `/orders/${o.id}/deliver`, { tok, body: b })
      eq([r.status, r.body.error?.code, r.body.error?.details?.stage], [422, 'WRONG_STAGE', 'delivered'], `sent ${label}: WRONG_STAGE, saying where the order is`)
    }
    eq((await api('POST', `/orders/${o.id}/deliver`, { tok: client, body })).status, 403, 'a shop cannot deliver')
    eq(trail(), before, 'none of them booked anything')
  })

  test("a payment, shop credit used on an invoice, or a void brings the order back in the delta, with what it still owes", async () => {
    // A driver's "To collect" is the order's amount_due: it must follow what Finance records.
    const age = (id: string) => db.prepare("UPDATE order_events SET at = datetime('now', '-1 hour') WHERE order_id = ?").run(id)
    const stageOf = new Map((await api('GET', '/orders', { tok: owner })).body.orders.map((o: Json) => [o.id, o.stage]))
    const open = (await api('GET', '/invoices', { tok: finance })).body.invoices
      .filter((i: Json) => i.order_id && i.status === 'open' && i.amount_paid === 0 && i.balance > 10 && stageOf.get(i.order_id) === 'delivered')
    const [paidOne, voided] = open
    ok(paidOne && voided, 'two unpaid invoices of delivered orders')
    eq((await api('POST', `/invoices/${voided.id}/payments`, { tok: finance, body: { amount: 3, method: 'cash' } })).status, 200, 'part paid before it is cancelled')
    // A new invoice for the same shop, to use the credit that cancelling the other leaves.
    const prod = (await api('GET', '/products', { tok: owner })).body.products.sort((x: Json, y: Json) => y.available - x.available)[0]
    const o3 = (await api('POST', '/orders', { tok: owner, body: { businessId: voided.business_id, lines: [{ productId: prod.id, qty: 1 }] } })).body.order
    await api('POST', `/orders/${o3.id}/approve`, { tok: manager })
    const third = (await api('POST', `/orders/${o3.id}/invoice`, { tok: finance })).body.invoice
    for (const id of [paidOne.order_id, voided.order_id, o3.id]) age(id)

    const driver = await login('marc@leon.es', 'staff')
    const full = await api('GET', '/orders', { tok: driver })
    const delta = async () => (await api('GET', `/orders?since=${encodeURIComponent(full.body.cursor)}`, { tok: driver })).body.orders as Json[]
    const changed = async (id: string) => (await delta()).find((o) => o.id === id)
    ok(!(await changed(paidOne.order_id)) && !(await changed(voided.order_id)) && !(await changed(o3.id)), 'none of them is in an idle delta')

    eq((await api('POST', `/invoices/${paidOne.id}/payments`, { tok: finance, body: { amount: 4, method: 'transfer' } })).status, 200, 'Finance records a transfer')
    eq((await changed(paidOne.order_id))?.amount_due, money(paidOne.balance - 4), 'the paid order comes back with what it still owes')

    const v = await api('POST', `/invoices/${voided.id}/void`, { tok: finance, body: { reason: 'wrong shop' } })
    eq([v.status, v.body.credited], [200, 3], 'cancelled by a credit note; the 3 paid is the shop credit')
    eq((await changed(voided.order_id))?.amount_due, null, 'the cancelled one comes back owing nothing')

    eq((await api('POST', `/invoices/${third.id}/payments`, { tok: finance, body: { amount: 2, method: 'credit' } })).status, 200, 'shop credit used on the new invoice')
    eq((await changed(o3.id))?.amount_due, money(o3.total - 2), 'that order comes back too')
    eq((await api('GET', `/orders?since=${encodeURIComponent(full.body.cursor)}`, { tok: client })).body.orders.every((o: Json) => o.business_id === cme.body.business.id), true, "a shop's delta still holds only its own orders")
  })
})
