// returns.ts — goods a shop gives back at delivery (backend/src/returns.ts):
// the driver's entry on the Proof tab, what it is worth, and the month's
// summary on the Returns screen (screens/returns.tsx).

export type ReturnReason = 'damaged' | 'refused' | 'wrong' | 'expired'

/** English labels; screens pass them through t(). Refused and wrong go back into stock. */
export const REASONS: { id: ReturnReason; label: string; restock: boolean }[] = [
  { id: 'damaged', label: 'Damaged', restock: false },
  { id: 'refused', label: 'Refused by shop', restock: true },
  { id: 'wrong', label: 'Wrong product', restock: true },
  { id: 'expired', label: 'Expired', restock: false },
]
export const reasonLabel = (id: string) => REASONS.find((r) => r.id === id)?.label ?? id

/** What the driver typed, per order line (by SKU). */
export type ReturnDraft = Record<string, { qty: number | string; reason: ReturnReason }>
export interface ReturnLine { sku: string; qty: number; reason: ReturnReason }

/** Whole positive counts only; undefined when nothing came back (keeps the request as it was). */
export function returnsOf(draft?: ReturnDraft | null): ReturnLine[] | undefined {
  const out = Object.entries(draft || {})
    .map(([sku, r]) => ({ sku, qty: Math.round(Number(r?.qty) || 0), reason: r?.reason || 'refused' }))
    .filter((r) => r.qty > 0)
  return out.length ? out : undefined
}

/** The value of what came back, at the order's VAT-inclusive prices. */
/**
 * At the door: what is still due once the returns are credited (`due` is the
 * invoice's due, or the order total when it isn't known), and the cash typed
 * above that, which the server keeps as the shop's credit (backend/src/shop-credit.ts).
 */
export function cashAtDoor(lines: { sku: string; price: number }[], due: number, cash: unknown, draft?: ReturnDraft | null): { due: number; extra: number } {
  const left = Math.max(0, Math.round((due - returnsValue(lines, draft)) * 100) / 100)
  const extra = Math.round(((Number(cash) || 0) - left) * 100) / 100
  return { due: left, extra: extra > 0.004 ? extra : 0 }
}

export function returnsValue(lines: { sku: string; price: number }[], draft?: ReturnDraft | null): number {
  const price = new Map(lines.map((l) => [l.sku, Number(l.price) || 0]))
  const sum = (returnsOf(draft) || []).reduce((s, r) => s + (price.get(r.sku) ?? 0) * r.qty, 0)
  return Math.round(sum * 100) / 100
}

/** A returned quantity above what was delivered, by SKU (the screen blocks Confirm). */
export function overReturned(lines: { sku: string; qty: number }[], draft?: ReturnDraft | null): string[] {
  const qty = new Map(lines.map((l) => [l.sku, l.qty]))
  return (returnsOf(draft) || []).filter((r) => r.qty > (qty.get(r.sku) ?? 0)).map((r) => r.sku)
}

export interface ReturnRecord {
  id: string
  order_id: string
  order_code: string
  business_id: string
  business_name: string
  product_id: string
  sku: string
  name: string
  qty: number
  unit_price: number
  value: number
  reason: ReturnReason
  restock: boolean
  credit_note_id: string | null
  credit_note_code: string | null
  recorded_at: string
  recorded_by_name: string | null
  received_qty: number | null
  received_at: string | null
  received_by_name: string | null
}

interface Group { key: string; qty: number; value: number }
const top = (rows: ReturnRecord[], key: (r: ReturnRecord) => string, n = 5): Group[] => {
  const m = new Map<string, Group>()
  for (const r of rows) {
    const k = key(r)
    const g = m.get(k) || { key: k, qty: 0, value: 0 }
    g.qty += r.qty; g.value = Math.round((g.value + r.value) * 100) / 100
    m.set(k, g)
  }
  return [...m.values()].sort((a, b) => b.value - a.value || b.qty - a.qty).slice(0, n)
}

/** The period's returns: totals, lost value (damaged + expired), missing on the truck, and who/what/where. */
export function summarize(rows: ReturnRecord[]) {
  const sum = (f: (r: ReturnRecord) => number) => Math.round(rows.reduce((s, r) => s + f(r), 0) * 100) / 100
  return {
    qty: sum((r) => r.qty),
    value: sum((r) => r.value),
    lost: sum((r) => (r.restock ? 0 : r.value)),
    missing: sum((r) => (r.received_qty == null ? 0 : r.qty - r.received_qty)),
    waiting: rows.filter((r) => r.received_at == null).length,
    byReason: REASONS.map((x) => ({ id: x.id, label: x.label, ...top(rows.filter((r) => r.reason === x.id), () => x.id, 1)[0] }))
      .map((g) => ({ id: g.id, label: g.label, qty: g.qty ?? 0, value: g.value ?? 0 })),
    byProduct: top(rows, (r) => r.name),
    byShop: top(rows, (r) => r.business_name),
    byDriver: top(rows, (r) => r.recorded_by_name || '—'),
  }
}
