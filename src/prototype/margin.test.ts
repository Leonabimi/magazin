// margin.test.ts — gross margin on sales without VAT against costs without VAT.
import { describe, expect, test } from 'vitest'
import { EST_COST_SHARE, grossMargin, lineNet, marginHealth, netOfVat, orderNet, soldLines, unitMargin } from './margin.ts'

describe('netOfVat', () => {
  test('takes the VAT out of a price that includes it', () => {
    expect(netOfVat(14.4, 18)).toBeCloseTo(12.2034, 4)
    expect(netOfVat(10.8, 8)).toBeCloseTo(10, 10)
    expect(netOfVat(5, 0)).toBe(5)
  })
  test('an unknown rate counts as no VAT', () => {
    expect(netOfVat(5, Number.NaN)).toBe(5)
  })
})

describe('lineNet and orderNet: revenue without VAT', () => {
  test('a line takes out the VAT of the rate it was sold at', () => {
    expect(lineNet({ qty: 2, price: 14.4, vat: 18 }, 18)).toBeCloseTo(24.4068, 4)   // 28.80 / 1.18
    expect(lineNet({ qty: 1, price: 10.8, vat: 8 }, 18)).toBeCloseTo(10, 10)
    expect(lineNet({ qty: 3, price: 5, vat: 0 }, 18)).toBe(15)
  })
  test('a line with no rate uses the default rate', () => {
    expect(lineNet({ qty: 1, price: 11.8 }, 18)).toBeCloseTo(10, 10)
    expect(lineNet({ qty: 1, price: 10.8 }, 8)).toBeCloseTo(10, 10)
  })
  test('an order is its lines added up: €38.64 of €43.60 with VAT in it', () => {
    const lines = [{ qty: 2, price: 14.4, vat: 18 }, { qty: 1, price: 10.8, vat: 8 }, { qty: 1, price: 4, vat: undefined }]
    const withVat = lines.reduce((s, l) => s + l.qty * l.price, 0)
    expect(withVat).toBeCloseTo(43.6, 10)
    expect(orderNet({ lines }, 18)).toBeCloseTo(24.4068 + 10 + 4 / 1.18, 4)
    expect(orderNet({ lines }, 18)).toBeLessThan(withVat)
  })
  test('no lines, no revenue', () => {
    expect(orderNet({ lines: [] }, 18)).toBe(0)
  })
  test('agrees with the net sales in grossMargin', () => {
    const lines = [{ sku: 'A', qty: 2, price: 14.4, vat: 18 }, { sku: 'B', qty: 5, price: 10.8, vat: 8 }]
    expect(orderNet({ lines }, 18)).toBeCloseTo(grossMargin([{ stage: 'delivered', lines }], [], 18).net, 10)
  })
})

describe('unitMargin', () => {
  test('Birra Peja: 14.40 with 18% VAT, cost 10.20 without VAT → 16.4%, not 29%', () => {
    const m = unitMargin(14.4, 10.2, 18)!
    expect(m).toBeCloseTo(16.42, 2)
    expect(m).toBeLessThan(((14.4 - 10.2) / 14.4) * 100) // the old VAT-inclusive figure, 29.2%
  })
  test('at 8% and 0% VAT', () => {
    expect(unitMargin(10.8, 9, 8)).toBeCloseTo(10, 10)
    expect(unitMargin(10, 8, 0)).toBeCloseTo(20, 10)
  })
  test('a cost above the net price is a negative margin', () => {
    expect(unitMargin(11.8, 11, 18)).toBeCloseTo(-10, 10)
  })
  test('no price or no cost → no margin', () => {
    expect(unitMargin(14.4, 0, 18)).toBeNull()
    expect(unitMargin(0, 10.2, 18)).toBeNull()
  })
})

describe('grossMargin', () => {
  const products = [{ sku: 'BIR', cost: 10.2, vat: 18 }, { sku: 'BUK', cost: 8, vat: 0 }, { sku: 'UJE', cost: 9, vat: 8 }]
  const order = (lines: { sku: string; qty: number; price: number; vat?: number }[], stage = 'delivered') => ({ stage, lines })

  test('lines at 18%, 0% and 8% VAT: (net sales − cost) / net sales', () => {
    const r = grossMargin([order([
      { sku: 'BIR', qty: 1, price: 14.4, vat: 18 },
      { sku: 'BUK', qty: 2, price: 10, vat: 0 },
      { sku: 'UJE', qty: 3, price: 10.8, vat: 8 },
    ])], products, 18)
    expect(r.net).toBeCloseTo(12.2034 + 20 + 30, 4)
    expect(r.cost).toBeCloseTo(10.2 + 16 + 27, 10)
    expect(r.pct).toBeCloseTo(((62.2034 - 53.2) / 62.2034) * 100, 3) // 14.5%
    expect(r.estimated).toBe(false)
  })

  test("the rate the line was sold at wins; else the product's; else the default", () => {
    const sold8 = grossMargin([order([{ sku: 'BIR', qty: 1, price: 10.8, vat: 8 }])], [{ sku: 'BIR', cost: 9, vat: 18 }], 18)
    expect(sold8.net).toBeCloseTo(10, 10)
    const fromProduct = grossMargin([order([{ sku: 'BUK', qty: 1, price: 10 }])], products, 18)
    expect(fromProduct.net).toBe(10)
    const fallback = grossMargin([order([{ sku: 'X', qty: 1, price: 12.1 }])], [{ sku: 'X', cost: 5 }], 21)
    expect(fallback.net).toBeCloseTo(10, 10)
    expect(fallback.pct).toBeCloseTo(50, 10)
  })

  test('a product without a cost price is estimated at 60% of its net price, and says so', () => {
    const r = grossMargin([order([{ sku: 'BIR', qty: 1, price: 14.4, vat: 18 }, { sku: 'NEW', qty: 1, price: 11.8, vat: 18 }])],
      [...products, { sku: 'NEW', cost: 0, vat: 18 }], 18)
    expect(r.estimated).toBe(true)
    expect(r.cost).toBeCloseTo(10.2 + 10 * EST_COST_SHARE, 10)
    expect(r.pct).toBeCloseTo(((22.2034 - 16.2) / 22.2034) * 100, 3) // 27.0%
    // A product that is gone from the catalog is estimated too.
    const gone = grossMargin([order([{ sku: 'GONE', qty: 2, price: 11.8 }])], products, 18)
    expect(gone.estimated).toBe(true)
    expect(gone.pct).toBeCloseTo(40, 10)
  })

  test('cancelled orders are left out; no sales is 0%', () => {
    const r = grossMargin([order([{ sku: 'BIR', qty: 1, price: 14.4, vat: 18 }]), order([{ sku: 'GONE', qty: 9, price: 100 }], 'cancelled')], products, 18)
    expect(r.pct).toBeCloseTo(16.42, 2)
    expect(r.estimated).toBe(false)
    expect(grossMargin([], products, 18)).toEqual({ net: 0, cost: 0, pct: 0, estimated: false })
  })
})

test('marginHealth: healthy from 15%, amber below 8%', () => {
  expect(marginHealth(16.4)).toBe('healthy')
  expect(marginHealth(15)).toBe('healthy')
  expect(marginHealth(12)).toBe('review')
  expect(marginHealth(8)).toBe('review')
  expect(marginHealth(7.9)).toBe('low')
  expect(marginHealth(-3)).toBe('low')
})

describe('only what was sold counts', () => {
  const beer = { sku: 'BIR', qty: 5, price: 14.4, vat: 18 }
  test('soldLines takes off what the shop gave back and drops lines given back in full', () => {
    expect(soldLines({ lines: [{ ...beer, returned: 2 }, { sku: 'UJE', qty: 3, price: 10.8, vat: 8, returned: 3 }] }))
      .toEqual([{ ...beer, qty: 3, returned: 2 }])
    const line = { ...beer }
    expect(soldLines({ lines: [line] })[0]).toBe(line)      // nothing returned: the line as it is
  })
  test('an order whose invoice was cancelled sold nothing', () => {
    expect(soldLines({ lines: [beer], invoiceCancelled: true })).toEqual([])
    expect(orderNet({ lines: [beer], invoiceCancelled: true }, 18)).toBe(0)
  })
  test('orderNet and grossMargin count only the kept units', () => {
    expect(orderNet({ lines: [{ ...beer, returned: 2 }] }, 18)).toBeCloseTo(3 * 12.2034, 3)
    const r = grossMargin([
      { stage: 'delivered', lines: [{ ...beer, returned: 2 }] },
      { stage: 'delivered', lines: [{ sku: 'BIR', qty: 9, price: 100, vat: 18 }], invoiceCancelled: true },
    ], [{ sku: 'BIR', cost: 10.2, vat: 18 }], 18)
    expect(r.net).toBeCloseTo(3 * 12.2034, 3)
    expect(r.cost).toBeCloseTo(3 * 10.2, 10)
    expect(r.pct).toBeCloseTo(16.42, 2)
  })
})
