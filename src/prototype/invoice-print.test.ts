// invoice-print.test.ts — the printed tax invoice and credit note carry what
// Kosovo's VAT law (Law No. 05/L-037, Art. 45) requires.
import { describe, expect, test } from 'vitest'
import { creditNoteHtml, invoiceHtml } from './invoice-print.ts'

const seller = { name: 'Dardania Pije sh.p.k.', vat_id: '811234567', vat_number: '330123456', address: 'Rr. Lidhja e Prizrenit 12, Prishtinë', iban: 'XK051212012345678906', invoice_note: 'Regjistruar në ARBK' }
const customer = { name: 'Market Liria', address: 'Rr. Agim Ramadani 15', city: 'Prishtinë', nui: '810000100', vatNumber: '330999111' }
const invoice = {
  code: 'INV-2026-00042', order_code: 'ORD-30157', status: 'open', issue_date: '2026-10-08', supply_date: '2026-10-10', due_date: '2026-11-07',
  subtotal: 110.17, vat_total: 19.83, total: 130, amount_paid: 0, balance: 130, business_name: 'Old Name', credit_note: null,
}
const lines = [
  { description: 'Birra Peja 0.5L × 20', sku: 'BIR-001', qty: 10, unit_price: 13.25, vat_rate: 18, line_total: 132.5, discount_pct: 8 },
  { description: 'Bukë', sku: 'BUK-1', qty: 1, unit_price: 1, vat_rate: 0, line_total: 1, discount_pct: 0 },
]

describe('tax invoice', () => {
  const html = invoiceHtml({ invoice, lines, payments: [], supplier: seller, customer })
  test('seller and buyer: name, address, fiscal number and VAT number (Art. 45 §1.3–1.5)', () => {
    for (const s of ['Dardania Pije sh.p.k.', 'NUI 811234567', 'VAT no. 330123456', 'Rr. Lidhja e Prizrenit 12',
      'Market Liria', 'NUI 810000100', 'VAT no. 330999111', 'Rr. Agim Ramadani 15, Prishtinë']) expect(html).toContain(s)
  })
  test('the frozen customer is printed, not the current business name', () => {
    expect(html).not.toContain('Old Name')
  })
  test('sequential number, issue date, date of supply, due date (§1.1, 1.2, 1.7)', () => {
    expect(html).toContain('INV-2026-00042')
    expect(html).toMatch(/Issued 8 Oct 2026/)
    expect(html).toMatch(/Date of supply 10 Oct 2026/)
    expect(html).toMatch(/Due 7 Nov 2026/)
  })
  test('unit price excluding VAT, the rate, the discount, VAT per rate (§1.8–1.10)', () => {
    expect(html).toContain('€11.23')           // 13.25 / 1.18
    expect(html).toContain('volume discount 8%')
    expect(html).toContain('Taxable at 18%')
    expect(html).toContain('VAT 0%')
  })
  test('0% lines cite the legal basis of the exemption (§1.11)', () => {
    expect(html).toContain('Law No. 05/L-037')
    expect(invoiceHtml({ invoice, lines: [lines[0]], payments: [], supplier: seller, customer })).not.toContain('Law No. 05/L-037')
    expect(invoiceHtml({ invoice, lines, payments: [], supplier: { ...seller, exempt_note: 'Neni 27 i Ligjit' }, customer })).toContain('Neni 27 i Ligjit')
  })
  test('a cancelled invoice names its credit note', () => {
    const v = invoiceHtml({ invoice: { ...invoice, status: 'void', credit_note: { code: 'CN-2026-00003', issue_date: '2026-10-09', reason: 'wrong prices' } }, lines, payments: [], supplier: seller, customer })
    expect(v).toContain('Cancelled by credit note CN-2026-00003 on 9 Oct 2026: wrong prices')
  })
})

describe('credit note', () => {
  test('its own number, the invoice it cancels, the reason, negative amounts', () => {
    const html = creditNoteHtml({
      creditNote: { code: 'CN-2026-00003', invoice_code: 'INV-2026-00042', invoice_date: '2026-10-08', issue_date: '2026-10-09', reason: 'wrong prices', subtotal: 110.17, vat_total: 19.83, total: 130 },
      lines, seller: { name: seller.name, nui: seller.vat_id, vatNumber: seller.vat_number, address: seller.address }, buyer: customer,
    })
    for (const s of ['Credit note CN-2026-00003', 'Cancels invoice INV-2026-00042 of 8 Oct 2026', 'wrong prices', '−€130.00', 'NUI 810000100', 'VAT no. 330123456'])
      expect(html).toContain(s)
  })
})
