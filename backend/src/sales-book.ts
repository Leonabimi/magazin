// sales-book.ts — the sales book (libri i shitjeve) for a period: one row per
// tax invoice and credit note issued, with the buyer's NUI and VAT number and
// the taxable amount and VAT per rate. Kosovo's VAT-registered businesses
// declare it monthly in ATK's EDI with the VAT return; this is the data for
// that (or for an accountant), not ATK's own import file, whose layout ATK
// doesn't publish. Credit notes count negative. Amounts come from the issued
// documents' frozen lines (prices include VAT: net = gross / (1 + rate)).
import { db } from './db.ts'
import { money } from './util.ts'
import { countryOf } from './countries.ts'
import type { Party } from './fiscal-docs.ts'
import { badRequest } from './util.ts'

/** ?month=YYYY-MM, or ?from=&to= (YYYY-MM-DD, inclusive) → the period. */
export function periodOf(q: { month?: string; from?: string; to?: string }): { from: string; to: string } {
  const iso = /^\d{4}-\d{2}-\d{2}$/
  let { from, to } = q
  if (q.month) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(q.month)) throw badRequest('month must be YYYY-MM')
    const [y, m] = q.month.split('-').map(Number)
    from = `${q.month}-01`
    to = `${q.month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`
  }
  if (!from || !to || !iso.test(from) || !iso.test(to) || from > to) throw badRequest('give month=YYYY-MM, or from and to as YYYY-MM-DD')
  return { from, to }
}

export interface SalesBookRow {
  date: string
  kind: 'invoice' | 'credit_note'
  code: string
  /** For a credit note: the invoice it cancels. */
  ref: string | null
  buyer: string
  buyerNui: string | null
  buyerVat: string | null
  /** Per VAT rate: taxable amount and VAT. */
  rates: Record<string, { net: number; vat: number }>
  net: number
  vat: number
  total: number
}

type Line = { vat_rate: number; line_total: number }

function byRate(lines: Line[], rates: number[], sign: 1 | -1) {
  const out: SalesBookRow['rates'] = Object.fromEntries(rates.map((r) => [String(r), { net: 0, vat: 0 }]))
  const gross = new Map<number, number>()
  for (const l of lines) gross.set(l.vat_rate, (gross.get(l.vat_rate) || 0) + Number(l.line_total))
  for (const [rate, g] of gross) {
    const net = money(g / (1 + rate / 100))
    out[String(rate)] = { net: sign * net, vat: sign * money(g - net) }
  }
  return out
}

/** Rows in issue order, and totals per rate; `from`/`to` are YYYY-MM-DD, inclusive. */
export function salesBook(workspaceId: string, from: string, to: string) {
  const rates = [...countryOf(workspaceId).vatRates].sort((a, b) => b - a)
  const party = (json: string | null): Party | null => (json ? JSON.parse(json) : null)
  const invoices = db.prepare(`
    SELECT i.id, i.code, i.issue_date, i.subtotal, i.vat_total, i.total, i.buyer_json, i.order_id, b.name AS biz, b.vat_id, b.vat_number
    FROM invoices i JOIN businesses b ON b.id = i.business_id
    WHERE i.workspace_id = ? AND i.status <> 'draft' AND i.issue_date BETWEEN ? AND ?
  `).all(workspaceId, from, to) as Record<string, any>[] // eslint-disable-line @typescript-eslint/no-explicit-any
  const lines = db.prepare<[string], Line>('SELECT vat_rate, line_total FROM order_lines WHERE order_id = ?')
  const credits = db.prepare(`
    SELECT c.code, c.issue_date, c.subtotal, c.vat_total, c.total, c.buyer_json, c.lines_json, i.code AS inv
    FROM credit_notes c JOIN invoices i ON i.id = c.invoice_id
    WHERE c.workspace_id = ? AND c.issue_date BETWEEN ? AND ?
  `).all(workspaceId, from, to) as Record<string, any>[] // eslint-disable-line @typescript-eslint/no-explicit-any

  const rows: SalesBookRow[] = [
    ...invoices.map((i) => {
      const b = party(i.buyer_json)
      return {
        date: i.issue_date, kind: 'invoice' as const, code: i.code, ref: null,
        buyer: b?.name ?? i.biz, buyerNui: b ? b.nui : i.vat_id || null, buyerVat: b ? b.vatNumber : i.vat_number || null,
        rates: byRate(i.order_id ? lines.all(i.order_id) : [], rates, 1),
        net: money(i.subtotal), vat: money(i.vat_total), total: money(i.total),
      }
    }),
    ...credits.map((c) => {
      const b = party(c.buyer_json)!
      return {
        date: c.issue_date, kind: 'credit_note' as const, code: c.code, ref: c.inv,
        buyer: b.name, buyerNui: b.nui, buyerVat: b.vatNumber,
        rates: byRate(JSON.parse(c.lines_json), rates, -1),
        net: -money(c.subtotal), vat: -money(c.vat_total), total: -money(c.total),
      }
    }),
  ].sort((a, b) => a.date.localeCompare(b.date) || a.code.localeCompare(b.code))

  const sum = (f: (r: SalesBookRow) => number) => money(rows.reduce((s, r) => s + f(r), 0))
  return {
    from, to, rates,
    rows,
    totals: {
      rates: Object.fromEntries(rates.map((r) => [String(r), { net: sum((x) => x.rates[String(r)]?.net ?? 0), vat: sum((x) => x.rates[String(r)]?.vat ?? 0) }])),
      net: sum((r) => r.net), vat: sum((r) => r.vat), total: sum((r) => r.total),
      invoices: invoices.length, creditNotes: credits.length,
    },
  }
}
