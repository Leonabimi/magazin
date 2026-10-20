// workspace-day.test.ts — "today" is the workspace's day (Kosovo time), not UTC.
// From midnight to 02:00 in summer (01:00 in winter) the UTC day is still
// yesterday, so an invoice due yesterday must already show as overdue, and a
// delivery at 00:30 on the day after the promised one is late.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll, vi } from 'vitest'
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
const ok = async (p: Promise<{ status: number; body: Json }>) => { const r = await p; expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body }

// 20 October 2026, 00:30 in Prishtina (CEST, UTC+2); still the 19th in UTC.
const AFTER_MIDNIGHT = new Date('2026-10-19T22:30:00Z')
// 19 October 2026, 14:00 in Prishtina.
const AFTERNOON = new Date('2026-10-19T12:00:00Z')

beforeAll(async () => {
  reseed()
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(AFTER_MIDNIGHT)
  app = await buildApp({ logger: false })
})
afterAll(async () => { vi.useRealTimers(); await app?.close(); reseed() })

describe("the workspace's day after midnight", () => {
  let owner: string, order: Json, inv: Json
  beforeAll(async () => {
    owner = (await ok(api('POST', '/auth/signup', undefined, { email: `day-${Date.now()}@t.test`, password: 'owner-pass-1', name: 'Agron', company: `Day ${Date.now()}` }))).token
    const shop = (await ok(api('POST', '/businesses', owner, { name: 'Market Liria' }))).business
    const beer = (await ok(api('POST', '/products', owner, { name: 'Birra Peja', sku: 'BIR-001', salePrice: 14.4, vatRate: 18, openingStock: 50 }))).product
    order = (await ok(api('POST', '/orders', owner, { businessId: shop.id, lines: [{ productId: beer.id, qty: 1 }] }))).order
    await ok(api('POST', `/orders/${order.id}/approve`, owner))
    inv = (await ok(api('POST', `/orders/${order.id}/invoice`, owner))).invoice
    db.prepare("UPDATE invoices SET due_date = '2026-10-19' WHERE id = ?").run(inv.id)
  })

  test('an invoice due yesterday (Kosovo time) is overdue at 00:30, while UTC still says the 19th', async () => {
    const list = (await ok(api('GET', '/invoices', owner))).invoices
    expect(list.find((i: Json) => i.id === inv.id)).toMatchObject({ due_date: '2026-10-19', overdue: true })
    expect((await ok(api('GET', `/invoices/${inv.id}`, owner))).invoice.overdue).toBe(true)
  })

  test('on its due day, in the afternoon, it is not overdue yet', async () => {
    vi.setSystemTime(AFTERNOON)
    try {
      expect((await ok(api('GET', `/invoices/${inv.id}`, owner))).invoice.overdue).toBe(false)
    } finally { vi.setSystemTime(AFTER_MIDNIGHT) }
  })

  test('a delivery at 00:30 on the day after the promised one is late', async () => {
    await ok(api('POST', `/orders/${order.id}/pick`, owner))
    db.prepare("UPDATE orders SET delivery_date = '2026-10-19' WHERE id = ?").run(order.id)
    await ok(api('POST', `/orders/${order.id}/deliver`, owner, { signedByName: 'Arta', deliveredAt: AFTER_MIDNIGHT.toISOString() }))
    expect((await ok(api('GET', '/analytics/dashboard', owner))).on_time_delivery).toBe(0)
  })

  test("another workspace's owner can't read the invoice (404)", async () => {
    const other = (await ok(api('POST', '/auth/login', undefined, { email: 'owner@leon.es', password: 'demo1234', portal: 'owner' }))).token
    expect((await api('GET', `/invoices/${inv.id}`, other)).status).toBe(404)
  })
})
