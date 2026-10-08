// cash.test.ts — a driver who collects cash at the door records it with the
// delivery; it becomes a cash payment on that order's invoice.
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

describe('cash collected on delivery', () => {
  let client: string, manager: string, finance: string, wh: string, driver: string
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[client, manager, finance, wh, driver] = await Promise.all([
      login('orders@barcremat.com', 'client'), login('marta@leon.es', 'staff'), login('nuria@leon.es', 'staff'),
      login('sergi@leon.es', 'staff'), login('andreu@leon.es', 'staff')])
  })
  afterAll(async () => { await app?.close(); reseed() })

  async function pickedOrder() {
    const p = (await api('GET', '/products', client)).body.products.find((x: Json) => x.available > 5)
    const id = (await api('POST', '/orders', client, { lines: [{ productId: p.id, qty: 2 }] })).body.order.id
    await api('POST', `/orders/${id}/approve`, manager)
    await api('POST', `/orders/${id}/invoice`, finance)
    await api('POST', `/orders/${id}/pick`, wh)
    return id
  }
  const invoiceOf = (orderId: string) => db.prepare('SELECT * FROM invoices WHERE order_id = ?').get(orderId) as Json

  test('full cash pays the invoice, as a cash payment by the driver', async () => {
    const id = await pickedOrder()
    const total = invoiceOf(id).total
    expect((await api('POST', `/orders/${id}/deliver`, driver, { signedByName: 'Joan', cashCollected: total })).status).toBe(200)
    const inv = invoiceOf(id)
    expect(inv.status).toBe('paid')
    const pay = db.prepare('SELECT method, amount, reference FROM payments WHERE invoice_id = ?').get(inv.id) as Json
    expect(pay.method).toBe('cash')
    expect(pay.amount).toBe(total)
    expect(pay.reference).toMatch(/· delivery$/)
  })

  test('partial cash leaves the rest open; more than the balance is capped', async () => {
    const a = await pickedOrder()
    await api('POST', `/orders/${a}/deliver`, driver, { cashCollected: 1 })
    expect(invoiceOf(a).amount_paid).toBe(1)
    expect(invoiceOf(a).status).toBe('open')
    const b = await pickedOrder()
    await api('POST', `/orders/${b}/deliver`, driver, { cashCollected: 99999 })
    expect(invoiceOf(b).amount_paid).toBe(invoiceOf(b).total)
  })

  test('no cash, no payment', async () => {
    const id = await pickedOrder()
    await api('POST', `/orders/${id}/deliver`, driver, { signedByName: 'Joan' })
    expect(invoiceOf(id).amount_paid).toBe(0)
  })
})
