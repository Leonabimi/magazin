// van.test.ts — a van sale worked out on the phone: the shop's own price and
// the promotions, as the server prices it; what is left in the van with sales
// still waiting for signal; the delivery note the shop gets at the door.
import { describe, expect, test } from 'vitest'
import type { VanLoad, VanPricing } from '../api.ts'
import { deliveryNoteHtml, inVanNow, priceSale, whyRefused } from './van.ts'
import type { QueuedSale } from './van.ts'

const line = (product_id: string, o: Partial<VanLoad['lines'][number]> = {}): VanLoad['lines'][number] => ({
  product_id, sku: product_id.toUpperCase(), name: `Product ${product_id}`, category: 'Beer', unit: 'case', returnable: false,
  loaded: 10, sold: 0, counted: null, in_van: 10, missing: 0, list_price: 14.4, vat_rate: 18, ...o,
})
const load: VanLoad = {
  id: 'L1', driver_user_id: 'd1', driver_name: 'Valon', status: 'open', loaded_at: '2026-10-19 06:00:00', loaded_by_name: 'Sergi',
  back_at: null, checked_at: null, checked_by_name: null, lines: [line('a'), line('b', { list_price: 10, vat_rate: 8, category: 'Water' })], in_van: 20, missing: 0,
}
const pricing: VanPricing = {
  promotions: [{ id: 'p1', name: '10+ Beer', productId: null, category: 'Beer', minQty: 5, discountPct: 8, tiers: [], startsOn: null, endsOn: null, active: true }],
  shopPrices: [{ id: 's1', businessId: 'shop1', productId: 'a', kind: 'pct', value: 10, endsOn: '2026-10-31' }],
  overLimit: [],
}

describe('priceSale', () => {
  test('the shop\'s own price beats a smaller promotion; other shops get the promotion or the list price', () => {
    const mine = priceSale(load, pricing, { id: 'shop1', tier: 'Gold' }, { a: 5, b: 2 }, '2026-10-19')
    expect(mine.lines).toEqual([
      expect.objectContaining({ productId: 'a', qty: 5, unit: 12.96, discountPct: 10, lineTotal: 64.8, vat: 18 }),
      expect.objectContaining({ productId: 'b', qty: 2, unit: 10, discountPct: 0, lineTotal: 20 }),
    ])
    expect(mine.total).toBe(84.8)
    const other = priceSale(load, pricing, { id: 'shop2' }, { a: 5 }, '2026-10-19')
    expect(other.lines[0]).toMatchObject({ unit: 13.25, discountPct: 8 })     // the volume promotion
    expect(priceSale(load, pricing, { id: 'shop2' }, { a: 4 }, '2026-10-19').lines[0].unit).toBe(14.4)
  })
  test('an agreed price that ended no longer applies; nothing chosen is nothing sold', () => {
    expect(priceSale(load, pricing, { id: 'shop1' }, { a: 1 }, '2026-11-01').lines[0].unit).toBe(14.4)
    expect(priceSale(load, null, { id: 'shop1' }, { a: 0, x: 3 }, '2026-10-19')).toEqual({ lines: [], total: 0 })
  })
})

const sale = (o: Partial<QueuedSale> = {}): QueuedSale => ({
  key: 'abcdef12-0000', at: '2026-10-19T09:30:00.000Z', loadId: 'L1', businessId: 'shop1', shopName: 'Market <Liria>',
  lines: [{ productId: 'a', qty: 3 }], priced: [{ productId: 'a', sku: 'A', name: 'Birra & Co', qty: 3, unit: 12.96, discountPct: 10, lineTotal: 38.88, vat: 18 }],
  total: 38.88, cash: 20, signedByName: 'Arta', ...o,
})

test('inVanNow: the van less the sales of this load still waiting to be sent', () => {
  expect(inVanNow(load, [sale(), sale({ key: 'k2', lines: [{ productId: 'a', qty: 9 }] }), sale({ key: 'k3', loadId: 'other' })])).toEqual({ a: 0, b: 10 })
  expect(inVanNow(load, [])).toEqual({ a: 10, b: 10 })
})

test('whyRefused names the reason the driver can act on', () => {
  expect(whyRefused({ error: { code: 'VAN_CLOSED' } })).toBe('The van was already counted at the warehouse.')
  expect(whyRefused({ error: { code: 'VAN_SHORTAGE' } })).toBe("There wasn't that much in the van.")
  expect(whyRefused({ error: { message: 'unknown business' } })).toBe('unknown business')
})

describe('the delivery note', () => {
  test('lists the goods with prices, the cash and what is left to pay, and says it is not a tax invoice', () => {
    const html = deliveryNoteHtml(sale(), 'Dardania Pije', 'Valon')
    expect(html).toContain('Delivery note ABCDEF12')
    expect(html).toContain('Market &lt;Liria&gt;')
    expect(html).toContain('Birra &amp; Co')
    expect(html).not.toContain('<Liria>')
    expect(html).toMatch(/Paid in cash<\/td><td class="n">€20\.00/)
    expect(html).toMatch(/To pay later<\/td><td class="n">€18\.88/)
    expect(html).toContain('This is not a tax invoice.')
    expect(html).toContain('Received by: Arta')
  })
  test('paid in full: no "to pay later" line; cash above the total shows as the total', () => {
    const html = deliveryNoteHtml(sale({ cash: 50 }), 'Dardania Pije', 'Valon')
    expect(html).not.toContain('To pay later')
    expect(html).toMatch(/Paid in cash<\/td><td class="n">€38\.88/)
  })
})
