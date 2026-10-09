// sales-book.ts — the sales book as spreadsheet rows (screens/sales-book.tsx
// downloads them): one per invoice and credit note, taxable amount and VAT per
// rate, then a total row. Amounts with a dot and two decimals, as accounting
// imports expect.

import type { SalesBook } from '../api.ts'
import { t } from '../i18n.ts'

const n2 = (n: number) => n.toFixed(2)

export function salesBookCsv(book: SalesBook): (string | number)[][] {
  const head = [t("Date"), t("Document"), t("Number"), t("Cancels invoice"), t("Buyer"), "NUI", t("VAT number"),
    ...book.rates.flatMap(r => [t("Taxable {rate}%", { rate: r }), t("VAT {rate}%", { rate: r })]), t("Total excl. VAT"), t("VAT"), t("Total")]
  const line = (cells: (string | number)[], rates: SalesBook['rows'][number]['rates'], net: number, vat: number, total: number) =>
    [...cells, ...book.rates.flatMap(r => [n2(rates[String(r)]?.net ?? 0), n2(rates[String(r)]?.vat ?? 0)]), n2(net), n2(vat), n2(total)]
  return [
    head,
    ...book.rows.map(r => line([r.date, r.kind === 'invoice' ? t("Invoice") : t("Credit note"), r.code, r.ref ?? '', r.buyer, r.buyerNui ?? '', r.buyerVat ?? ''], r.rates, r.net, r.vat, r.total)),
    line([t("Total"), '', '', '', '', '', ''], book.totals.rates, book.totals.net, book.totals.vat, book.totals.total),
  ]
}

