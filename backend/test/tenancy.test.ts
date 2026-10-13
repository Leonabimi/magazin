// tenancy.test.ts — drives the real app
// in-process (buildApp + inject) against the throwaway test database.
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import jwt from 'jsonwebtoken'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { db } from '../src/db.ts'

const FIXTURE = fileURLToPath(new URL('./fixture.ts', import.meta.url))
const reseed = () => execFileSync('node', [FIXTURE], { stdio: 'ignore' })

// API responses are inspected dynamically, the way a client would read them.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any

let app: FastifyInstance
const ok = (cond: unknown, label: string) => expect(Boolean(cond), label).toBe(true) // truthy, like the old harness

interface ApiOpts { tok?: string; body?: unknown; headers?: Record<string, string> }
async function api(method: NonNullable<InjectOptions['method']>, url: string, { tok, body, headers }: ApiOpts = {}): Promise<{ status: number; body: Json }> {
  const h: Record<string, string> = { ...(headers || {}) }
  if (body !== undefined) h['content-type'] = 'application/json'
  if (tok) h.authorization = `Bearer ${tok}`
  const res = await app.inject({ method, url, headers: h, payload: body !== undefined ? JSON.stringify(body) : undefined })
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : {} }
}


describe("Tenant isolation", () => {
  let A: Json, B: Json, mk: Json, da: Json, db_: Json, aProds: Json, aBiz: Json, aOrders: Json, aInv: Json, aTeam: Json, cross: Json, bInv: Json, invite: Json, key: Json, ra: Json, rb: Json, realClaims: Json, forged: Json, noneTok: Json, temp: Json, tempLogin: Json, leonClient1: Json, leonClient2: Json, c1orders: Json, c2orders: Json, someC2order: Json


  beforeAll(async () => {
    reseed()
    app = await buildApp({ logger: false })
  })
  afterAll(async () => {
    await app?.close()
    reseed()
  })

  test("setup", async () => {

    // Two independent workspaces, each created from scratch via signup.
    A = (await api('POST', '/auth/signup', { body: { email: `a-${Date.now()}@t.test`, password: 'secret-12', name: 'Ana', company: 'Alpha Distribució' } })).body
    B = (await api('POST', '/auth/signup', { body: { email: `b-${Date.now()}@t.test`, password: 'secret-12', name: 'Bru', company: 'Beta Distribució' } })).body
    ok(A.token && B.token && A.workspace.id !== B.workspace.id, 'two separate workspaces created')

    // Each workspace builds its own product + business + order.
    mk = async (tok: string, tag: string) => {
      const p = (await api('POST', '/products', { tok, body: { name: `${tag} Beer`, sku: `${tag}-1`, salePrice: 10, openingStock: 100 } })).body.product
      const b = (await api('POST', '/businesses', { tok, body: { name: `${tag} Bar`, city: 'BCN', creditLimit: 5000 } })).body.business
      const o = (await api('POST', '/orders', { tok, body: { businessId: b.id, lines: [{ productId: p.id, qty: 2 }] } })).body.order
      await api('POST', `/orders/${o.id}/approve`, { tok })
      return { p, b, o }
    }
    da = await mk(A.token, 'A')
    db_ = await mk(B.token, 'B')
  })

  test("list endpoints only return your own rows", async () => {
    aProds = (await api('GET', '/products', { tok: A.token })).body.products
    ok(aProds.length === 1 && aProds[0].sku === 'A-1', 'A sees only its 1 product')
    ok(!(await api('GET', '/products', { tok: B.token })).body.products.some((x: Json) => x.sku === 'A-1'), "B's product list excludes A's product")

    aBiz = (await api('GET', '/businesses', { tok: A.token })).body.businesses
    ok(aBiz.length === 1 && aBiz[0].name === 'A Bar', 'A sees only its 1 business')

    aOrders = (await api('GET', '/orders', { tok: A.token })).body.orders
    ok(aOrders.length === 1 && aOrders[0].id === da.o.id, 'A sees only its 1 order')
    // NB: order codes (ORD-30101…) are workspace-scoped sequences, so both
    // workspaces' first order share the code — compare by uuid, not code.
    ok(!(await api('GET', '/orders', { tok: B.token })).body.orders.some((o: Json) => o.id === da.o.id), "B's order list excludes A's order")

    aInv = (await api('GET', '/invoices', { tok: A.token })).body.invoices
    ok(!aInv.some((i: Json) => db_.o && i.order_id === db_.o.id), "A's invoice list excludes B's invoice")

    aTeam = (await api('GET', '/team', { tok: A.token })).body.members
    ok(aTeam.length === 1 && aTeam[0].name === 'Ana', "A's team is just Ana — not Bru")
  })

  test("direct access to the other tenant's resources by id → 404", async () => {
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
    cross = await api('POST', '/orders', { tok: A.token, body: { businessId: db_.b.id, lines: [{ productId: da.p.id, qty: 1 }] } })
    ok(cross.status === 400, "A cannot place an order against B's business id -> 400")

    // A tries to pay B's invoice
    bInv = (await api('GET', '/invoices', { tok: B.token })).body.invoices[0]
    if (bInv) ok((await api('POST', `/invoices/${bInv.id}/payments`, { tok: A.token, body: { amount: 1, method: 'cash' } })).status === 404, "A pay B's invoice -> 404")

    // A invites someone using B's owner email. That login's password was set in B,
    // so A may not attach it — as staff or as a shop's portal login.
    invite = await api('POST', '/team', { tok: A.token, body: { name: 'Bru', email: B.user.email, roleKey: 'manager' } })
    ok(invite.status === 409 && invite.body.error.code === 'EMAIL_IN_USE', `A cannot add B's owner login to its team -> 409 EMAIL_IN_USE (${invite.status})`)
    ok(invite.body.error.message === 'this email already has a Magazin login — use a different email', 'the refusal says to use another email')
    const portal = await api('POST', `/businesses/${da.b.id}/contacts`, { tok: A.token, body: { email: B.user.email.toUpperCase() } })
    ok(portal.status === 409 && portal.body.error.code === 'EMAIL_IN_USE', "A cannot make B's owner login a portal login of its shop -> 409")
    ok((await api('GET', '/team', { tok: A.token })).body.members.length === 1, "A's team is unchanged")
    ok((await api('GET', `/businesses/${da.b.id}/contacts`, { tok: A.token })).body.contacts.length === 0, "A's shop has no portal login")
    ok((await api('POST', '/auth/login', { body: { email: B.user.email, password: 'secret-12', portal: 'staff' } })).body.workspace.id === B.workspace.id, "B's owner still signs in to B only")
  })

  test("a disabled member of this workspace can be invited again", async () => {
    const email = `back-${Date.now()}@t.test`
    const first = (await api('POST', '/team', { tok: A.token, body: { name: 'Rita', email, roleKey: 'driver' } })).body
    ok((await api('DELETE', `/team/${first.member.id}`, { tok: A.token })).status === 200, 'A removes Rita')
    const again = await api('POST', '/team', { tok: A.token, body: { name: 'Rita', email, roleKey: 'warehouse' } })
    ok(again.status === 200 && again.body.member.id === first.member.id && again.body.member.status === 'active', 'the same membership comes back')
    ok(again.body.member.role_key === 'warehouse' && again.body.tempPassword === null, 'with the new role, and her own password')
    ok((await api('POST', '/team', { tok: B.token, body: { name: 'Rita', email, roleKey: 'driver' } })).status === 409, "B still can't add her")
    // The same for a shop's portal login removed with its shop's access.
    const shopLogin = (await api('POST', `/businesses/${da.b.id}/contacts`, { tok: A.token, body: { email: `shop-${email}`, password: 'long-enough-1' } })).body
    db.prepare("UPDATE workspace_members SET status = 'disabled' WHERE id = ?").run(shopLogin.contact.id)
    const back = await api('POST', `/businesses/${da.b.id}/contacts`, { tok: A.token, body: { email: `shop-${email}` } })
    ok(back.status === 200 && back.body.contact.id === shopLogin.contact.id && back.body.tempPassword === null, 'the portal login comes back too')
  })

  test("idempotency keys do not collide across workspaces", async () => {
    key = 'shared-key-123'
    ra = await api('POST', '/orders', { tok: A.token, body: { businessId: da.b.id, lines: [{ productId: da.p.id, qty: 1 }] }, headers: { 'idempotency-key': key } })
    rb = await api('POST', '/orders', { tok: B.token, body: { businessId: db_.b.id, lines: [{ productId: db_.p.id, qty: 1 }] }, headers: { 'idempotency-key': key } })
    ok(ra.status === 200 && rb.status === 200 && ra.body.order.id !== rb.body.order.id, 'same Idempotency-Key in two workspaces creates two distinct orders')
    ok(ra.body.order.business_name === 'A Bar' && rb.body.order.business_name === 'B Bar', 'each idempotent order stays in its own workspace')
  })

  test("token integrity — the tenant boundary is the signature", async () => {
    realClaims = jwt.decode(A.token)
    forged = jwt.sign({ ...realClaims, wid: B.workspace.id }, 'the-wrong-secret', { algorithm: 'HS256' })
    ok((await api('GET', '/products', { tok: forged })).status === 401, 'token signed with a wrong secret -> 401')

    noneTok = jwt.sign({ ...realClaims }, '', { algorithm: 'none' })
    ok((await api('GET', '/products', { tok: noneTok })).status === 401, 'alg:none token -> 401')

    ok((await api('GET', '/products', { tok: A.token.slice(0, -4) + 'AAAA' })).status === 401, 'tampered signature -> 401')
    ok((await api('GET', '/products', { tok: 'not.a.jwt' })).status === 401, 'garbage token -> 401')
    ok((await api('GET', '/products')).status === 401, 'no token -> 401')

    // disabled membership: its old token stops working immediately
    temp = (await api('POST', '/team', { tok: B.token, body: { name: 'Temp', email: `temp-${Date.now()}@t.test`, roleKey: 'warehouse' } })).body
    tempLogin = await api('POST', '/auth/login', { body: { email: temp.member.email, password: temp.tempPassword, portal: 'staff' } })
    ok(tempLogin.status === 200 && (await api('GET', '/orders', { tok: tempLogin.body.token })).status === 200, 'invited member can use the API')
    await api('DELETE', `/team/${temp.member.id}`, { tok: B.token })
    ok((await api('GET', '/orders', { tok: tempLogin.body.token })).status === 401, "removed member's existing token -> 401")
  })

  test("within one workspace: one client cannot see another client's data", async () => {
    // The seed workspace ships a client login per business — check two of them.
    leonClient1 = (await api('POST', '/auth/login', { body: { email: 'orders@barcremat.com', password: 'demo1234', portal: 'client' } })).body
    leonClient2 = (await api('POST', '/auth/login', { body: { email: 'rosa@xampanyet.cat', password: 'demo1234', portal: 'client' } })).body
    c1orders = (await api('GET', '/orders', { tok: leonClient1.token })).body.orders
    c2orders = (await api('GET', '/orders', { tok: leonClient2.token })).body.orders
    ok(c1orders.every((o: Json) => o.business_name === 'Bar Cremat'), 'client 1 sees only Bar Cremat orders')
    ok(c2orders.every((o: Json) => o.business_name === 'El Xampanyet'), 'client 2 sees only El Xampanyet orders')
    someC2order = c2orders[0]
    ok(someC2order && (await api('GET', `/orders/${someC2order.id}`, { tok: leonClient1.token })).status === 404, "client 1 GET client 2's order by id -> 404")
    ok((await api('GET', `/businesses/${someC2order.business_id}`, { tok: leonClient1.token })).status === 404, "client 1 GET client 2's business by id -> 404")

    // client accounts are shut out of workspace-wide read endpoints
    ok((await api('GET', '/activity', { tok: leonClient1.token })).status === 403, 'client cannot read the activity feed -> 403')
    ok((await api('GET', '/deliveries', { tok: leonClient1.token })).status === 403, 'client cannot read the dispatch board -> 403')
    ok((await api('GET', '/analytics/dashboard', { tok: leonClient1.token })).status === 403, "client cannot read the workspace's analytics -> 403")
    ok((await api('GET', '/team', { tok: leonClient1.token })).status === 403, 'client cannot list the team -> 403')
  })

  test("staff without the audit log see only their own areas of the activity feed", async () => {
    // Workspace A so far: a product, a business, an order placed and approved.
    const login = async (roleKey: string) => {
      const inv = (await api('POST', '/team', { tok: A.token, body: { name: roleKey, email: `${roleKey}-${Date.now()}@t.test`, roleKey } })).body
      return (await api('POST', '/auth/login', { body: { email: inv.member.email, password: inv.tempPassword, portal: 'staff' } })).body.token
    }
    const kinds = async (tok: string) => (await api('GET', '/activity?limit=200', { tok })).body.activity.map((a: Json) => a.kind as string)
    const owner = await kinds(A.token)
    ok(owner.includes('business.created') && owner.includes('team.invited'), 'owner sees the whole log')
    const finance = await kinds(await login('finance'))
    ok(finance.includes('team.invited'), 'finance (adm.audit) sees the whole log')
    const driver = await kinds(await login('driver'))
    ok(driver.includes('order.placed') && driver.every((k: string) => /^(order|standing|empties)\./.test(k)), `driver sees order events only: ${driver}`)
    const warehouse = await kinds(await login('warehouse'))
    ok(warehouse.includes('product.created') && !warehouse.some((k: string) => /^(team|business|payment|workspace)\./.test(k)), `warehouse sees orders and stock, no team or business changes: ${warehouse}`)
  })

  test("a workspace cannot reset a login that also belongs to another workspace", async () => {
    // A invites an employee. B can't add the same login any more (EMAIL_IN_USE),
    // but databases from before that rule can hold one shared login: make one.
    const email = `shared-${Date.now()}@t.test`
    const inA = (await api('POST', '/team', { tok: A.token, body: { name: 'Sam', email, roleKey: 'driver' } })).body
    ok(inA.member && inA.tempPassword, 'A invites Sam')
    const inB = { member: { id: randomUUID() } }
    db.prepare("INSERT INTO workspace_members (id, workspace_id, user_id, member_type, role_key, status, joined_at) VALUES (?, ?, ?, 'employee', 'driver', 'active', datetime('now'))")
      .run(inB.member.id, B.workspace.id, inA.member.user_id)
    const r = await api('POST', `/members/${inB.member.id}/reset-password`, { tok: B.token })
    ok(r.status === 403, "B can't reset a password that also unlocks workspace A")
    ok((await api('POST', '/auth/login', { body: { email, password: inA.tempPassword } })).status === 200, "Sam's password is unchanged")
    ok((await api('POST', `/members/${inB.member.id}/reset-password`, { tok: A.token })).status === 404, "A can't reach B's member id at all")
  })
})
