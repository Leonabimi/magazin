// small-edges.test.ts — the smaller endpoints with input they refuse: an empties
// history with no shop, a count for an unknown shop, of something that isn't a
// number, or that changes nothing; a fixed shop price of nothing; a promotion
// with a date that isn't one; and the driver handing the same day's cash over
// twice (the second replaces the first).
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { db } from '../src/db.ts'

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

describe('smaller endpoints with input they refuse', () => {
  let owner: string, wh: string, driver: string, finance: string, shop: Json, product: Json
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, wh, driver, finance] = await Promise.all([login('owner@leon.es', 'owner'), login('sergi@leon.es', 'staff'), login('andreu@leon.es', 'staff'), login('nuria@leon.es', 'staff')])
    shop = (await api('GET', '/businesses', owner)).body.businesses.find((b: Json) => b.name === 'Bar Cremat')
    product = (await api('GET', '/products', owner)).body.products.find((p: Json) => p.active && p.available > 10)
  })
  afterAll(async () => { await app?.close(); reseed() })

  test('empties: a history with no shop, a count for an unknown shop, of text, or of what is already there', async () => {
    expect((await api('GET', '/empties/history', wh)).body.error.message).toBe('businessId is required')
    const crate = (await api('PATCH', `/products/${product.id}`, owner, { returnable: true, deposit: 2 })).body.product
    expect((await api('POST', '/empties/adjust', wh, { businessId: 'nope', productId: crate.id, count: 3 })).status).toBe(404)
    expect((await api('POST', '/empties/adjust', wh, { businessId: shop.id, productId: crate.id, qty: 'many' })).body.error.message).toBe('enter a whole number')
    expect((await api('POST', '/empties/adjust', wh, { businessId: shop.id, productId: crate.id, count: 4 })).status).toBe(200)
    expect((await api('POST', '/empties/adjust', wh, { businessId: shop.id, productId: crate.id, count: 4 })).body.error.message).toBe('no change')
  })

  test('a fixed shop price of nothing; a promotion whose start is not a date', async () => {
    expect((await api('POST', '/shop-prices', owner, { businessId: shop.id, productId: product.id, kind: 'price', value: 0 })).body.error.message).toBe('the price must be more than 0')
    expect((await api('POST', '/promotions', owner, { name: 'Bad date', productId: product.id, minQty: 2, discountPct: 5, startsOn: '1 Nov' })).body.error.message).toBe('startsOn must be YYYY-MM-DD')
  })

  test('the driver hands the same day over twice: the second replaces the first', async () => {
    // A delivery today with €5 at the door.
    const [manager, client] = await Promise.all([login('marta@leon.es', 'staff'), login('orders@barcremat.com', 'client')])
    const o = (await api('POST', '/orders', client, { lines: [{ productId: product.id, qty: 1 }] })).body.order
    for (const [tok, step] of [[manager, 'approve'], [finance, 'invoice'], [wh, 'pick']] as const) expect((await api('POST', `/orders/${o.id}/${step}`, tok)).status).toBe(200)
    const andreu = (await api('GET', '/team', owner)).body.members.find((m: Json) => m.email === 'andreu@leon.es')
    await api('POST', `/orders/${o.id}/assign-driver`, owner, { driverUserId: andreu.user_id })
    expect((await api('POST', `/orders/${o.id}/deliver`, driver, { signedByName: 'Besnik', cashCollected: 5 })).status).toBe(200)
    const on = (await api('GET', '/cash/mine', driver)).body.day
    expect((await api('POST', '/cash/mine/handover', driver, { day: on })).status).toBe(200)
    expect((await api('POST', '/cash/mine/handover', driver, { day: on })).status).toBe(200)
    expect(db.prepare('SELECT COUNT(*) AS n FROM cash_handovers WHERE day = ? AND driver_user_id = ?').get(on, andreu.user_id)).toEqual({ n: 1 })
  })
})
