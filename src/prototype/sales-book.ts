// sales-book.ts — the sales and purchase books as spreadsheet rows
// (screens/sales-book.tsx downloads them): one per document, taxable amount
// and VAT per rate, then a total row. Amounts with a dot and two decimals, as accounting
// imports expect.

import type { PurchaseBook, SalesBook } from '../api.ts'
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


export function purchaseBookCsv(book: PurchaseBook): (string | number)[][] {
  const head = [t("Date"), t("Supplier"), "NUI", t("VAT number"), t("Invoice number"),
    ...book.rates.flatMap(r => [t("Taxable {rate}%", { rate: r }), t("VAT {rate}%", { rate: r })]), t("Total excl. VAT"), t("VAT"), t("Total")]
  const amounts = (rates: PurchaseBook['rows'][number]['rates'], net: number, vat: number, total: number) =>
    [...book.rates.flatMap(r => [n2(rates[String(r)]?.net ?? 0), n2(rates[String(r)]?.vat ?? 0)]), n2(net), n2(vat), n2(total)]
  return [
    head,
    ...book.rows.map(r => [r.date, r.supplier, r.supplierNui ?? '', r.supplierVat ?? '', r.number, ...amounts(r.rates, r.net, r.vat, r.total)]),
    [t("Total"), '', '', '', '', ...amounts(book.totals.rates, book.totals.net, book.totals.vat, book.totals.total)],
  ]
}
