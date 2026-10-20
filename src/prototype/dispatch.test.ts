// dispatch.test.ts — the zone driver first, else the least busy, as the server decides.
import { describe, expect, test } from 'vitest'
import { chooseDriver, drivesTo, planDispatch, zoneKey } from './dispatch.ts'

const arben = { name: 'Arben', zones: ['Prishtinë', 'Fushë Kosovë'] }
const besnik = { name: 'Besnik', zones: ['Prizren'] }
const drita = { name: 'Drita', zones: [] }
const drivers = [arben, besnik, drita]

describe('zones', () => {
  test('a city matches whatever the accents, case or spacing', () => {
    expect(zoneKey(' Fushë  Kosovë ')).toBe('fushe kosove')
    expect(drivesTo(arben, 'prishtine')).toBe(true)
    expect(drivesTo(arben, 'Prizren')).toBe(false)
    expect(drivesTo(arben, '')).toBe(false)
  })
})

describe('chooseDriver', () => {
  test('the zone driver, even when busier', () => {
    const open = (d: { name: string }) => (d.name === 'Arben' ? 9 : 0)
    expect(chooseDriver(drivers, 'Prishtinë', open)?.name).toBe('Arben')
  })
  test('two in the zone: the less busy', () => {
    const both = [arben, { name: 'Ardit', zones: ['Prishtinë'] }]
    expect(chooseDriver(both, 'Prishtinë', (d) => (d.name === 'Arben' ? 3 : 1))?.name).toBe('Ardit')
  })
  test('nobody drives the city: the fewest open deliveries, a tie by name', () => {
    expect(chooseDriver(drivers, 'Pejë', (d) => (d.name === 'Drita' ? 0 : 2))?.name).toBe('Drita')
    expect(chooseDriver(drivers, 'Pejë', () => 1)?.name).toBe('Arben')
  })
  test('no drivers: nobody', () => {
    expect(chooseDriver([], 'Pejë', () => 0)).toBeNull()
  })
})

describe('planDispatch', () => {
  test('spreads orders outside every zone over the drivers', () => {
    const orders = ['Pejë', 'Gjakovë', 'Ferizaj'].map((city) => ({ client: { city } }))
    expect(planDispatch(orders, drivers, () => 0).map(([, d]) => d.name)).toEqual(['Arben', 'Besnik', 'Drita'])
  })
  test('keeps zone orders with their driver', () => {
    const orders = [{ client: { city: 'Prizren' } }, { client: { city: 'Prizren' } }]
    expect(planDispatch(orders, drivers, () => 0).map(([, d]) => d.name)).toEqual(['Besnik', 'Besnik'])
  })
  test('no drivers: no pairs', () => {
    expect(planDispatch([{ client: { city: 'Pejë' } }], [], () => 0)).toEqual([])
  })
})
