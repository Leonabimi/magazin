// margin.ts — gross margin and revenue, worked out without VAT. Sale prices
// include VAT; cost prices don't (they are what the distributor pays its
// supplier before VAT). So sales count without their VAT: €14.40 at 18% is
// €12.20, and a cost of €10.20 leaves (12.20 − 10.20) / 12.20 ≈ 16.4%.
// A product without a cost price counts at 60% of its net price, and the
// result says it is an estimate. GET /analytics/dashboard
// (backend/src/routes/misc.ts) works it out the same way (`revenue_net`).
// Only what was sold counts (soldLines): goods the shop gave back at delivery
// (a line's `returned`) and orders whose invoice a credit note cancelled after
// delivery (`invoiceCancelled`) are left out.

/** Share of the net price that a product without a cost price is assumed to cost. */
export const EST_COST_SHARE = 0.6
/** From this margin (%) up, the dashboard calls it healthy. */
export const HEALTHY_MARGIN = 15
/** Below this margin (%), the dashboard tile turns amber. */
export const LOW_MARGIN = 8

export interface MarginLine { sku: string; qty: number; price: number; vat?: number; returned?: number }
export interface MarginOrder { stage: string; lines: MarginLine[]; invoiceCancelled?: boolean }
export interface MarginProduct { sku: string; cost?: number; vat?: number }
export interface GrossMargin {
  /** Sales without VAT. */
  net: number
  /** What those goods cost, without VAT (estimated for products without a cost price). */
  cost: number
  /** (net − cost) / net, in percent; 0 without sales. */
  pct: number
  /** Some product sold has no cost price, so its cost is an estimate. */
  estimated: boolean
}

const known = (n: number | undefined): n is number => typeof n === 'number' && Number.isFinite(n)

/** The part of a VAT-inclusive amount before VAT: 14.40 at 18% → 12.20. */
export function netOfVat(gross: number, vatRate: number): number {
  return gross / (1 + (known(vatRate) ? vatRate : 0) / 100)
}

export interface NetLine { qty: number; price: number; vat?: number }

/**
 * The lines of an order as sold: each quantity less what the shop gave back at
 * delivery (`returned`), lines given back in full dropped, and none at all when a
 * credit note cancelled the order's invoice (`invoiceCancelled`).
 */
export function soldLines<O extends { lines: readonly { qty: number; returned?: number }[]; invoiceCancelled?: boolean }>(order: O): O['lines'][number][] {
  if (order.invoiceCancelled) return []
  return order.lines.flatMap((l: O['lines'][number]) => {
    const qty = l.qty - (known(l.returned) ? l.returned : 0)
    return qty > 0 ? [qty === l.qty ? l : { ...l, qty }] : []
  })
}

/**
 * What an order line sold for without VAT: its total (price with VAT × quantity) less the VAT at
 * the rate it was sold at, else `defaultVat`. Revenue is shown this way; what is owed or paid
 * (invoices, order totals) keeps its VAT.
 */
export function lineNet(line: NetLine, defaultVat: number): number {
  return netOfVat(line.price * line.qty, known(line.vat) ? line.vat : defaultVat)
}

/** What an order sold for without VAT: its sold lines added up (see `soldLines`, `lineNet`). */
export function orderNet(order: { lines: (NetLine & { returned?: number })[]; invoiceCancelled?: boolean }, defaultVat: number): number {
  return soldLines(order).reduce((sum, l) => sum + lineNet(l, defaultVat), 0)
}

/** Margin (%) of one product: its sale price with VAT against its cost without. null when either is missing. */
export function unitMargin(price: number, cost: number, vatRate: number): number | null {
  const net = netOfVat(price, vatRate)
  return net > 0 && cost > 0 ? ((net - cost) / net) * 100 : null
}

/**
 * The gross margin of what these orders sold (soldLines); cancelled ones are left out. Each line
 * uses the VAT rate it was sold at, else its product's, else `defaultVat`.
 */
export function grossMargin(orders: MarginOrder[], products: MarginProduct[], defaultVat: number): GrossMargin {
  const bySku = new Map(products.map(p => [p.sku, p]))
  let net = 0, cost = 0, estimated = false
  for (const o of orders) {
    if (o.stage === 'cancelled') continue
    for (const l of soldLines(o)) {
      const p = bySku.get(l.sku)
      const productVat = p?.vat, productCost = p?.cost
      const unitNet = netOfVat(l.price, known(l.vat) ? l.vat : known(productVat) ? productVat : defaultVat)
      net += unitNet * l.qty
      if (productCost && productCost > 0) cost += productCost * l.qty
      else { cost += unitNet * EST_COST_SHARE * l.qty; estimated = true }
    }
  }
  return { net, cost, pct: net > 0 ? ((net - cost) / net) * 100 : 0, estimated }
}

/** How the dashboard reads a margin: healthy, worth a look, or low (amber). */
export function marginHealth(pct: number): 'healthy' | 'review' | 'low' {
  return pct >= HEALTHY_MARGIN ? 'healthy' : pct < LOW_MARGIN ? 'low' : 'review'
}
