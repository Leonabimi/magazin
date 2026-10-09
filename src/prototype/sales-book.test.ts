// sales-book.test.ts — the sales book CSV: a column pair per VAT rate, credit
// notes negative, a total row, amounts with two decimals.
import { expect, test } from 'vitest'
import type { SalesBook } from '../api.ts'
import { salesBookCsv } from './sales-book.ts'

const book: SalesBook = {
  from: '2026-09-01', to: '2026-09-30', rates: [18, 8, 0],
  rows: [
    { date: '2026-09-02', kind: 'invoice', code: 'INV-2026-00001', ref: null, buyer: 'Market Liria', buyerNui: '810000100', buyerVat: '330000001',
      rates: { '18': { net: 100, vat: 18 }, '8': { net: 10, vat: 0.8 }, '0': { net: 0, vat: 0 } }, net: 110, vat: 18.8, total: 128.8 },
    { date: '2026-09-05', kind: 'credit_note', code: 'CN-2026-00001', ref: 'INV-2026-00001', buyer: 'Market Liria', buyerNui: '810000100', buyerVat: null,
      rates: { '18': { net: -100, vat: -18 }, '8': { net: -10, vat: -0.8 }, '0': { net: 0, vat: 0 } }, net: -110, vat: -18.8, total: -128.8 },
  ],
  totals: { rates: { '18': { net: 0, vat: 0 }, '8': { net: 0, vat: 0 }, '0': { net: 0, vat: 0 } }, net: 0, vat: 0, total: 0, invoices: 1, creditNotes: 1 },
}

test('header, one row per document, and a total row', () => {
  const rows = salesBookCsv(book)
  expect(rows[0]).toEqual(['Date', 'Document', 'Number', 'Cancels invoice', 'Buyer', 'NUI', 'VAT number',
    'Taxable 18%', 'VAT 18%', 'Taxable 8%', 'VAT 8%', 'Taxable 0%', 'VAT 0%', 'Total excl. VAT', 'VAT', 'Total'])
  expect(rows[1]).toEqual(['2026-09-02', 'Invoice', 'INV-2026-00001', '', 'Market Liria', '810000100', '330000001',
    '100.00', '18.00', '10.00', '0.80', '0.00', '0.00', '110.00', '18.80', '128.80'])
  expect(rows[2].slice(1, 4)).toEqual(['Credit note', 'CN-2026-00001', 'INV-2026-00001'])
  expect(rows[2][8]).toBe('-18.00')
  expect(rows[3][0]).toBe('Total')
  expect(rows[3].at(-1)).toBe('0.00')
  expect(rows).toHaveLength(4)
})
