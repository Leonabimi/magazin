// returns.test.ts — the driver's returns entry turned into the request, what
// it is worth, over-returns, and the month's summary on the Returns screen.
import { describe, expect, test } from 'vitest'
import { cashAtDoor, overReturned, reasonLabel, returnsOf, returnsValue, summarize } from './returns.ts'
import type { ReturnRecord } from './returns.ts'

const lines = [{ sku: 'BIR', qty: 10, price: 14.4 }, { sku: 'UJE', qty: 2, price: 3.6 }]

describe('cash at the door', () => {
  test('what is due after the returns; cash above it is the shop\'s credit', () => {
    expect(cashAtDoor(lines, 151.2, '151.20')).toEqual({ due: 151.2, extra: 0 })
    expect(cashAtDoor(lines, 151.2, '151.20', { BIR: { qty: 1, reason: 'refused' } })).toEqual({ due: 136.8, extra: 14.4 })
    expect(cashAtDoor(lines, 0, 20)).toEqual({ due: 0, extra: 20 })            // already paid: all of it is credit
    expect(cashAtDoor(lines, 10, '', { BIR: { qty: 2, reason: 'damaged' } })).toEqual({ due: 0, extra: 0 })
  })
})

describe('the driver\'s entry', () => {
  test('only whole positive counts are sent; nothing returned sends nothing', () => {
    expect(returnsOf({ BIR: { qty: '2', reason: 'damaged' }, UJE: { qty: '', reason: 'refused' } })).toEqual([{ sku: 'BIR', qty: 2, reason: 'damaged' }])
    expect(returnsOf({ BIR: { qty: '0', reason: 'refused' } })).toBeUndefined()
    expect(returnsOf(undefined)).toBeUndefined()
  })
  test('its value is at the order\'s prices, VAT included', () => {
    expect(returnsValue(lines, { BIR: { qty: 3, reason: 'refused' }, UJE: { qty: '1', reason: 'expired' } })).toBe(46.8)
    expect(returnsValue(lines, {})).toBe(0)
  })
  test('more returned than delivered is flagged per line', () => {
    expect(overReturned(lines, { BIR: { qty: 11, reason: 'refused' }, UJE: { qty: 2, reason: 'refused' } })).toEqual(['BIR'])
    expect(overReturned(lines, { NOPE: { qty: 1, reason: 'refused' } })).toEqual(['NOPE'])
  })
  test('reasons have readable labels', () => {
    expect(reasonLabel('refused')).toBe('Refused by shop')
    expect(reasonLabel('other')).toBe('other')
  })
})

const row = (o: Partial<ReturnRecord>): ReturnRecord => ({
  id: 'r', order_id: 'o', order_code: 'ORD-1', business_id: 'b', business_name: 'Market Liria', product_id: 'p', sku: 'BIR', name: 'Birra Peja',
  qty: 1, unit_price: 10, value: 10, reason: 'refused', restock: true, credit_note_id: 'c', credit_note_code: 'CN-2026-00001',
  recorded_at: '2026-10-10 09:00:00', recorded_by_name: 'Besnik', received_qty: null, received_at: null, received_by_name: null, ...o,
})

describe('the month\'s summary', () => {
  test('totals, loss, missing units, waiting, and the top products, shops and drivers', () => {
    const s = summarize([
      row({ qty: 3, value: 30, received_qty: 2, received_at: '2026-10-10 18:00:00' }),
      row({ id: 'r2', reason: 'damaged', restock: false, qty: 2, value: 20, name: 'Raki', business_name: 'Bar Te Ura', recorded_by_name: 'Driton' }),
      row({ id: 'r3', reason: 'expired', restock: false, qty: 1, value: 4.5, name: 'Raki', recorded_by_name: null }),
    ])
    expect(s).toMatchObject({ qty: 6, value: 54.5, lost: 24.5, missing: 1, waiting: 2 })
    expect(s.byReason.map((g) => [g.id, g.qty, g.value])).toEqual([['damaged', 2, 20], ['refused', 3, 30], ['wrong', 0, 0], ['expired', 1, 4.5]])
    expect(s.byProduct.map((g) => [g.key, g.qty, g.value])).toEqual([['Birra Peja', 3, 30], ['Raki', 3, 24.5]])
    expect(s.byShop[0]).toMatchObject({ key: 'Market Liria', value: 34.5 })
    expect(s.byDriver.map((g) => g.key)).toEqual(['Besnik', 'Driton', '—'])
  })
  test('an empty month is all zeros', () => {
    expect(summarize([])).toMatchObject({ qty: 0, value: 0, lost: 0, missing: 0, waiting: 0, byProduct: [] })
  })
})
