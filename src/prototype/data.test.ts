// data.test.ts — the offline demo's order pipeline: VAT split per line and the
// stage transitions (stock leaves the shelf at picking → delivery).
import { afterEach, describe, expect, test } from 'vitest'
import { applyOrderTransition, computeOrderTotals, SEED_ORDERS, SEED_PRODUCTS, STAGES, stageLabel } from './data.tsx'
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
