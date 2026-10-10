// shop-prices.test.ts — the app's copy of the shop-price rule (the server's
// tests in backend/test/shop-prices.test.ts check it is identical): which rule
// applies, and the cheaper of promotion and shop price.
import { describe, expect, test } from 'vitest'
import { priceLine, shopPriceFor, shopUnit } from './shop-prices.ts'
import type { ShopPrice } from './shop-prices.ts'

const r = (o: Partial<ShopPrice>): ShopPrice => ({ id: 'r', productId: null, kind: 'pct', value: 3, endsOn: null, ...o })

describe('shop prices', () => {
  test('a product\'s price beats the whole catalog until it ends', () => {
    const rules = [r({ id: 'all' }), r({ id: 'p', productId: 'p1', endsOn: '2026-10-31' })]
    expect(shopPriceFor(rules, 'p1', '2026-10-31')?.id).toBe('p')
    expect(shopPriceFor(rules, 'p1', '2026-11-01')?.id).toBe('all')
  })
  test('a fixed price or a percent, and the cheaper of shop price and promotion', () => {
    expect(shopUnit(14.4, r({ kind: 'price', value: 13 }))).toBe(13)
    expect(shopUnit(14.4, r({ kind: 'pct', value: 10 }))).toBe(12.96)
    expect(priceLine(14.4, 5, r({ kind: 'pct', value: 10 }))).toMatchObject({ unit: 12.96, by: 'shop', discountPct: 10 })
    expect(priceLine(14.4, 20, r({ kind: 'pct', value: 10 }))).toMatchObject({ unit: 11.52, by: 'promo', discountPct: 20 })
  })
})
