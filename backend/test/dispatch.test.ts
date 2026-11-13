// dispatch.test.ts — a picked order gets its driver by itself: the driver of the
// shop's zone (city), else the one with the fewest open deliveries; only the Owner
// sets zones or changes the driver.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, test, expect, beforeAll, afterAll } from 'vitest'
import type { FastifyInstance, InjectOptions } from 'fastify'
import { buildApp } from '../src/app.ts'
import { db } from '../src/db.ts'
import { cleanZones, parseZones, zoneKey } from '../src/dispatch.ts'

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

describe('zones', () => {
  test('a zone is the city, whatever the accents, case or spacing', () => {
    expect(zoneKey(' Fushë  Kosovë ')).toBe(zoneKey('fushe kosove'))
    expect(zoneKey('Prishtinë')).not.toBe(zoneKey('Prizren'))
  })
  test('zones read back from the database: a list of names; anything else is no zone', () => {
    expect(parseZones('["Prishtinë"," ",3,"Pejë"]')).toEqual(['Prishtinë', 'Pejë'])
    expect(parseZones('{"city":"Prishtinë"}')).toEqual([])
    expect(parseZones('Prishtinë, Pejë')).toEqual([])      // not JSON
    expect(parseZones(null)).toEqual([])
  })
  test('cleanZones keeps one of each, trimmed', () => {
    expect(cleanZones(['Prishtinë', ' prishtine ', '', 'Pejë'])).toEqual(['Prishtinë', 'Pejë'])
    expect(cleanZones('Gjilan, Ferizaj')).toEqual(['Gjilan', 'Ferizaj'])
    expect(cleanZones(Array.from({ length: 60 }, (_, i) => `City ${i}`))).toHaveLength(50)
    expect(cleanZones([null, '  ', 'Pejë'])).toEqual(['Pejë'])
    expect(cleanZones(null)).toEqual([])
  })
})

describe('a picked order gets a driver', () => {
  let owner: string, manager: string, finance: string, wh: string, driver: string
  let team: Json[], products: Json[], businesses: Json[]
  const member = (email: string) => team.find((m) => m.email === email)
  const openOf = (userId: string) => (db.prepare("SELECT COUNT(*) c FROM orders WHERE driver_user_id = ? AND stage = 'delivery'").get(userId) as { c: number }).c

  // Place, approve, invoice and pick one order for this shop; the picked order back.
  async function pickFor(biz: Json) {
    const prod = products.slice().sort((x, y) => y.available - x.available)[0]
    const o = (await api('POST', '/orders', owner, { businessId: biz.id, lines: [{ productId: prod.id, qty: 1 }] })).body.order
    expect((await api('POST', `/orders/${o.id}/approve`, manager)).status).toBe(200)
    expect((await api('POST', `/orders/${o.id}/invoice`, finance)).status).toBe(200)
    const picked = await api('POST', `/orders/${o.id}/pick`, wh)
    expect(picked.status).toBe(200)
    return picked.body.order
  }

  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, manager, finance, wh, driver] = await Promise.all([
      login('owner@leon.es', 'owner'), login('marta@leon.es', 'staff'), login('nuria@leon.es', 'staff'),
      login('sergi@leon.es', 'staff'), login('andreu@leon.es', 'staff')])
    team = (await api('GET', '/team', owner)).body.members
    products = (await api('GET', '/products', owner)).body.products
    businesses = (await api('GET', '/businesses', owner)).body.businesses
  })
  afterAll(async () => { await app.close() })

  test('the driver of the shop\'s zone gets it', async () => {
    const ivet = member('ivet@leon.es')
    const sitges = businesses.find((b) => b.city === 'Sitges')
    const set = await api('PATCH', `/team/${ivet.id}`, owner, { zones: ['sitges'] })
    expect(set.status).toBe(200)
    expect(set.body.member.zones).toEqual(['sitges'])
    const o = await pickFor(sitges)
    expect(o.driver_name).toBe('Ivet Soler')
    const ev = db.prepare("SELECT payload FROM order_events WHERE order_id = ? AND kind = 'driver_assigned'").get(o.id) as { payload: string }
    expect(JSON.parse(ev.payload)).toMatchObject({ driver: 'Ivet Soler', auto: true, reason: 'zone' })
  })

  test('with two drivers in the zone, the less busy one gets it', async () => {
    const marc = member('marc@leon.es'), ivet = member('ivet@leon.es')
    await api('PATCH', `/team/${marc.id}`, owner, { zones: ['Sitges'] })
    const expected = [marc, ivet].map((d) => ({ name: d.name as string, open: openOf(d.user_id) }))
      .sort((a, b) => a.open - b.open || a.name.localeCompare(b.name))[0].name
    const o = await pickFor(businesses.find((b) => b.city === 'Sitges'))
    expect(o.driver_name).toBe(expected)
  })

  test('with no driver for the city, the driver with the fewest open deliveries gets it', async () => {
    const drivers = team.filter((m) => m.role_key === 'driver' && m.status === 'active')
    const least = drivers.map((d) => ({ name: d.name as string, open: openOf(d.user_id) }))
      .sort((a, b) => a.open - b.open || a.name.localeCompare(b.name))[0]
    const o = await pickFor(businesses.find((b) => b.city === 'Mataró'))
    expect(o.driver_name).toBe(least.name)
    const ev = db.prepare("SELECT payload FROM order_events WHERE order_id = ? AND kind = 'driver_assigned'").get(o.id) as { payload: string }
    expect(JSON.parse(ev.payload).reason).toBe('least_busy')
  })

  test('a disabled driver is never chosen', async () => {
    const ivet = member('ivet@leon.es'), marc = member('marc@leon.es')
    await api('PATCH', `/team/${marc.id}`, owner, { zones: [] })
    expect((await api('PATCH', `/team/${ivet.id}`, owner, { status: 'disabled' })).status).toBe(200)
    const o = await pickFor(businesses.find((b) => b.city === 'Sitges'))
    expect(o.driver_name).not.toBe('Ivet Soler')
    await api('PATCH', `/team/${ivet.id}`, owner, { status: 'active' })
  })

  test('only the Owner sets zones, and only on a driver', async () => {
    const marc = member('marc@leon.es')
    expect((await api('PATCH', `/team/${marc.id}`, manager, { zones: ['Sitges'] })).status).toBe(403)
    expect((await api('PATCH', `/team/${member('nuria@leon.es').id}`, owner, { zones: ['Sitges'] })).status).toBe(400)
  })

  test('only the Owner changes the driver; the change is on the order\'s history', async () => {
    const o = await pickFor(businesses.find((b) => b.city === 'Badalona'))
    const other = team.find((m) => m.role_key === 'driver' && m.name !== o.driver_name)
    for (const tok of [manager, driver]) {
      expect((await api('POST', `/orders/${o.id}/assign-driver`, tok, { driverUserId: other.user_id })).status).toBe(403)
    }
    const moved = await api('POST', `/orders/${o.id}/assign-driver`, owner, { driverUserId: other.user_id })
    expect(moved.status).toBe(200)
    expect(moved.body.order.driver_name).toBe(other.name)
    const evs = db.prepare("SELECT payload FROM order_events WHERE order_id = ? AND kind = 'driver_assigned' ORDER BY rowid").all(o.id) as { payload: string }[]
    expect(JSON.parse(evs[evs.length - 1].payload)).toEqual({ driver: other.name, from: o.driver_name })
    // The same driver again changes nothing and adds nothing to the history.
    expect((await api('POST', `/orders/${o.id}/assign-driver`, owner, { driverUserId: other.user_id })).status).toBe(200)
    expect((db.prepare("SELECT COUNT(*) c FROM order_events WHERE order_id = ? AND kind = 'driver_assigned'").get(o.id) as { c: number }).c).toBe(evs.length)
  })

  test('a driver is given only to an order that has been picked', async () => {
    const biz = businesses[0]
    const prod = products.slice().sort((x, y) => y.available - x.available)[0]
    const o = (await api('POST', '/orders', owner, { businessId: biz.id, lines: [{ productId: prod.id, qty: 1 }] })).body.order
    const r = await api('POST', `/orders/${o.id}/assign-driver`, owner, { driverUserId: member('andreu@leon.es').user_id })
    expect(r.status).toBe(422)
    expect(r.body.error.code).toBe('WRONG_STAGE')
    expect((await api('POST', `/orders/${o.id}/cancel`, owner, { reason: 'test' })).status).toBe(200)
  })

  test("another workspace's Owner can't touch the order or the driver (404)", async () => {
    const other = (await api('POST', '/auth/signup', undefined, { email: `z-${Date.now()}@zones.test`, password: 'secret-12', name: 'Zana', company: 'Zona Pije' })).body.token
    const o = (await api('GET', '/orders', owner)).body.orders.find((x: Json) => x.stage === 'delivery')
    expect((await api('POST', `/orders/${o.id}/assign-driver`, other, { driverUserId: o.driver_user_id })).status).toBe(404)
    expect((await api('PATCH', `/team/${member('marc@leon.es').id}`, other, { zones: ['Sitges'] })).status).toBe(404)
  })
})

describe('a driver invited with a delivery zone', () => {
  let owner: string, manager: string, finance: string, wh: string
  beforeAll(async () => {
    reseed(); app = await buildApp({ logger: false })
    ;[owner, manager, finance, wh] = await Promise.all([
      login('owner@leon.es', 'owner'), login('marta@leon.es', 'staff'), login('nuria@leon.es', 'staff'), login('sergi@leon.es', 'staff')])
  })
  afterAll(async () => { await app.close(); reseed() })

  test('gets the picked orders of shops in that city from the start', async () => {
    const r = await api('POST', '/team', owner, { name: 'Pol Vidal', email: 'pol@leon.es', roleKey: 'driver', password: 'pol-pass-123', zones: ['mataró ', 'Mataró'] })
    expect(r.status).toBe(200)
    expect(r.body.member.zones).toEqual(['mataró'])
    const shop = (await api('GET', '/businesses', owner)).body.businesses.find((b: Json) => b.city === 'Mataró')
    const prod = (await api('GET', '/products', owner)).body.products.sort((x: Json, y: Json) => y.available - x.available)[0]
    const o = (await api('POST', '/orders', owner, { businessId: shop.id, lines: [{ productId: prod.id, qty: 1 }] })).body.order
    await api('POST', `/orders/${o.id}/approve`, manager)
    await api('POST', `/orders/${o.id}/invoice`, finance)
    expect((await api('POST', `/orders/${o.id}/pick`, wh)).body.order.driver_name).toBe('Pol Vidal')
  })

  test('only the Owner gives zones with an invite, and only to a driver', async () => {
    expect((await api('POST', '/team', manager, { name: 'Jan', email: 'jan@leon.es', roleKey: 'driver', password: 'jan-pass-123', zones: ['Sitges'] })).status).toBe(403)
    expect((await api('POST', '/team', owner, { name: 'Jan', email: 'jan@leon.es', roleKey: 'warehouse', password: 'jan-pass-123', zones: ['Sitges'] })).status).toBe(400)
    expect((await api('GET', '/team', owner)).body.members.some((m: Json) => m.email === 'jan@leon.es')).toBe(false)
  })
})
