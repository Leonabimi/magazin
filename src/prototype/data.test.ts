// data.test.ts — the offline demo's order pipeline: VAT split per line and the
// stage transitions (stock leaves the shelf at picking → delivery); the sample
// workspace's orders, never in the future, even just after midnight.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { applyOrderTransition, computeOrderTotals, SEED_CLIENTS, SEED_EMPLOYEES, SEED_ORDERS, SEED_PRODUCTS, STAGES, stageLabel } from './data.tsx'
import { DEMO_ACCOUNTS } from './session.ts'
import { orderNet } from './margin.ts'
import { setCountryFrom, vatChoices } from './country.ts'

afterEach(() => setCountryFrom(null))

describe('computeOrderTotals', () => {
  test("prices include VAT; each line uses its product's rate", () => {
    const r = computeOrderTotals({ lines: [{ sku: 'A', price: 11.8, qty: 10 }, { sku: 'B', price: 10.8, qty: 1 }] }, [{ sku: 'A', vat: 18 }, { sku: 'B', vat: 8 }])
    expect(r.total).toBeCloseTo(128.8, 6)
    expect(r.subtotal).toBeCloseTo(100 + 10, 6)
    expect(r.vatTotal).toBeCloseTo(18 + 0.8, 6)
  })
  test("unknown products fall back to the country's standard rate", () => {
    setCountryFrom({ standardVat: 21 })
    expect(computeOrderTotals({ lines: [{ sku: '?', price: 12.1, qty: 1 }] }).subtotal).toBeCloseTo(10, 6)
  })
})

describe('stageLabel', () => {
  test('names every pipeline step, and Cancelled, which is not a step', () => {
    expect(STAGES.map((s) => stageLabel(s.id))).toEqual(STAGES.map((s) => s.label))
    expect(stageLabel('pending')).toBe('Pending approval')
    expect(stageLabel('cancelled')).toBe('Cancelled')
    expect(STAGES.some((s) => s.id === 'cancelled')).toBe(false)   // it would put a step after Delivered
  })
  test('a stage it does not know is shown as it came', () => {
    expect(stageLabel('on hold')).toBe('on hold')
  })
})

describe('applyOrderTransition', () => {
  test('moves one step along the pipeline', () => {
    const ids = STAGES.map((s) => s.id)
    expect(ids).toEqual(['pending', 'approved', 'picking', 'delivery', 'delivered'])
    expect(applyOrderTransition({ order: { stage: 'pending' } })).toEqual({ stage: 'approved' })
    expect(applyOrderTransition({ order: { stage: 'delivered' } })).toEqual({ stage: 'delivered' })
  })
  test('picking → delivery takes the goods off the shelf and out of reserved', () => {
    let products = [{ sku: 'A', stock: 10, reserved: 4 }, { sku: 'B', stock: 1, reserved: 0 }]
    const r = applyOrderTransition({ order: { stage: 'picking', lines: [{ sku: 'A', qty: 3 }] }, setProducts: (fn) => { products = fn(products) }, actorName: 'Valon' })
    expect(r).toEqual({ stage: 'delivery', driver: 'Valon' })
    expect(products).toEqual([{ sku: 'A', stock: 7, reserved: 1 }, { sku: 'B', stock: 1, reserved: 0 }])
  })
  test('the demo data is consistent: every order line names a demo product', () => {
    const skus = new Set(SEED_PRODUCTS.map((p) => p.sku))
    for (const o of SEED_ORDERS) for (const l of o.lines) expect(skus.has(l.sku)).toBe(true)
  })
})

describe('vatChoices', () => {
  test('Kosovo rates by default; a rate from another country stays selectable', () => {
    expect(vatChoices().map((c) => c.label)).toEqual(['0% — Exempt', '8% — Reduced', '18% — Standard'])
    expect(vatChoices(21).map((c) => c.v)).toEqual([0, 8, 18, 21])
    expect(vatChoices(21).at(-1)?.label).toBe('21% — previous rate')
  })
})

// The offline sample is the live demo workspace (backend/src/demo-kosovo.ts), so
// the 60-second tour shows the same company whether or not the server answers.
describe('the sample workspace', () => {
  test('is the Kosovo demo: the same staff and shops as the one-click demo logins', () => {
    expect(SEED_EMPLOYEES.map((e) => e.email)).toEqual(DEMO_ACCOUNTS.staff.map((a) => a.email))
    const shops = new Map(SEED_CLIENTS.map((c) => [c.email, c]))
    for (const a of DEMO_ACCOUNTS.client) expect(shops.get(a.email)).toMatchObject({ name: a.name, city: a.place, tier: a.role })
    expect(SEED_PRODUCTS.every((p) => p.vat === 18 || p.vat === 8)).toBe(true)
  })
  test('every step of the pipeline has orders today, and the last 30 days have sales for the dashboard', () => {
    for (const s of STAGES) expect(SEED_ORDERS.some((o) => o.stage === s.id)).toBe(true)
    const month = SEED_ORDERS.filter((o) => Date.now() - Date.parse(o.placedAt) < 30 * 86400_000 && o.stage !== 'cancelled')
    expect(month.length).toBeGreaterThan(20)
    expect(month.reduce((s, o) => s + orderNet(o, 18), 0)).toBeGreaterThan(1000)
    expect(SEED_ORDERS.every((o) => Date.parse(o.placedAt) <= Date.now())).toBe(true)
  })
  test('stock held and money owed agree with the orders', () => {
    const open = SEED_ORDERS.filter((o) => ['pending', 'approved', 'picking'].includes(o.stage))
    for (const p of SEED_PRODUCTS) expect(p.reserved).toBe(open.reduce((s, o) => s + (o.lines.find((l) => l.sku === p.sku)?.qty || 0), 0))
    expect(SEED_CLIENTS.some((c) => c.balance > 0)).toBe(true)
    expect(new Set(SEED_ORDERS.map((o) => o.id)).size).toBe(SEED_ORDERS.length)
  })
  test('just after midnight nothing is placed or moved on later than now; today keeps its orders', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const at = async (d: Date) => { vi.setSystemTime(d); vi.resetModules(); return (await import('./data.tsx')).SEED_ORDERS }
    const ofToday = (orders: typeof SEED_ORDERS) => orders.filter((o) => new Date(o.placedAt).toDateString() === new Date().toDateString())
    try {
      const noon = ofToday(await at(new Date(2026, 10, 3, 12, 0)))
      const night = await at(new Date(2026, 10, 3, 0, 26))
      const now = Date.now()
      for (const o of night) {
        for (const when of [o.placedAt, o.approvedAt, o.invoicedAt, o.pickedAt, o.deliveredAt]) if (when) expect(Date.parse(when)).toBeLessThanOrEqual(now)
      }
      const today = ofToday(night)
      expect(today.map((o) => o.stage)).toEqual(noon.map((o) => o.stage))
      expect(today.every((o) => /^00:[0-2]\d$/.test(o.placed))).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })
})
