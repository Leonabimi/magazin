// van.ts — selling from the van on the driver's phone (backend/src/van.ts):
// the parts that need no network or storage.
//
// priceSale works a sale out exactly as the server will (shop-prices.ts →
// linePriceFor, with the promotions and agreed prices GET /van/mine sends), so
// the driver can tell the shop what it owes also without signal. inVanNow is
// what is left in the van on this phone, sales not yet sent included. A sale
// kept on the phone (van-queue.ts) gets a delivery note at the door
// (deliveryNoteHtml): not a tax invoice; that is issued when the sale reaches
// the server, in the one series.

import type { VanLoad, VanPricing, VanSaleInput } from '../api.ts'
import { linePriceFor } from './shop-prices.ts'
import { eur, fmtDate, hm } from './format.ts'
import { t } from '../i18n.ts'

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100

export interface PricedLine { productId: string; sku: string; name: string; qty: number; unit: number; discountPct: number; lineTotal: number; vat: number }

/**
 * A sale's lines and total for this shop: `cart` is { productId: qty } from the
 * van; `day` the sale's day ("YYYY-MM-DD", for promotion dates and agreed prices
 * that end). Products not in the van, or with no quantity, are left out.
 */
export function priceSale(load: VanLoad, pricing: VanPricing | null, shop: { id: string; tier?: string | null }, cart: Record<string, number>, day: string): { lines: PricedLine[]; total: number } {
  const rules = (pricing?.shopPrices ?? []).filter((r) => r.businessId === shop.id)
  const promos = pricing?.promotions ?? []
  const lines: PricedLine[] = []
  for (const l of load.lines) {
    const qty = Math.floor(Number(cart[l.product_id]) || 0)
    if (qty <= 0) continue
    const list = l.list_price ?? 0
    const p = linePriceFor(promos, rules, { productId: l.product_id, category: l.category, list, qty }, { tier: shop.tier ?? null, date: day })
    lines.push({ productId: l.product_id, sku: l.sku, name: l.name, qty, unit: p.unit, discountPct: p.discountPct, lineTotal: round2(p.unit * qty), vat: l.vat_rate ?? 0 })
  }
  return { lines, total: round2(lines.reduce((s, l) => s + l.lineTotal, 0)) }
}

// ── Sales kept on the phone ──

/** A sale kept on the phone: what is sent, plus what the delivery note and the lists show. */
export interface QueuedSale extends VanSaleInput {
  /** Its own id: sent as the Idempotency-Key, so a resend is the same sale. */
  key: string
  at: string
  shopName: string
  priced: PricedLine[]
  total: number
  /** Who sold it (email): only that person's sign-in sends it. */
  by?: string
}
export interface UnsentSale extends QueuedSale {
  error: { status?: number; code?: string; message?: string }
  refusedAt: string
}

/** What is in the van now on this phone: the van less the sales still waiting to be sent from it. */
export function inVanNow(load: VanLoad, queued: QueuedSale[]): Record<string, number> {
  const out: Record<string, number> = Object.fromEntries(load.lines.map((l) => [l.product_id, l.in_van]))
  for (const s of queued) if (s.loadId === load.id) for (const l of s.lines) out[l.productId] = Math.max(0, (out[l.productId] ?? 0) - l.qty)
  return out
}

/** Why the server refused a sale, in the reader's language. */
export function whyRefused(u: Pick<UnsentSale, 'error'>): string {
  const code = u.error?.code
  if (code === 'VAN_CLOSED') return t('The van was already counted at the warehouse.')
  if (code === 'VAN_SHORTAGE') return t("There wasn't that much in the van.")
  return t(u.error?.message || 'error')
}

// ── The delivery note ──

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))

/**
 * What the shop gets at the door when the sale couldn't be sent: the goods, their
 * prices, the cash taken. It is not a tax invoice; the invoice follows once the
 * sale reaches the server. `company` is the supplier, `driver` who sold it.
 */
export function deliveryNoteHtml(s: QueuedSale, company: string, driver: string): string {
  const cash = Math.min(Number(s.cash) || 0, s.total)
  const rows = s.priced.map((l) => `<tr><td>${esc(l.name)}<small>${esc(l.sku)}${l.discountPct > 0 ? ` · −${esc(l.discountPct)}%` : ''}</small></td><td class="n">${esc(l.qty)}</td><td class="n">${eur(l.unit)}</td><td class="n">${eur(l.lineTotal)}</td></tr>`).join('')
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(t('Delivery note'))} ${esc(s.key.slice(0, 8).toUpperCase())}</title><style>
    body{font:13px/1.45 system-ui,sans-serif;color:#111;margin:24px}h1{font-size:20px;margin:16px 0 4px}.muted{color:#555}
    table{width:100%;border-collapse:collapse;margin-top:16px}th,td{padding:6px 4px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}
    td small{display:block;color:#666}.n{text-align:right;white-space:nowrap}.tot td{border:0;font-weight:600}.note{margin-top:20px;padding:10px;border:1px dashed #999}
    .sign{margin-top:36px}</style></head><body>
    <div style="font-weight:700;font-size:16px">${esc(company)}</div>
    <h1>${esc(t('Delivery note'))} ${esc(s.key.slice(0, 8).toUpperCase())}</h1>
    <div class="muted">${esc(fmtDate(s.at))} ${esc(hm(s.at))} · ${esc(t('Driver'))}: ${esc(driver)}</div>
    <div style="margin-top:14px" class="muted">${esc(t('Customer'))}</div><div style="font-weight:600;font-size:15px">${esc(s.shopName)}</div>
    <table><thead><tr><th>${esc(t('Item'))}</th><th class="n">${esc(t('Qty'))}</th><th class="n">${esc(t('Unit price'))}</th><th class="n">${esc(t('Total incl. VAT'))}</th></tr></thead><tbody>${rows}</tbody>
    <tfoot><tr class="tot"><td colspan="3">${esc(t('Total'))}</td><td class="n">${eur(s.total)}</td></tr>
    <tr class="tot"><td colspan="3">${esc(t('Paid in cash'))}</td><td class="n">${eur(cash)}</td></tr>
    ${s.total - cash > 0.004 ? `<tr class="tot"><td colspan="3">${esc(t('To pay later'))}</td><td class="n">${eur(s.total - cash)}</td></tr>` : ''}</tfoot></table>
    <p class="note">${esc(t('This is not a tax invoice. The tax invoice follows once the sale reaches our system.'))}</p>
    <div class="sign">${esc(t('Received by'))}: ${esc(s.signedByName || '____________________')}</div>
  </body></html>`
}
