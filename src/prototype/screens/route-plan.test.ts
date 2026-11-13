// route-plan.test.ts — delivery stops, the depot town, route order and the
// Google Maps hand-off. The road router (OSRM) is faked; without it the plan
// falls back to straight-line estimates.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { depotCity, fmtDuration, googleMapsStopUrl, googleMapsUrl, groupStops, orderStop, planRoute } from './route-plan.ts'
import { mzApp } from '../runtime.ts'

afterEach(() => { vi.unstubAllGlobals(); mzApp.current = null })

describe('stops', () => {
  test('one stop per shop, listing every order delivered there', () => {
    const g = groupStops([
      { id: 'O1', name: 'Liria', city: 'Prishtinë', seed: 'b1' },
      { id: 'O2', name: 'Sheshi', city: 'Prishtinë', seed: 'b2' },
      { id: 'O3', name: 'Liria', city: 'Prishtinë', seed: 'b1' },
    ])
    expect(g.map((s) => [s.seed, s.ids])).toEqual([['b1', ['O1', 'O3']], ['b2', ['O2']]])
  })
  test('orderStop takes the street address from the business', () => {
    const s = orderStop({ id: 'O1', clientId: 'b1', client: { name: 'Liria', city: 'Prishtinë' } }, [{ id: 'b1', name: 'Liria', address: ' Rr. Agim Ramadani 15 ' }])
    expect(s).toEqual({ id: 'O1', name: 'Liria', city: 'Prishtinë', seed: 'b1', address: 'Rr. Agim Ramadani 15' })
    expect(orderStop({ id: 'O2', client: { name: 'X', city: 'Pejë' } }).address).toBeUndefined()
  })
})

describe('depotCity', () => {
  test("the town in the company's address wins", () => {
    mzApp.current = { user: { companyAddress: 'Rr. Lidhja e Prizrenit 12, 10000 Prishtinë' } } as never
    expect(depotCity(['Pejë', 'Pejë'])).toBe('Prishtinë')
  })
  test('else the town most clients are in, else Prishtinë', () => {
    expect(depotCity(['Pejë', 'Prizren', 'Pejë'])).toBe('Pejë')
    expect(depotCity([])).toBe('Prishtinë')
  })
})

describe('planRoute', () => {
  const stops = [
    { id: 'far', name: 'Te Ura', city: 'Prizren', seed: 'b3' },
    { id: 'near', name: 'Lisi', city: 'Fushë Kosovë', seed: 'b10' },
    { id: 'mid', name: 'Diamond', city: 'Ferizaj', seed: 'b7' },
  ]
  test('visits the nearest stop first and uses the road router when it answers', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => ({ code: 'Ok', routes: [{ distance: 150_000, duration: 7200, geometry: { coordinates: [[21.1, 42.6], [20.7, 42.2]] } }] }) })))
    const r = await planRoute(stops, 'Prishtinë')
    expect(r!.stops.map((s) => s.id)).toEqual(['near', 'mid', 'far'])
    expect(r!.road).toBe(true)
    expect(r!.km).toBe(150)
    expect(r!.minutes).toBe(120 + 3 * 8) // driving + 8 min per stop
    expect(r!.path).toEqual([[42.6, 21.1], [42.2, 20.7]])
  })
  test('offline: straight-line estimate, still in nearest-first order', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    const r = await planRoute(stops, 'Prishtinë')
    expect(r!.road).toBe(false)
    expect(r!.stops.map((s) => s.id)).toEqual(['near', 'mid', 'far'])
    expect(r!.km).toBeGreaterThan(50)
  })
  test('a town the geocoder can not be reached for is not on the map, and is not asked for again', async () => {
    const fetch = vi.fn(async () => { throw new Error('offline') })
    vi.stubGlobal('fetch', fetch)
    expect(await planRoute(stops, 'Shtërpcë e Epërme')).toBeNull()
    const asked = fetch.mock.calls.length
    expect(await planRoute(stops, 'Shtërpcë e Epërme')).toBeNull()
    expect(fetch.mock.calls.filter((c) => String(c[0]).includes('nominatim'))).toHaveLength(asked)
  })
  test('an unknown depot town that the geocoder cannot find gives no route', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ json: async () => [] })))
    expect(await planRoute(stops, 'Atlantis')).toBeNull()
  })
})

describe('hand-off', () => {
  test('fmtDuration', () => {
    expect(fmtDuration(0.5)).toBe('<1 min')
    expect(fmtDuration(42)).toBe('42 min')
    expect(fmtDuration(135)).toBe('2 h 15 min')
  })
  test('Google Maps links go to the street address when known, else the pin', () => {
    expect(googleMapsStopUrl({ at: [42.66, 21.16], address: 'Rr. Agim Ramadani 15', city: 'Prishtinë' }))
      .toBe('https://www.google.com/maps/dir/?api=1&destination=Rr.%20Agim%20Ramadani%2015%2C%20Prishtin%C3%AB&travelmode=driving')
    expect(googleMapsStopUrl({ at: [42.123456, 21.5] })).toContain('destination=42.12346%2C21.50000')
    const url = googleMapsUrl({ depot: [42.66, 21.16], stops: [{ id: 'a', name: 'A', city: 'Pejë', seed: 'a', at: [42.65, 20.29] }], path: [], km: 1, minutes: 1, road: false })
    expect(url).toContain('destination=42.66000%2C21.16000')
    expect(url).toContain('waypoints=42.65000%2C20.29000')
  })
})
