// standing.test.ts — standing orders: set up, run once per delivery day,
// short stock, shops on hold, and who sees what; products taken off sale or
// removed named as short, an archived shop skipped, the 5-minute log line.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll, vi } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { db } from '../src/db.ts'
import { runStandingOrders } from '../src/routes/standing.ts'

const FIXTURE = fileURLToPath(new URL('./fixture.ts', import.meta.url))
const reseed = () => execFileSync('node', [FIXTURE], { stdio: 'ignore' })
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any
let app: FastifyInstance
async function api(method: NonNullable<InjectOptions['method']>, url: string, tok?: string, body?: unknown): Promise<{ status: number; body: Json }> {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (tok) headers.authorization = `Bearer ${tok}`
  const res = await app.inject({ method, url, headers, payload: body !== undefined ? JSON.stringify(body) : undefined })
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : {} }
}
const login = async (email: string, portal: string) => (await api('POST', '/auth/login', undefined, { email, password: 'demo1234', portal })).body.token as string

// The fixture workspace is in Spain (Europe/Madrid), delivering Mon–Sat with a 16:00 cut-off.
const TUE_10AM = new Date('2026-10-06T08:00:00Z') // → next delivery Wednesday 2026-10-07
const WED_10AM = new Date('2026-10-07T08:00:00Z') // → next delivery Thursday 2026-10-08

describe('standing orders', () => {
  let owner: string, client: string, manager: string, biz: Json, a: Json, b: Json
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, client, manager] = await Promise.all([login('owner@leon.es', 'owner'), login('orders@barcremat.com', 'client'), login('marta@leon.es', 'staff')])
    const ps = (await api('GET', '/products', client)).body.products.filter((p: Json) => p.available > 20)
    ;[a, b] = ps
    biz = (await api('GET', '/businesses', owner)).body.businesses.find((x: Json) => x.name === 'Bar Cremat')
  })
  afterAll(async () => { await app?.close(); reseed() })

  const ordersOf = (soId: string) => db.prepare('SELECT * FROM orders WHERE standing_order_id = ?').all(soId) as Json[]

  test('the server checks every 5 minutes; a run that fails is logged, and the next one still comes', async () => {
    const { scheduleStandingOrders } = await import('../src/routes/standing.ts')
    const every = vi.spyOn(globalThis, 'setInterval')
    const prepare = db.prepare.bind(db)
    const broken = vi.spyOn(db, 'prepare').mockImplementation(((sql: string) => { if (/FROM standing_orders/.test(sql)) throw new Error('database is locked'); return prepare(sql) }) as typeof db.prepare)
    const logs: string[] = []
    try {
      scheduleStandingOrders((m) => logs.push(m))
      expect(logs).toEqual(['standing orders failed: database is locked'])
      expect(every).toHaveBeenCalledWith(expect.any(Function), 5 * 60_000)
    } finally { broken.mockRestore(); every.mockRestore() }
  })

  test('a shop sets one up; it orders once for each matching delivery day', async () => {
    const r = await api('POST', '/standing-orders', client, { days: [3], lines: [{ productId: a.id, qty: 2 }, { productId: b.id, qty: 1 }], notes: 'Si us plau abans de les 10' })
    expect(r.status).toBe(200)
    const so = r.body.standingOrder
    expect(so.days).toEqual([3])
    expect(so.lines.map((l: Json) => l.qty)).toEqual([2, 1])

    const first = runStandingOrders(TUE_10AM).filter((d) => d.standingOrderId === so.id)
    expect(first).toEqual([expect.objectContaining({ deliveryDate: '2026-10-07', status: 'placed' })])
    expect(runStandingOrders(TUE_10AM).filter((d) => d.standingOrderId === so.id)).toEqual([]) // only once
    expect(runStandingOrders(WED_10AM).filter((d) => d.standingOrderId === so.id)).toEqual([]) // Thursday isn't one of its days

    const [o] = ordersOf(so.id)
    expect(o.stage).toBe('pending')
    expect(o.delivery_date).toBe('2026-10-07')
    expect(o.business_id).toBe(biz.id)
    expect(o.notes).toBe('Si us plau abans de les 10')
    // it's an ordinary pending order: the shop can still change it
    expect((await api('PATCH', `/orders/${o.id}`, client, { lines: [{ productId: a.id, qty: 3 }] })).status).toBe(200)
    // and the list shows when it ran
    const list = (await api('GET', '/standing-orders', client)).body.standingOrders
    expect(list.find((x: Json) => x.id === so.id).last_run).toEqual(expect.objectContaining({ delivery_date: '2026-10-07', status: 'placed' }))
  })

  test('short stock places what there is and says what is missing', async () => {
    const so = (await api('POST', '/standing-orders', manager, { businessId: biz.id, days: [4], lines: [{ productId: a.id, qty: 5 }] })).body.standingOrder
    const p = db.prepare('SELECT on_hand, reserved FROM products WHERE id = ?').get(a.id) as Json
    db.prepare('UPDATE products SET on_hand = ? WHERE id = ?').run(p.reserved + 2, a.id)
    const [run] = runStandingOrders(WED_10AM).filter((d) => d.standingOrderId === so.id)
    expect(run.status).toBe('partial')
    const [o] = ordersOf(so.id)
    expect((db.prepare('SELECT qty FROM order_lines WHERE order_id = ?').get(o.id) as Json).qty).toBe(2)
    expect(o.notes).toMatch(/Short: .*\(2\/5\)/)
    db.prepare('UPDATE products SET on_hand = ? WHERE id = ?').run(p.on_hand, a.id)
  })

  test('a shop on hold, or a paused standing order, gets no order', async () => {
    const so = (await api('POST', '/standing-orders', manager, { businessId: biz.id, days: [3], lines: [{ productId: b.id, qty: 1 }] })).body.standingOrder
    db.prepare("UPDATE businesses SET status = 'on_hold' WHERE id = ?").run(biz.id)
    expect(runStandingOrders(TUE_10AM).find((d) => d.standingOrderId === so.id)?.status).toBe('skipped')
    db.prepare("UPDATE businesses SET status = 'active' WHERE id = ?").run(biz.id)

    const paused = (await api('POST', '/standing-orders', client, { days: [6], lines: [{ productId: b.id, qty: 1 }] })).body.standingOrder
    expect((await api('PATCH', `/standing-orders/${paused.id}`, client, { active: false })).body.standingOrder.active).toBe(false)
    expect(runStandingOrders(new Date('2026-10-09T08:00:00Z')).find((d) => d.standingOrderId === paused.id)).toBeUndefined()
  })

  test('the shop changes what it orders each time; an empty list is refused', async () => {
    const so = (await api('POST', '/standing-orders', client, { days: [2], lines: [{ productId: a.id, qty: 1 }] })).body.standingOrder
    const r = await api('PATCH', `/standing-orders/${so.id}`, client, { lines: [{ productId: a.id, qty: 4 }] })
    expect(r.status).toBe(200)
    expect(r.body.standingOrder.lines).toEqual([expect.objectContaining({ productId: a.id, qty: 4 })])
    expect((await api('PATCH', `/standing-orders/${so.id}`, client, { lines: [] })).status).toBe(400)
    expect((await api('DELETE', `/standing-orders/${so.id}`, client)).status).toBe(200)
  })

  test('days must be delivery days; lines must be real products', async () => {
    expect((await api('POST', '/standing-orders', client, { days: [7], lines: [{ productId: a.id, qty: 1 }] })).status).toBe(400)
    expect((await api('POST', '/standing-orders', client, { days: [], lines: [{ productId: a.id, qty: 1 }] })).status).toBe(400)
    expect((await api('POST', '/standing-orders', client, { days: [1], lines: [{ productId: 'nope', qty: 1 }] })).status).toBe(400)
  })

  test('another shop cannot see or change it; a driver cannot create one', async () => {
    const so = (await api('POST', '/standing-orders', client, { days: [1], lines: [{ productId: a.id, qty: 1 }] })).body.standingOrder
    const xamp = (await api('GET', '/businesses', owner)).body.businesses.find((x: Json) => x.name === 'El Xampanyet')
    await api('POST', `/businesses/${xamp.id}/contacts`, owner, { name: 'Rosa', email: 'rosa.standing@xampanyet.cat', password: 'demo1234' })
    const other = await login('rosa.standing@xampanyet.cat', 'client')
    expect((await api('GET', '/standing-orders', other)).body.standingOrders).toEqual([])
    expect((await api('PATCH', `/standing-orders/${so.id}`, other, { active: false })).status).toBe(404)
    expect((await api('DELETE', `/standing-orders/${so.id}`, other)).status).toBe(404)
    const driver = await login('andreu@leon.es', 'staff')
    expect((await api('POST', '/standing-orders', driver, { businessId: biz.id, days: [1], lines: [{ productId: a.id, qty: 1 }] })).status).toBe(403)
    expect((await api('DELETE', `/standing-orders/${so.id}`, client)).status).toBe(200)
  })

  test("another workspace's product can't go into one, and its name and price never show", async () => {
    const other = (await api('POST', '/auth/signup', undefined, { email: `so-${Date.now()}@t.test`, password: 'secret-12', name: 'Ana', company: 'Alpha' })).body.token
    const theirs = (await api('POST', '/products', other, { name: 'Secret Lager', sku: 'SEC-1', salePrice: 77.7, openingStock: 10 })).body.product
    expect(theirs.id).toBeTruthy()
    expect((await api('POST', '/standing-orders', client, { days: [2], lines: [{ productId: theirs.id, qty: 1 }] })).status).toBe(400)
    const so = (await api('POST', '/standing-orders', client, { days: [2], lines: [{ productId: a.id, qty: 1 }] })).body.standingOrder
    for (const tok of [client, manager, owner]) {
      const r = await api('PATCH', `/standing-orders/${so.id}`, tok, { lines: [{ productId: a.id, qty: 2 }, { productId: theirs.id, qty: 1 }] })
      expect(r.status).toBe(404)
      expect(JSON.stringify(r.body)).not.toMatch(/Secret Lager|77\.7|SEC-1/)
    }
    expect(JSON.parse((db.prepare('SELECT lines FROM standing_orders WHERE id = ?').get(so.id) as Json).lines)).toEqual([{ productId: a.id, qty: 1 }])
    // A line saved before this check existed shows as a removed product, in every answer.
    db.prepare('UPDATE standing_orders SET lines = ? WHERE id = ?').run(JSON.stringify([{ productId: theirs.id, qty: 1 }]), so.id)
    const listed = (await api('GET', '/standing-orders', client)).body.standingOrders.find((x: Json) => x.id === so.id)
    const paused = (await api('PATCH', `/standing-orders/${so.id}`, client, { active: false })).body.standingOrder
    for (const shown of [listed, paused]) {
      expect(shown.lines).toEqual([{ productId: theirs.id, qty: 1, sku: null, name: '(removed product)', price: 0 }])
      expect(JSON.stringify(shown)).not.toMatch(/Secret Lager|77\.7/)
    }
    expect((await api('DELETE', `/standing-orders/${so.id}`, client)).status).toBe(200)
  })
  test('a product taken off sale, or removed, is named as short; a shop archived is skipped and says so; a run that places one logs its code', async () => {
    const off = (await api('POST', '/products', owner, { name: 'Lëng sezonal', sku: 'SEZ-1', salePrice: 3, openingStock: 50 })).body.product
    const gone = (await api('POST', '/products', owner, { name: 'Lëng i vjetër', sku: 'OLD-1', salePrice: 3, openingStock: 50 })).body.product
    const so = (await api('POST', '/standing-orders', manager, { businessId: biz.id, days: [5], lines: [{ productId: a.id, qty: 1 }, { productId: off.id, qty: 2 }, { productId: gone.id, qty: 3 }] })).body.standingOrder
    db.prepare('UPDATE products SET active = 0 WHERE id = ?').run(off.id)
    db.prepare("UPDATE products SET deleted_at = datetime('now') WHERE id = ?").run(gone.id)
    const THU_10AM = new Date('2026-10-08T08:00:00Z')      // → next delivery Friday
    const { scheduleStandingOrders } = await import('../src/routes/standing.ts')
    const every = vi.spyOn(globalThis, 'setInterval').mockReturnValue({ unref() {} } as never)
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(THU_10AM)
    const logs: string[] = []
    try { scheduleStandingOrders((m) => logs.push(m)) } finally { vi.useRealTimers(); every.mockRestore() }
    const mine = logs.find((m) => m.startsWith(`standing order ${so.id}`))!
    expect(mine).toMatch(/→ partial for 2026-10-09 \(\S+\)$/)
    const [o] = ordersOf(so.id)
    expect(o.notes).toContain('Lëng sezonal (0/2)')
    expect(o.notes).toContain('a removed product (0/3)')

    const later = (await api('POST', '/standing-orders', manager, { businessId: biz.id, days: [6], lines: [{ productId: a.id, qty: 1 }] })).body.standingOrder
    db.prepare("UPDATE businesses SET status = 'archived' WHERE id = ?").run(biz.id)
    try {
      expect(runStandingOrders(new Date('2026-10-09T08:00:00Z')).find((d) => d.standingOrderId === later.id)?.status).toBe('skipped')
      const note = db.prepare("SELECT message FROM activity_log WHERE kind = 'standing.skipped' ORDER BY rowid DESC LIMIT 1").get() as { message: string }
      expect(note.message).toMatch(/the shop is archived$/)
    } finally { db.prepare("UPDATE businesses SET status = 'active' WHERE id = ?").run(biz.id) }
  })
})
