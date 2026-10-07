// test-tenancy.js — proves two workspaces cannot see or touch each other's data.
//
//   npm run test:tenancy      (server must be running)
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import jwt from 'jsonwebtoken'

const HERE = dirname(fileURLToPath(import.meta.url))
const BASE = process.env.BASE || 'http://localhost:3001'
let pass = 0, fail = 0
const fails = []
const ok = (c, l) => { if (c) { pass++; process.stdout.write('.') } else { fail++; fails.push(l); process.stdout.write('X') } }

async function api(method, path, { tok, body, headers } = {}) {
  const h = { ...(headers || {}) }
  if (body !== undefined) h['content-type'] = 'application/json'
  if (tok) h.authorization = `Bearer ${tok}`
  const res = await fetch(BASE + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined })
  const t = await res.text()
  return { status: res.status, body: t ? JSON.parse(t) : {} }
}

const reseed = () => execFileSync('node', [resolve(HERE, 'test-fixture.js')], { stdio: 'ignore' })

async function main() {
  try { await fetch(BASE + '/health') } catch { console.error(`\nAPI not reachable at ${BASE} — start it with: npm run dev\n`); process.exit(2) }
  reseed()

  // Two independent workspaces, each created from scratch via signup.
  const A = (await api('POST', '/auth/signup', { body: { email: `a-${Date.now()}@t.test`, password: 'secret1', name: 'Ana', company: 'Alpha Distribució' } })).body
  const B = (await api('POST', '/auth/signup', { body: { email: `b-${Date.now()}@t.test`, password: 'secret1', name: 'Bru', company: 'Beta Distribució' } })).body
  ok(A.token && B.token && A.workspace.id !== B.workspace.id, 'two separate workspaces created')

  // Each workspace builds its own product + business + order.
  const mk = async (tok, tag) => {
    const p = (await api('POST', '/products', { tok, body: { name: `${tag} Beer`, sku: `${tag}-1`, salePrice: 10, openingStock: 100 } })).body.product
    const b = (await api('POST', '/businesses', { tok, body: { name: `${tag} Bar`, city: 'BCN', creditLimit: 5000 } })).body.business
    const o = (await api('POST', '/orders', { tok, body: { businessId: b.id, lines: [{ productId: p.id, qty: 2 }] } })).body.order
    const inv = await api('POST', `/orders/${o.id}/approve`, { tok })
    return { p, b, o }
  }
  const da = await mk(A.token, 'A')
  const db_ = await mk(B.token, 'B')

  // ── list endpoints only return your own rows ─────────────────────────
  const aProds = (await api('GET', '/products', { tok: A.token })).body.products
  ok(aProds.length === 1 && aProds[0].sku === 'A-1', 'A sees only its 1 product')
  ok(!(await api('GET', '/products', { tok: B.token })).body.products.some((x) => x.sku === 'A-1'), "B's product list excludes A's product")

  const aBiz = (await api('GET', '/businesses', { tok: A.token })).body.businesses
  ok(aBiz.length === 1 && aBiz[0].name === 'A Bar', 'A sees only its 1 business')

  const aOrders = (await api('GET', '/orders', { tok: A.token })).body.orders
  ok(aOrders.length === 1 && aOrders[0].id === da.o.id, 'A sees only its 1 order')
  // NB: order codes (ORD-30101…) are workspace-scoped sequences, so both
  // workspaces' first order share the code — compare by uuid, not code.
  ok(!(await api('GET', '/orders', { tok: B.token })).body.orders.some((o) => o.id === da.o.id), "B's order list excludes A's order")

  const aInv = (await api('GET', '/invoices', { tok: A.token })).body.invoices
  ok(!aInv.some((i) => db_.o && i.order_id === db_.o.id), "A's invoice list excludes B's invoice")

  const aTeam = (await api('GET', '/team', { tok: A.token })).body.members
  ok(aTeam.length === 1 && aTeam[0].name === 'Ana', "A's team is just Ana — not Bru")

  // ── direct access to the other tenant's resources by id → 404 ────────
  ok((await api('GET', `/products/${db_.p.id}`, { tok: A.token })).status === 404, "A GET B's product by id -> 404")
  ok((await api('PATCH', `/products/${db_.p.id}`, { tok: A.token, body: { salePrice: 1 } })).status === 404, "A PATCH B's product -> 404")
  ok((await api('DELETE', `/products/${db_.p.id}`, { tok: A.token })).status === 404, "A DELETE B's product -> 404")
  ok((await api('POST', `/products/${db_.p.id}/receive`, { tok: A.token, body: { qty: 5 } })).status === 404, "A receive into B's product -> 404")

  ok((await api('GET', `/businesses/${db_.b.id}`, { tok: A.token })).status === 404, "A GET B's business by id -> 404")
  ok((await api('PATCH', `/businesses/${db_.b.id}`, { tok: A.token, body: { tier: 'Gold' } })).status === 404, "A PATCH B's business -> 404")
  ok((await api('DELETE', `/businesses/${db_.b.id}`, { tok: A.token })).status === 404, "A DELETE B's business -> 404")

  ok((await api('GET', `/orders/${db_.o.id}`, { tok: A.token })).status === 404, "A GET B's order by id -> 404")
  ok((await api('POST', `/orders/${db_.o.id}/approve`, { tok: A.token })).status === 404, "A approve B's order -> 404")
  ok((await api('POST', `/orders/${db_.o.id}/invoice`, { tok: A.token })).status === 404, "A invoice B's order -> 404")
  ok((await api('POST', `/orders/${db_.o.id}/pick`, { tok: A.token })).status === 404, "A pick B's order -> 404")
  ok((await api('POST', `/orders/${db_.o.id}/cancel`, { tok: A.token, body: { reason: 'x' } })).status === 404, "A cancel B's order -> 404")

  // A places an order naming B's business id — server forces/validates the tenant
  const cross = await api('POST', '/orders', { tok: A.token, body: { businessId: db_.b.id, lines: [{ productId: da.p.id, qty: 1 }] } })
  ok(cross.status === 400, "A cannot place an order against B's business id -> 400")

  // A tries to pay B's invoice
  const bInv = (await api('GET', '/invoices', { tok: B.token })).body.invoices[0]
  if (bInv) ok((await api('POST', `/invoices/${bInv.id}/payments`, { tok: A.token, body: { amount: 1, method: 'cash' } })).status === 404, "A pay B's invoice -> 404")

  // A invites someone using B's owner email — creates a NEW membership in A only,
  // it must not expose or move B's data.
  const invite = await api('POST', '/team', { tok: A.token, body: { name: 'Bru', email: B.user.email, roleKey: 'manager' } })
  ok(invite.status === 200, 'A can invite by an email that exists in B (same person, new membership)')
  ok((await api('GET', '/businesses', { tok: A.token })).body.businesses.length === 1, "inviting a shared email did not import B's businesses")

  // ── idempotency keys do not collide across workspaces ────────────────
  const key = 'shared-key-123'
  const ra = await api('POST', '/orders', { tok: A.token, body: { businessId: da.b.id, lines: [{ productId: da.p.id, qty: 1 }] }, headers: { 'idempotency-key': key } })
  const rb = await api('POST', '/orders', { tok: B.token, body: { businessId: db_.b.id, lines: [{ productId: db_.p.id, qty: 1 }] }, headers: { 'idempotency-key': key } })
  ok(ra.status === 200 && rb.status === 200 && ra.body.order.id !== rb.body.order.id, 'same Idempotency-Key in two workspaces creates two distinct orders')
  ok(ra.body.order.business_name === 'A Bar' && rb.body.order.business_name === 'B Bar', 'each idempotent order stays in its own workspace')

  // ── token integrity — the tenant boundary is the signature ──────────
  const realClaims = jwt.decode(A.token)
  const forged = jwt.sign({ ...realClaims, wid: B.workspace.id }, 'the-wrong-secret', { algorithm: 'HS256' })
  ok((await api('GET', '/products', { tok: forged })).status === 401, 'token signed with a wrong secret -> 401')

  const noneTok = jwt.sign({ ...realClaims }, '', { algorithm: 'none' })
  ok((await api('GET', '/products', { tok: noneTok })).status === 401, 'alg:none token -> 401')

  ok((await api('GET', '/products', { tok: A.token.slice(0, -4) + 'AAAA' })).status === 401, 'tampered signature -> 401')
  ok((await api('GET', '/products', { tok: 'not.a.jwt' })).status === 401, 'garbage token -> 401')
  ok((await api('GET', '/products')).status === 401, 'no token -> 401')

  // disabled membership: its old token stops working immediately
  const temp = (await api('POST', '/team', { tok: B.token, body: { name: 'Temp', email: `temp-${Date.now()}@t.test`, roleKey: 'warehouse' } })).body
  const tempLogin = await api('POST', '/auth/login', { body: { email: temp.member.email, password: temp.tempPassword, portal: 'staff' } })
  ok(tempLogin.status === 200 && (await api('GET', '/orders', { tok: tempLogin.body.token })).status === 200, 'invited member can use the API')
  await api('DELETE', `/team/${temp.member.id}`, { tok: B.token })
  ok((await api('GET', '/orders', { tok: tempLogin.body.token })).status === 401, "removed member's existing token -> 401")

  // ── within one workspace: one client cannot see another client's data ─
  // The seed workspace ships a client login per business — check two of them.
  const leonClient1 = (await api('POST', '/auth/login', { body: { email: 'orders@barcremat.com', password: 'demo1234', portal: 'client' } })).body
  const leonClient2 = (await api('POST', '/auth/login', { body: { email: 'rosa@xampanyet.cat', password: 'demo1234', portal: 'client' } })).body
  const c1orders = (await api('GET', '/orders', { tok: leonClient1.token })).body.orders
  const c2orders = (await api('GET', '/orders', { tok: leonClient2.token })).body.orders
  ok(c1orders.every((o) => o.business_name === 'Bar Cremat'), 'client 1 sees only Bar Cremat orders')
  ok(c2orders.every((o) => o.business_name === 'El Xampanyet'), 'client 2 sees only El Xampanyet orders')
  const someC2order = c2orders[0]
  ok(someC2order && (await api('GET', `/orders/${someC2order.id}`, { tok: leonClient1.token })).status === 404, "client 1 GET client 2's order by id -> 404")
  ok((await api('GET', `/businesses/${someC2order.business_id}`, { tok: leonClient1.token })).status === 404, "client 1 GET client 2's business by id -> 404")

  // client accounts are shut out of workspace-wide read endpoints
  ok((await api('GET', '/activity', { tok: leonClient1.token })).status === 403, 'client cannot read the activity feed -> 403')
  ok((await api('GET', '/deliveries', { tok: leonClient1.token })).status === 403, 'client cannot read the dispatch board -> 403')
  ok((await api('GET', '/analytics/dashboard', { tok: leonClient1.token })).status === 403, "client cannot read the workspace's analytics -> 403")
  ok((await api('GET', '/team', { tok: leonClient1.token })).status === 403, 'client cannot list the team -> 403')

  console.log(`\n\n${pass} passed, ${fail} failed`)
  if (fail) { console.log('\nFAILURES:'); fails.forEach((f) => console.log('  - ' + f)); process.exit(1) }
  reseed()
  console.log('tenant isolation verified. database reseeded to a clean demo state.')
}
main().catch((e) => { console.error(e); process.exit(1) })
