// shop-prices.ts — prices agreed with one shop: a fixed price for a product,
// a percentage off a product, or a percentage off the whole catalog,
// optionally until a date. A product's own price beats the whole-catalog one.
// With a promotion, the line gets whichever is cheaper; they never add up.
// Keep this file and backend/src/shop-prices.ts identical below this header:
// the server prices the order, the app shows the same numbers first.
import { bestPromo, discounted, type Promo, type PromoContext } from './promotions.ts'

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

/** The unit price a rule gives for a list price. */
export const shopUnit = (list: number, rule: ShopPrice) =>
  rule.kind === 'price' ? Math.round(rule.value * 100) / 100 : discounted(list, rule.value)

/**
 * The shop's price rule for this product today: the product's own when it is
 * below the list price, else the whole catalog's. (A product price that is no
 * longer below the list price must not hide the shop's catalog discount.)
 */
export function shopPriceFor(rules: ShopPrice[], productId: string, date: string, list: number): ShopPrice | null {
  const live = rules.filter((r) => !r.endsOn || date <= r.endsOn)
  const own = live.find((r) => r.productId === productId)
  if (own && shopUnit(list, own) < list) return own
  return live.find((r) => !r.productId) ?? null
}

const pctOff = (list: number, unit: number) => (list > 0 ? Math.round((1 - unit / list) * 10000) / 100 : 0)

/** A line's unit price from its list price, the best promotion's percent (if any) and the shop's rule (if any). */
export function priceLine(list: number, promoPct: number | null, rule: ShopPrice | null): LinePrice {
  const promo = promoPct ? discounted(list, promoPct) : null
  const shop = rule ? shopUnit(list, rule) : null
  if (rule && shop !== null && shop < list && (promo === null || shop < promo)) return { unit: shop, discountPct: rule.kind === 'pct' ? rule.value : pctOff(list, shop), by: 'shop' }
  if (promo !== null && promoPct) return { unit: promo, discountPct: promoPct, by: 'promo' }
  return { unit: list, discountPct: 0, by: null }
}

/**
 * Everything that prices one order line, in one place (the server's orders and
 * the app's cart, catalog and New order all call this): the best promotion for
 * the quantity and the shop's tier, the shop's own rule, and the cheaper of the
 * two. `promo` / `rule` are the one that set the price, or null.
 */
export function linePriceFor(promos: Promo[], rules: ShopPrice[], item: { productId: string; category?: string | null; list: number; qty: number }, ctx: PromoContext): LinePrice & { promo: Promo | null; rule: ShopPrice | null } {
  const promo = bestPromo(promos, { productId: item.productId, category: item.category, qty: item.qty }, ctx)
  const rule = shopPriceFor(rules, item.productId, ctx.date, item.list)
  const p = priceLine(item.list, promo?.discountPct ?? null, rule)
  return { ...p, promo: p.by === 'promo' ? promo : null, rule: p.by === 'shop' ? rule : null }
}
