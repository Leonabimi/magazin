// delivery.test.ts — delivery days, the order cut-off and the minimum order:
// the date calculation itself, and how POST /orders and PATCH /workspace use it.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { deliveryDates, parseDays } from '../src/delivery.ts'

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

describe('deliveryDates', () => {
  const tz = 'Europe/Belgrade'
  const weekdays = { days: [1, 2, 3, 4, 5], cutoff: '16:00' }

  test('before the cut-off, the next delivery day is tomorrow', () => {
    // Tuesday 2026-10-06 10:00 in Prishtinë (08:00 UTC)
    expect(deliveryDates(weekdays, new Date('2026-10-06T08:00:00Z'), tz, 3)).toEqual(['2026-10-07', '2026-10-08', '2026-10-09'])
  })

  test('after the cut-off, it skips a day', () => {
    // Tuesday 17:30 local
    expect(deliveryDates(weekdays, new Date('2026-10-06T15:30:00Z'), tz, 2)).toEqual(['2026-10-08', '2026-10-09'])
  })

  test('skips days the distributor does not deliver', () => {
    // Friday 2026-10-09 09:00 local → Saturday and Sunday are off
    expect(deliveryDates(weekdays, new Date('2026-10-09T07:00:00Z'), tz, 2)).toEqual(['2026-10-12', '2026-10-13'])
  })

  test('the cut-off is read in the workspace time zone, not the server one', () => {
    // 22:30 UTC Tuesday is already 00:30 Wednesday in Prishtinë (summer time)
    expect(deliveryDates(weekdays, new Date('2026-10-06T22:30:00Z'), tz, 1)).toEqual(['2026-10-08'])
  })

  test('parseDays tolerates junk and treats empty as every day', () => {
    expect(parseDays('5,1,x,9,1')).toEqual([1, 5])
    expect(parseDays('')).toEqual([1, 2, 3, 4, 5, 6, 7])
  })
})

describe('delivery schedule in the API', () => {
  let owner: string, client: string, manager: string
  let product: Json
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, client, manager] = await Promise.all([
      login('owner@leon.es', 'owner'), login('orders@barcremat.com', 'client'), login('marta@leon.es', 'staff')])
    product = (await api('GET', '/products', client)).body.products.find((p: Json) => p.available > 10)
  })
  afterAll(async () => { await app?.close(); reseed() })

  test('GET /workspace lists the schedule and the next delivery dates', async () => {
    const { body } = await api('GET', '/workspace', client)
    expect(body.workspace.deliveryDays).toEqual([1, 2, 3, 4, 5, 6])
    expect(body.workspace.orderCutoff).toBe('16:00')
    expect(body.workspace.deliveryDates).toHaveLength(6)
  })

  test('an order gets the first delivery date unless one is chosen', async () => {
    const ws = (await api('GET', '/workspace', client)).body.workspace
    const placed = await api('POST', '/orders', client, { lines: [{ productId: product.id, qty: 1 }] })
    expect(placed.status).toBe(200)
    expect(placed.body.order.delivery_date).toBe(ws.deliveryDates[0])
    const chosen = await api('POST', '/orders', client, { lines: [{ productId: product.id, qty: 1 }], deliveryDate: ws.deliveryDates[2] })
    expect(chosen.body.order.delivery_date).toBe(ws.deliveryDates[2])
  })

  test('a shop cannot pick a day outside the schedule; staff can promise any future day', async () => {
    const sunday = (await api('GET', '/workspace', client)).body.workspace.deliveryDates
      .map((d: string) => new Date(d + 'T12:00:00Z')).map((d: Date) => { d.setUTCDate(d.getUTCDate() + ((7 - d.getUTCDay()) % 7)); return d.toISOString().slice(0, 10) })[0]
    const shop = await api('POST', '/orders', client, { lines: [{ productId: product.id, qty: 1 }], deliveryDate: sunday })
    expect(shop.status).toBe(422)
    expect(shop.body.error.code).toBe('DELIVERY_DATE')
    const biz = (await api('GET', '/businesses', owner)).body.businesses[0]
    const staff = await api('POST', '/orders', manager, { businessId: biz.id, lines: [{ productId: product.id, qty: 1 }], deliveryDate: sunday, channel: 'Phone' })
    expect(staff.status).toBe(200)
    expect(staff.body.order.delivery_date).toBe(sunday)
    const past = await api('POST', '/orders', manager, { businessId: biz.id, lines: [{ productId: product.id, qty: 1 }], deliveryDate: '2020-01-01' })
    expect(past.status).toBe(422)
  })

  test('the minimum order stops small shop orders, not staff ones', async () => {
    const set = await api('PATCH', '/workspace', owner, { minOrder: 100000 })
    expect(set.body.workspace.minOrder).toBe(100000)
    const shop = await api('POST', '/orders', client, { lines: [{ productId: product.id, qty: 1 }] })
    expect(shop.status).toBe(422)
    expect(shop.body.error.code).toBe('BELOW_MINIMUM')
    const biz = (await api('GET', '/businesses', owner)).body.businesses[0]
    expect((await api('POST', '/orders', manager, { businessId: biz.id, lines: [{ productId: product.id, qty: 1 }] })).status).toBe(200)
    await api('PATCH', '/workspace', owner, { minOrder: 0 })
  })

  test('PATCH /workspace validates the schedule', async () => {
    expect((await api('PATCH', '/workspace', owner, { deliveryDays: [] })).status).toBe(400)
    expect((await api('PATCH', '/workspace', owner, { deliveryDays: 'Mon-Fri' })).body.error.message).toBe('pick at least one delivery day')
    // An IBAN of the wrong shape (too short, or not starting with a country) is refused before its checksum.
    for (const iban of ['XK05', '1234 5678 9012 3456', 'KX05 1212 0123 4567 8906']) expect((await api('PATCH', '/workspace', owner, { iban })).status).toBe(400)
    expect((await api('PATCH', '/workspace', owner, { orderCutoff: '25:00' })).status).toBe(400)
    expect((await api('PATCH', '/workspace', owner, { minOrder: -5 })).status).toBe(400)
    const ok = await api('PATCH', '/workspace', owner, { deliveryDays: [5, 1, 3], orderCutoff: '14:30' })
    expect(ok.body.workspace.deliveryDays).toEqual([1, 3, 5])
    expect(ok.body.workspace.orderCutoff).toBe('14:30')
    expect((await api('PATCH', '/workspace', client, { minOrder: 0 })).status).toBe(403)
  })
})
