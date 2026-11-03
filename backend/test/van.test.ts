// van.test.ts — van sales (van.ts): the warehouse loads a driver's van, the
// driver sells from it at the shop (order, invoice, cash, in one go, safe to
// send twice; offline sales sync later with their day), and in the evening the
// warehouse counts what came back. Who may do each step, and other tenants.
// Also: an empty line in a load, a product with no category, a free product sold
// for cash, back twice, and a count of 0.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { db } from '../src/db.ts'
import { checkIntegrity } from '../src/integrity.ts'

const FIXTURE = fileURLToPath(new URL('./fixture.ts', import.meta.url))
const reseed = () => execFileSync('node', [FIXTURE], { stdio: 'ignore' })
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any
let app: FastifyInstance
async function api(method: NonNullable<InjectOptions['method']>, url: string, tok?: string, body?: unknown, headers: Record<string, string> = {}): Promise<{ status: number; body: Json }> {
  const h: Record<string, string> = { ...headers }
  if (body !== undefined) h['content-type'] = 'application/json'
  if (tok) h.authorization = `Bearer ${tok}`
  const res = await app.inject({ method, url, headers: h, payload: body !== undefined ? JSON.stringify(body) : undefined })
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : {} }
}
const login = async (email: string, portal: string) => (await api('POST', '/auth/login', undefined, { email, password: 'demo1234', portal })).body.token as string
const ok = async (p: Promise<{ status: number; body: Json }>) => { const r = await p; expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body }
/** The day in Madrid (the fixture workspace is in Spain). */
const madrid = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' }).format(d)

describe('van sales', () => {
  let owner: string, wh: string, manager: string, finance: string, driver: string, driver2: string, client: string
  let andreu: Json, a: Json, b: Json, shop: Json, other: Json, ws: string
  const stock = async (id: string) => (await ok(api('GET', `/products/${id}`, owner))).product
  const mine = (tok = driver) => ok(api('GET', '/van/mine', tok))
  const sell = (body: Json, key?: string, tok = driver) => api('POST', '/van/sales', tok, body, key ? { 'idempotency-key': key } : {})

  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, wh, manager, finance, driver, driver2, client] = await Promise.all([
      login('owner@leon.es', 'owner'), login('sergi@leon.es', 'staff'), login('marta@leon.es', 'staff'), login('nuria@leon.es', 'staff'),
      login('andreu@leon.es', 'staff'), login('ivet@leon.es', 'staff'), login('orders@barcremat.com', 'client')])
    ws = (await ok(api('GET', '/me', owner))).workspace.id
    andreu = (await ok(api('GET', '/team', wh))).members.find((m: Json) => m.email === 'andreu@leon.es')
    ;[a, b] = (await ok(api('GET', '/products', owner))).products.filter((p: Json) => p.available > 30 && p.active)
    shop = (await ok(api('GET', '/businesses', owner))).businesses.find((x: Json) => x.name === 'Bar Cremat')
    // A price agreed with this shop: the van sale must use it.
    await ok(api('POST', '/shop-prices', owner, { businessId: shop.id, productId: a.id, kind: 'pct', value: 10 }))
    const o = await login('owner@leon.es', 'owner')
    other = (await ok(api('POST', '/auth/signup', undefined, { email: `van-${Date.now()}@t.test`, password: 'owner-pass-1', name: 'Other', company: `Other ${Date.now()}` }))).token
    void o
  })
  afterAll(async () => { await app?.close(); reseed() })

  let load: Json, sale: Json
  test('only the warehouse (or the owner) loads a van; the goods leave the warehouse stock', async () => {
    const lines = [{ productId: a.id, qty: 10 }, { productId: b.id, qty: 6 }]
    for (const tok of [manager, driver, finance, client]) expect((await api('POST', '/van/loads', tok, { driverUserId: andreu.user_id, lines })).status).toBe(403)
    expect((await api('POST', '/van/loads', wh, { driverUserId: 'nobody', lines })).status).toBe(400)
    expect((await api('POST', '/van/loads', wh, { driverUserId: andreu.user_id, lines: [{ productId: a.id, qty: 1e6 }] })).body.error.code).toBe('STOCK_SHORTAGE')
    const before = await stock(a.id)
    load = (await ok(api('POST', '/van/loads', wh, { driverUserId: andreu.user_id, lines }))).load
    expect(load).toMatchObject({ status: 'open', driver_name: 'Andreu Mas', in_van: 16, missing: 0 })
    expect((await stock(a.id)).on_hand).toBe(before.on_hand - 10)
    // Loading again the same day adds to the open load.
    const topped = (await ok(api('POST', '/van/loads', wh, { driverUserId: andreu.user_id, lines: [{ productId: a.id, qty: 2 }] }))).load
    expect(topped.id).toBe(load.id)
    expect(topped.lines.find((l: Json) => l.product_id === a.id)).toMatchObject({ loaded: 12, in_van: 12 })
    expect((await ok(api('GET', '/van/loads', manager))).loads.map((l: Json) => l.id)).toContain(load.id)   // the manager counts, so sees them
    expect(checkIntegrity(ws).filter((p) => p.check === "van.stock" || p.check === "tenancy")).toEqual([])
  })

  test('the driver sees their van with prices; others have no van, and the warehouse sees no prices', async () => {
    const m = await mine()
    expect(m.load).toMatchObject({ id: load.id, in_van: 18 })
    expect(m.load.lines.find((l: Json) => l.product_id === a.id)).toMatchObject({ list_price: a.price ?? a.sale_price })
    expect(m.pricing.shopPrices).toEqual([expect.objectContaining({ businessId: shop.id, productId: a.id, kind: 'pct', value: 10 })])
    expect(m.pricing.overLimit).toEqual([])
    expect((await mine(driver2)).load).toBeNull()
    expect((await ok(api('GET', '/van/loads', wh))).loads[0].lines[0]).not.toHaveProperty('list_price')
    for (const tok of [wh, finance, client]) expect((await api('GET', '/van/mine', tok)).status).toBe(403)
  })

  test('a sale: the order is delivered and invoiced at once, at the shop\'s price; the cash counts for the driver', async () => {
    const r = await sell({ loadId: load.id, businessId: shop.id, lines: [{ productId: a.id, qty: 3 }], cash: 5, signedByName: 'Aleix' }, 'sale-1')
    expect(r.status, JSON.stringify(r.body)).toBe(200)
    sale = r.body
    const unit = Math.round(a.sale_price * 0.9 * 100) / 100
    expect(sale.order).toMatchObject({ stage: 'delivered', van_load_id: load.id, driver_name: 'Andreu Mas', total: Math.round(unit * 3 * 100) / 100 })
    expect(sale.order.lines).toEqual([expect.objectContaining({ sku: a.sku, qty: 3, price: unit, discount_pct: 10 })])
    expect(sale.invoice.invoice).toMatchObject({ code: expect.stringMatching(/^INV-\d{4}-\d{5}$/), order_id: sale.order.id, amount_paid: 5, status: 'open' })
    expect(sale.invoice.supplier).toBeTruthy()
    expect((await ok(api('GET', '/cash/mine', driver))).payments.map((p: Json) => p.order_code)).toContain(sale.order.code)
    // Over its credit limit now: the driver's phone is told so (no amounts), and "pay later" warns.
    await ok(api('PATCH', `/businesses/${shop.id}`, owner, { creditLimit: 1 }))
    const m = await mine()
    expect(m.pricing.overLimit).toEqual([shop.id])
    expect(JSON.stringify(m)).not.toContain('credit_limit')
    expect((await mine()).load.lines.find((l: Json) => l.product_id === a.id)).toMatchObject({ sold: 3, in_van: 9 })
    expect(checkIntegrity(ws).filter((p) => p.check === "van.stock" || p.check === "tenancy")).toEqual([])
  })

  test('sent again with the same key, it is the same sale; more than is in the van is refused', async () => {
    const again = await ok(sell({ loadId: load.id, businessId: shop.id, lines: [{ productId: a.id, qty: 3 }], cash: 5 }, 'sale-1'))
    expect(again.order.id).toBe(sale.order.id)
    expect((await mine()).load.lines.find((l: Json) => l.product_id === a.id).sold).toBe(3)
    const r = await sell({ loadId: load.id, businessId: shop.id, lines: [{ productId: a.id, qty: 50 }] })
    expect(r.status).toBe(409)
    expect(r.body.error).toMatchObject({ code: 'VAN_SHORTAGE', details: { shortages: [expect.objectContaining({ product_id: a.id, available: 9 })] } })
  })

  test('only the driver whose van it is sells from it; nobody else may', async () => {
    expect((await sell({ loadId: load.id, businessId: shop.id, lines: [{ productId: a.id, qty: 1 }] }, undefined, driver2)).status).toBe(404)
    for (const tok of [wh, finance, client]) expect((await sell({ loadId: load.id, businessId: shop.id, lines: [{ productId: a.id, qty: 1 }] }, undefined, tok)).status).toBe(403)
    expect((await sell({ loadId: load.id, businessId: 'nope', lines: [{ productId: a.id, qty: 1 }] })).status).toBe(400)
  })

  test('a sale made without signal yesterday syncs with its day: the date of supply and the driver\'s cash day', async () => {
    const at = new Date(Date.now() - 30 * 3600_000)
    const r = await ok(sell({ loadId: load.id, businessId: shop.id, lines: [{ productId: b.id, qty: 2 }], cash: 1, at: at.toISOString() }, 'sale-offline'))
    expect(r.order.delivery_date).toBe(madrid(at))
    expect(r.invoice.invoice.supply_date).toBe(madrid(at))
    expect(r.invoice.invoice.issue_date).toBe(madrid(new Date()))
    expect((await ok(api('GET', `/cash/mine?day=${madrid(at)}`, driver))).payments.map((p: Json) => p.order_code)).toContain(r.order.code)
  })

  test('the driver reprints their own sale\'s invoice; another driver and Finance can\'t through this route', async () => {
    expect((await ok(api('GET', `/van/sales/${sale.order.id}/invoice`, driver))).invoice.code).toBe(sale.invoice.invoice.code)
    expect((await api('GET', `/van/sales/${sale.order.id}/invoice`, driver2)).status).toBe(404)
    expect((await api('GET', `/van/sales/${sale.order.id}/invoice`, finance)).status).toBe(403)
  })

  test('an Idempotency-Key longer than 200 characters is refused; a sale whose invoice is gone has none to print', async () => {
    const long = await api('POST', '/van/sales', driver, { loadId: load.id, businessId: shop.id, lines: [{ productId: a.id, qty: 1 }] }, { 'idempotency-key': 'k'.repeat(201) })
    expect(long.status).toBe(400)
    expect(long.body.error.message).toBe('Idempotency-Key is too long')
    db.pragma('foreign_keys = OFF')
    const inv = db.prepare('SELECT id, order_id FROM invoices WHERE order_id = ?').get(sale.order.apiId ?? sale.order.id) as { id: string; order_id: string } | undefined
    try {
      if (inv) db.prepare('UPDATE invoices SET order_id = NULL WHERE id = ?').run(inv.id)
      expect((await api('GET', `/van/sales/${sale.order.apiId ?? sale.order.id}/invoice`, driver)).status).toBe(404)
    } finally {
      if (inv) db.prepare('UPDATE invoices SET order_id = ? WHERE id = ?').run(inv.order_id, inv.id)
      db.pragma('foreign_keys = ON')
    }
  })

  test('a product held by open orders can\'t be deleted until those orders are done', async () => {
    expect((await stock(b.id)).reserved).toBeGreaterThan(0)
    const r = await api('DELETE', `/products/${b.id}`, owner)
    expect(r.status).toBe(400)
    expect(r.body.error.message).toBe('product has reserved stock on open orders — cancel those orders first')
  })

  test('a product in a van can\'t be deleted until the van is counted', async () => {
    // A product of its own, in Ivet's van (nothing ordered of it, so only the van holds it).
    const ivet = (await ok(api('GET', '/team', wh))).members.find((m: Json) => m.email === 'ivet@leon.es')
    const fresh = (await ok(api('POST', '/products', owner, { name: 'Lëng mollë 1L', sku: 'VAN-ONLY', salePrice: 2, openingStock: 10 }))).product
    const ivetVan = (await ok(api('POST', '/van/loads', wh, { driverUserId: ivet.user_id, lines: [{ productId: fresh.id, qty: 4 }] }))).load
    const r = await api('DELETE', `/products/${fresh.id}`, owner)
    expect(r.status).toBe(400)
    expect(r.body.error.message).toBe('this product is in a van — count the van at the warehouse first')
    // Back and counted: now it can go.
    await ok(api('POST', '/van/mine/back', driver2))
    await ok(api('POST', `/van/loads/${ivetVan.id}/check`, wh, { counts: { [fresh.id]: 4 } }))
    expect((await api('DELETE', `/products/${fresh.id}`, owner)).status).toBe(200)
  })

  test('back at the warehouse: no new load until the van is counted', async () => {
    expect((await ok(api('POST', '/van/mine/back', driver))).load.status).toBe('back')
    expect((await api('POST', '/van/loads', wh, { driverUserId: andreu.user_id, lines: [{ productId: a.id, qty: 1 }] })).body.error.code).toBe('VAN_NOT_COUNTED')
    expect((await api('POST', '/van/mine/back', driver2)).status).toBe(404)
  })

  let checked: Json
  test('the warehouse counts what came back: it goes back into stock and what is short is missing', async () => {
    const before = await stock(a.id)
    expect((await api('POST', `/van/loads/${load.id}/check`, driver, { counts: {} })).status).toBe(403)
    expect((await api('POST', `/van/loads/${load.id}/check`, wh, { counts: { [a.id]: 99 } })).status).toBe(400)
    checked = (await ok(api('POST', `/van/loads/${load.id}/check`, wh, { counts: { [a.id]: 7 } }))).load   // 9 should be there; b: all 4
    expect(checked).toMatchObject({ status: 'checked', in_van: 0, missing: 2, checked_by_name: 'Sergi Domènech' })
    expect(checked.lines.find((l: Json) => l.product_id === b.id)).toMatchObject({ sold: 2, counted: 4, missing: 0 })
    expect((await stock(a.id)).on_hand).toBe(before.on_hand + 7)
    expect(JSON.stringify((await ok(api('GET', '/activity', owner))).activity)).toContain('2 missing')
    expect((await api('POST', `/van/loads/${load.id}/check`, wh, {})).body.error.code).toBe('ALREADY_CHECKED')
    expect(checkIntegrity(ws).filter((p) => p.check === "van.stock" || p.check === "tenancy")).toEqual([])
  })

  test('a sale made before the count still syncs (it takes from what was missing); a new one is refused', async () => {
    const before = new Date(Date.now() - 10 * 60_000)
    await ok(sell({ loadId: load.id, businessId: shop.id, lines: [{ productId: a.id, qty: 1 }], at: before.toISOString() }, 'sale-late'))
    const after = (await ok(api('GET', '/van/loads', wh))).loads.find((l: Json) => l.id === load.id)
    expect(after).toMatchObject({ missing: 1 })
    expect((await sell({ loadId: load.id, businessId: shop.id, lines: [{ productId: a.id, qty: 1 }] })).body.error.code).toBe('VAN_CLOSED')
    expect((await mine()).load).toBeNull()
    expect(checkIntegrity(ws).filter((p) => p.check === "van.stock" || p.check === "tenancy")).toEqual([])
  })

  test('another workspace sees none of it (404) and can\'t load this workspace\'s driver', async () => {
    expect((await ok(api('GET', '/van/loads', other))).loads).toEqual([])
    expect((await api('POST', `/van/loads/${load.id}/check`, other, {})).status).toBe(404)
    expect((await api('POST', '/van/loads', other, { driverUserId: andreu.user_id, lines: [{ productId: a.id, qty: 1 }] })).status).toBe(400)
    expect((await api('GET', `/van/sales/${sale.order.id}/invoice`, other)).status).toBe(404)
  })
})

// VAN_SALES isn't on (features.ts): no van endpoints for anyone, /health tells
// the app to hide Vans and My van, and Roles & permissions doesn't offer it.
describe('van sales switched off', () => {
  let owner: string, wh: string, driver: string
  beforeAll(async () => {
    delete process.env.VAN_SALES
    app = await buildApp({ logger: false })
    ;[owner, wh, driver] = await Promise.all([login('owner@leon.es', 'owner'), login('sergi@leon.es', 'staff'), login('andreu@leon.es', 'staff')])
  })
  afterAll(async () => { await app?.close(); process.env.VAN_SALES = 'on' })

  test('every van endpoint answers 404, and the rest of the app works', async () => {
    expect(JSON.parse((await app.inject({ url: '/health' })).body).features).toEqual({ vanSales: false })
    expect((await api('GET', '/van/mine', driver)).status).toBe(404)
    expect((await api('POST', '/van/sales', driver, { lines: [] })).status).toBe(404)
    expect((await api('GET', '/van/loads', wh)).status).toBe(404)
    expect((await api('POST', '/van/loads', owner, { lines: [] })).status).toBe(404)
    const roles = await ok(api('GET', '/roles', owner))
    expect(roles.permissions.map((p: Json) => p.id)).not.toContain('log.van')
    expect(roles.permissions.map((p: Json) => p.id)).toContain('log.route')
    await ok(api('GET', '/products', wh))
  })
})

describe('van sales: the rest', () => {
  let owner: string, wh: string, driver: string, andreu: Json, shop: Json, plain: Json, free: Json
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, wh, driver] = await Promise.all([login('owner@leon.es', 'owner'), login('sergi@leon.es', 'staff'), login('andreu@leon.es', 'staff')])
    andreu = (await ok(api('GET', '/team', wh))).members.find((m: Json) => m.email === 'andreu@leon.es')
    shop = (await ok(api('GET', '/businesses', owner))).businesses.find((x: Json) => x.name === 'Bar Cremat')
    plain = (await ok(api('POST', '/products', owner, { name: 'Pa kategori', sku: 'PLAIN-1', salePrice: 2, openingStock: 20 }))).product
    free = (await ok(api('POST', '/products', owner, { name: 'Mostër falas', sku: 'FREE-1', salePrice: 0.01, openingStock: 20 }))).product
    db.prepare("UPDATE products SET category = NULL WHERE id = ?").run(plain.id)
    db.prepare('UPDATE products SET sale_price = 0 WHERE id = ?').run(free.id)
  })
  afterAll(async () => { await app?.close(); reseed() })

  test('a load with an empty line in it; a product with no category; nobody named as loader', async () => {
    const load = (await ok(api('POST', '/van/loads', wh, { driverUserId: andreu.user_id, lines: [null, { productId: plain.id, qty: 5 }, { productId: free.id, qty: 5 }] }))).load
    expect(load.lines.find((l: Json) => l.product_id === plain.id)).toMatchObject({ category: null, loaded: 5 })
    db.prepare('UPDATE van_loads SET loaded_by = NULL WHERE id = ?').run(load.id)
    expect((await mine()).load).toMatchObject({ id: load.id, loaded_by_name: null })
  })

  test('a free product sold for cash: all of the cash is the shop\'s credit; the note is kept', async () => {
    const load = (await mine()).load
    const r = await ok(api('POST', '/van/sales', driver, { loadId: load.id, businessId: shop.id, lines: [{ productId: free.id, qty: 1 }], cash: 5, notes: '  Mostër për provë  ' }))
    const o = db.prepare('SELECT notes, total FROM orders WHERE id = ?').get(r.order.apiId ?? r.order.id) as Json
    expect(o).toEqual({ notes: 'Mostër për provë', total: 0 })
    expect(db.prepare("SELECT COUNT(*) c FROM payments WHERE invoice_id = (SELECT id FROM invoices WHERE order_id = ?)").get(r.order.apiId ?? r.order.id)).toEqual({ c: 0 })
    expect(db.prepare("SELECT amount FROM shop_credits WHERE business_id = ? AND kind = 'overpaid' ORDER BY rowid DESC LIMIT 1").get(shop.id)).toEqual({ amount: 5 })
  })

  test('back twice is still back (no second note); a count of 0 puts nothing back', async () => {
    const id = (await ok(api('POST', '/van/mine/back', driver))).load.id
    const notes = () => (db.prepare("SELECT COUNT(*) c FROM activity_log WHERE kind = 'stock.van_back'").get() as { c: number }).c
    const before = notes()
    expect((await ok(api('POST', '/van/mine/back', driver))).load).toMatchObject({ id, status: 'back' })
    expect(notes()).toBe(before)
    const onHand = (await ok(api('GET', `/products/${plain.id}`, owner))).product.on_hand
    const checked = (await ok(api('POST', `/van/loads/${id}/check`, wh, { counts: { [plain.id]: 0 } }))).load
    expect(checked.lines.find((l: Json) => l.product_id === plain.id)).toMatchObject({ counted: 0, missing: 5 })
    expect((await ok(api('GET', `/products/${plain.id}`, owner))).product.on_hand).toBe(onHand)
  })

  const mine = async () => ok(api('GET', '/van/mine', driver))
})
