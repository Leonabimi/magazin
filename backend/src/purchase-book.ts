// purchase-book.ts — the purchase book (libri i blerjeve): supplier invoices
// as typed in from the paper or PDF the supplier sent, with the taxable amount
// and VAT per rate. With the sales book (sales-book.ts) it gives the month's
// VAT: VAT on sales minus VAT on purchases. Like the sales book, this is the
// data for ATK's EDI or an accountant, not ATK's own import file.
import { db } from './db.ts'
import { money, uid, badRequest } from './util.ts'
import { countryOf } from './countries.ts'
import type { Actor } from './types.ts'

export interface PurchaseRow {
  id: string; date: string; number: string; supplier: string; supplierNui: string | null; supplierVat: string | null
  rates: Record<string, { net: number; vat: number }>; net: number; vat: number; total: number; note: string | null
}

/** Checks one supplier invoice and stores it. VAT may differ from net × rate by a few cents (the supplier's rounding). */
export function addPurchase(actor: Actor, b: Record<string, unknown>): PurchaseRow {
  const rates = countryOf(actor.workspaceId).vatRates
  const supplier = String(b.supplier ?? '').trim().slice(0, 200)
  const number = String(b.number ?? '').trim().slice(0, 60)
  const date = String(b.date ?? '')
  if (!supplier) throw badRequest('the supplier is required')
  if (!number) throw badRequest('the invoice number is required')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw badRequest('date must be YYYY-MM-DD')
  const raw = (b.rates && typeof b.rates === 'object' ? b.rates : {}) as Record<string, { net?: unknown; vat?: unknown }>
  const out: PurchaseRow['rates'] = {}
  for (const [k, v] of Object.entries(raw)) {
    const rate = Number(k)
    if (!rates.includes(rate)) throw badRequest(`VAT must be one of ${rates.join(', ')}%`)
    const net = money(v?.net), vat = v?.vat == null || v.vat === '' ? money(net * rate / 100) : money(v.vat)
    if (!(net >= 0) || !(vat >= 0)) throw badRequest('amounts cannot be negative')
    if (Math.abs(vat - net * rate / 100) > Math.max(0.05, net * 0.005)) throw badRequest(`the VAT at ${rate}% doesn't match its taxable amount`)
    if (net || vat) out[String(rate)] = { net, vat }
  }
  if (!Object.keys(out).length) throw badRequest('enter at least one amount')
  const sum = (f: (x: { net: number; vat: number }) => number) => money(Object.values(out).reduce((s, x) => s + f(x), 0))
  const dup = db.prepare('SELECT 1 FROM purchase_invoices WHERE workspace_id = ? AND supplier = ? AND number = ? AND deleted_at IS NULL').get(actor.workspaceId, supplier, number)
  if (dup) throw badRequest('this supplier invoice is already in the book')
  const row = {
    id: uid(), ws: actor.workspaceId, supplier, nui: String(b.supplierNui ?? '').trim() || null, vatNo: String(b.supplierVat ?? '').trim() || null,
    number, date, rates: JSON.stringify(out), net: sum((x) => x.net), vat: sum((x) => x.vat), note: String(b.note ?? '').trim().slice(0, 300) || null,
  }
  db.prepare(`INSERT INTO purchase_invoices (id, workspace_id, supplier, supplier_nui, supplier_vat, number, issue_date, rates_json, net, vat, total, note, created_by)
    VALUES (@id, @ws, @supplier, @nui, @vatNo, @number, @date, @rates, @net, @vat, @total, @note, @by)`).run({ ...row, total: money(row.net + row.vat), by: actor.userId ?? null })
  return shape(db.prepare('SELECT * FROM purchase_invoices WHERE id = ?').get(row.id)!)
}

const shape = (r: Record<string, any>): PurchaseRow => ({ // eslint-disable-line @typescript-eslint/no-explicit-any
  id: r.id, date: r.issue_date, number: r.number, supplier: r.supplier, supplierNui: r.supplier_nui, supplierVat: r.supplier_vat,
  rates: JSON.parse(r.rates_json), net: r.net, vat: r.vat, total: r.total, note: r.note,
})

export function purchaseBook(workspaceId: string, from: string, to: string) {
  const rates = [...countryOf(workspaceId).vatRates].sort((a, b) => b - a)
  const rows = db.prepare(`SELECT * FROM purchase_invoices WHERE workspace_id = ? AND deleted_at IS NULL AND issue_date BETWEEN ? AND ? ORDER BY issue_date, created_at`)
    .all(workspaceId, from, to).map(shape)
  const sum = (f: (r: PurchaseRow) => number) => money(rows.reduce((s, r) => s + f(r), 0))
  return {
    from, to, rates, rows,
    totals: {
      rates: Object.fromEntries(rates.map((r) => [String(r), { net: sum((x) => x.rates[String(r)]?.net ?? 0), vat: sum((x) => x.rates[String(r)]?.vat ?? 0) }])),
      net: sum((r) => r.net), vat: sum((r) => r.vat), total: sum((r) => r.total), invoices: rows.length,
    },
  }
}
