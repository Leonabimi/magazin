// shop-prices.ts — prices agreed with one shop: a fixed price for a product,
// a percentage off a product, or a percentage off the whole catalog,
// optionally until a date. A product's own price beats the whole-catalog one.
// With a promotion, the line gets whichever is cheaper; they never add up.
// Keep this file and backend/src/shop-prices.ts identical below this header:
// the server prices the order, the app shows the same numbers first.
import { discounted } from './promotions.ts'

export interface ShopPrice {
  id: string
  /** null = the whole catalog. */
  productId: string | null
  /** 'price': a fixed price (VAT-inclusive, like the catalog); 'pct': percent off the list price. */
  kind: 'price' | 'pct'
  value: number
  /** "YYYY-MM-DD", inclusive; null = no end. */
  endsOn: string | null
}

export interface LinePrice {
  unit: number
  /** Percent below the list price, as invoices show it. */
  discountPct: number
  /** What set the price: a promotion, the shop's own price, or neither. */
  by: 'promo' | 'shop' | null
}

/** The shop's price rule for this product today: the product's own, else the whole catalog's. */
export function shopPriceFor(rules: ShopPrice[], productId: string, date: string): ShopPrice | null {
  const live = rules.filter((r) => !r.endsOn || date <= r.endsOn)
  return live.find((r) => r.productId === productId) ?? live.find((r) => !r.productId) ?? null
}

/** The unit price a rule gives for a list price. */
export const shopUnit = (list: number, rule: ShopPrice) =>
  rule.kind === 'price' ? Math.round(rule.value * 100) / 100 : discounted(list, rule.value)

const pctOff = (list: number, unit: number) => (list > 0 ? Math.round((1 - unit / list) * 10000) / 100 : 0)

/** A line's unit price from its list price, the best promotion's percent (if any) and the shop's rule (if any). */
export function priceLine(list: number, promoPct: number | null, rule: ShopPrice | null): LinePrice {
  const promo = promoPct ? discounted(list, promoPct) : null
  const shop = rule ? shopUnit(list, rule) : null
  if (rule && shop !== null && shop < list && (promo === null || shop < promo)) return { unit: shop, discountPct: rule.kind === 'pct' ? rule.value : pctOff(list, shop), by: 'shop' }
  if (promo !== null && promoPct) return { unit: promo, discountPct: promoPct, by: 'promo' }
  return { unit: list, discountPct: 0, by: null }
}
