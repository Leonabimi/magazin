// insights.ts — signals worked out from the order history, for the Owner's
// dashboard and the manager's alerts.
//
// atRiskShops: a shop that orders every week and has now gone two weeks
// without an order is probably buying elsewhere. Each shop's rhythm is the
// median gap between its orders (one odd gap doesn't move it); it is flagged
// once the silence is twice that rhythm and at least 4 days longer. Shops
// with fewer than 3 orders have no rhythm yet and are left out.
//
// nearCreditLimit: shops that owe more than 80% of their credit limit (the
// manager's "Near credit limit" tile and alert); no limit, never near it.

const DAY = 86_400_000

/** Of a shop's credit limit, the share used from which it is "near" the limit. */
export const NEAR_LIMIT = 0.8

/** Shops that owe more than 80% of their credit limit. A shop without a limit (0) never is. */
export function nearCreditLimit<T extends readonly { limit?: number | string | null; balance?: number | string | null }[]>(businesses: T): T[number][] {
  return businesses.filter((b: T[number]) => {
    const limit = Number(b.limit) || 0
    return limit > 0 && (Number(b.balance) || 0) > limit * NEAR_LIMIT
  })
}

export interface InsightOrder { clientId: string; placedAt: string | null; total: number; stage: string }
export interface AtRisk {
  clientId: string
  /** Median days between this shop's orders. */
  everyDays: number
  /** Days since its last order. */
  silentDays: number
  /** Its average order value. */
  avgOrder: number
  /** Rough value of the orders it would have placed in the silence. */
  missed: number
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export function atRiskShops(orders: InsightOrder[], now: number = Date.now()): AtRisk[] {
  const byShop = new Map<string, { at: number; total: number }[]>()
  for (const o of orders) {
    if (o.stage === 'cancelled' || !o.placedAt) continue
    const at = Date.parse(o.placedAt)
    if (Number.isNaN(at)) continue
    const list = byShop.get(o.clientId) ?? []
    list.push({ at, total: o.total })
    byShop.set(o.clientId, list)
  }
  const out: AtRisk[] = []
  for (const [clientId, list] of byShop) {
    if (list.length < 3) continue
    list.sort((a, b) => a.at - b.at)
    const gaps = list.slice(1).map((o, i) => (o.at - list[i].at) / DAY)
    const everyDays = Math.max(1, median(gaps))
    const silentDays = Math.floor((now - list[list.length - 1].at) / DAY)
    if (silentDays < Math.max(everyDays * 2, everyDays + 4)) continue
    const avgOrder = list.reduce((s, o) => s + o.total, 0) / list.length
    const missed = Math.max(1, Math.floor(silentDays / everyDays) - 1) * avgOrder
    out.push({ clientId, everyDays: Math.round(everyDays), silentDays, avgOrder: Math.round(avgOrder * 100) / 100, missed: Math.round(missed) })
  }
  return out.sort((a, b) => b.missed - a.missed)
}
