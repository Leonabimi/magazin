// promotions.ts — volume discounts: "10 or more cases of Peja → 8% off",
// optionally only for some shop tiers (Gold, Platinum…) and between two dates.
// A promotion targets one product, a whole category, or (neither) the whole
// catalog. Each order line gets the single best promotion it qualifies for —
// they don't stack. src/prototype/promotions.ts is the same calculation for
// the app (catalog badges, cart totals, New order); keep the two identical.

export interface Promo {
  id: string
  name: string
  productId: string | null
  category: string | null
  /** The line needs at least this many units. */
  minQty: number
  /** Percent off the list price, 0–90. */
  discountPct: number
  /** Shop tiers it applies to; empty = every shop. */
  tiers: string[]
  /** "YYYY-MM-DD", inclusive; null = open-ended. */
  startsOn: string | null
  endsOn: string | null
  active: boolean
}

export interface PromoLine { productId: string; category?: string | null; qty: number }
export interface PromoContext { tier?: string | null; date: string }

/** Promotions this shop can use today for this product, ignoring quantity. */
export function promosFor(promos: Promo[], line: Omit<PromoLine, 'qty'>, ctx: PromoContext): Promo[] {
  return promos.filter((p) =>
    p.active &&
    (!p.startsOn || p.startsOn <= ctx.date) && (!p.endsOn || ctx.date <= p.endsOn) &&
    (!p.tiers.length || (!!ctx.tier && p.tiers.includes(ctx.tier))) &&
    (p.productId ? p.productId === line.productId : p.category ? p.category === (line.category ?? null) : true))
}

/** The biggest discount this line qualifies for, or null. */
export function bestPromo(promos: Promo[], line: PromoLine, ctx: PromoContext): Promo | null {
  let best: Promo | null = null
  for (const p of promosFor(promos, line, ctx)) if (line.qty >= p.minQty && (!best || p.discountPct > best.discountPct)) best = p
  return best
}

/** The next step up from the current quantity: "add 2 more for 8% off". */
export function nextPromo(promos: Promo[], line: PromoLine, ctx: PromoContext): { promo: Promo; more: number } | null {
  const current = bestPromo(promos, line, ctx)?.discountPct ?? 0
  const better = promosFor(promos, line, ctx).filter((p) => p.minQty > line.qty && p.discountPct > current).sort((a, b) => a.minQty - b.minQty || b.discountPct - a.discountPct)[0]
  return better ? { promo: better, more: better.minQty - line.qty } : null
}

/** List price less a percentage, to the cent. */
export const discounted = (price: number, pct: number) => Math.round((price * (1 - pct / 100) + Number.EPSILON) * 100) / 100
