// invoice-print.test.ts — the printed tax invoice and credit note carry what
// Kosovo's VAT law (Law No. 05/L-037, Art. 45) requires; the account statement
// (kartela) prints and exports every line with its balance; each kind of statement
// line in words, with what it lacks left out; Magazin's own invoice with VAT, void, or
// without bank details.
import { describe, expect, test } from 'vitest'
import { balanceText, closingText, creditNoteHtml, invoiceHtml, methodName, statementCsv, statementHtml, statementText, subscriptionInvoiceHtml } from './invoice-print.ts'
import type { Statement } from '../api.ts'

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
  test('an undone payment is printed struck through, with the day of the undo', () => {
    const paid = invoiceHtml({ invoice, lines, supplier: seller, customer, payments: [
      { received_on: '2026-10-01', method: 'transfer', amount: 40, undone_on: '2026-10-02' },
      { received_on: '2026-10-03', method: 'cash', amount: 10, undone_on: null }] })
    expect(paid).toMatch(/undone [^<]*<\/td><td class="n"><s>[^<]*40\.00<\/s>/)
    expect(paid).not.toMatch(/<s>[^<]*10\.00/)
  })
  test('a cancelled invoice names its credit note', () => {
    const v = invoiceHtml({ invoice: { ...invoice, status: 'void', credit_note: { code: 'CN-2026-00003', issue_date: '2026-10-09', reason: 'wrong prices' } }, lines, payments: [], supplier: seller, customer })
    expect(v).toContain('Cancelled by credit note CN-2026-00003 on 9 Oct 2026: wrong prices')
  })
})

test('the payments on a printed invoice name their method; shop credit is not called money', () => {
  const html = invoiceHtml({ invoice: { ...invoice, amount_paid: 30, balance: 100 }, lines, payments: [{ received_on: '2026-10-09', method: 'credit', amount: 20 }, { received_on: '2026-10-09', method: 'transfer', reference: 'B-1', amount: 10 }], supplier: seller, customer })
  expect(html).toContain('Shop credit')
  expect(html).toContain('Bank transfer · B-1')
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

describe('account statement (kartela)', () => {
  const st: Statement = {
    business: { id: 'b1', name: 'Market Liria', address: 'Rr. Agim Ramadani 15', city: 'Prishtinë', nui: '810000100', paymentTermsDays: 30 },
    from: '2026-01-01', to: '2026-10-10', opening: 50, closing: 162.4, asOf: '2026-10-10',
    totals: { debit: 312.4, credit: 200 },
    lines: [
      { date: '2026-09-12', kind: 'invoice', code: 'INV-2026-00041', ref: null, method: null, debit: 312.4, credit: 0, balance: 362.4 },
      { date: '2026-09-12', kind: 'credit_note', code: 'CN-2026-00003', ref: 'INV-2026-00041', method: null, debit: 0, credit: 18, balance: 344.4 },
      { date: '2026-09-20', kind: 'payment', code: '', ref: 'INV-2026-00041', method: 'transfer', debit: 0, credit: 182, balance: 162.4 },
    ],
    aging: { notDue: 100, d1_30: 62.4, d31_60: 0, d61_90: 0, d90: 0 },
  }
  test('each line says what it is', () => {
    expect(st.lines.map(statementText)).toEqual(['Invoice', 'Credit note for INV-2026-00041', 'Payment · Bank transfer · INV-2026-00041'])
  })
  test('the printout has the shop, the period, every line, the balances and the unpaid by age', () => {
    const html = statementHtml(st, 'Dardania Pije sh.p.k.')
    for (const x of ['Dardania Pije sh.p.k.', 'Market Liria', 'NUI 810000100', 'Account statement', 'INV-2026-00041', 'CN-2026-00003',
      'Opening balance', 'Closing balance', 'Not yet due', '1–30 days']) expect(html).toContain(x)
  })
  test('shop credit: used on an invoice, paid back, and a balance below zero said in words', () => {
    const inCredit: Statement = { ...st, closing: -20, lines: [
      { date: '2026-10-01', kind: 'credit_applied', code: '', ref: 'INV-2026-00050', method: 'credit', debit: 0, credit: 0, amount: 30, balance: -25 },
      { date: '2026-10-02', kind: 'refund', code: '', ref: 'R-1', method: 'cash', debit: 5, credit: 0, balance: -20 },
      { date: '2026-10-03', kind: 'payment', code: '', ref: 'ORD-30160', method: 'cash', debit: 0, credit: 0.5, balance: -20.5 }] }
    expect(inCredit.lines.map(statementText)).toEqual(['Paid from shop credit · INV-2026-00050 · €30.00', 'Shop credit paid back · Cash · R-1', 'Payment · Cash · ORD-30160'])
    expect([balanceText(12), balanceText(-20), closingText(-20), closingText(0)]).toEqual(['€12.00', '€20.00 in credit', 'In credit: €20.00', '€0.00'])
    const html = statementHtml(inCredit, 'Dardania Pije sh.p.k.')
    expect(html).toContain('In credit: €20.00')
    expect(html).toContain('Dardania Pije sh.p.k. owes Market Liria €20.00')
    expect(statementCsv(inCredit).at(-1)?.[2]).toBe('Closing balance · In credit: €20.00')
  })
  test('a payment undone: a debit on the day of the undo; from shop credit, the credit given back', () => {
    const undone = [
      { date: '2026-10-04', kind: 'payment_undone' as const, code: '', ref: 'INV-2026-00051', method: 'transfer', debit: 40, credit: 0, balance: 40 },
      { date: '2026-10-04', kind: 'payment_undone' as const, code: '', ref: 'INV-2026-00050', method: 'credit', debit: 0, credit: 0, amount: 30, balance: 40 }]
    expect(undone.map(statementText)).toEqual(['Payment undone · Bank transfer · INV-2026-00051', 'Payment from shop credit undone · INV-2026-00050 · €30.00'])
  })
  test('the CSV starts with the opening balance and ends with the closing one', () => {
    const rows = statementCsv(st)
    expect(rows[1]).toEqual(['2026-01-01', '', 'Opening balance', '', '', '50.00'])
    expect(rows[2]).toEqual(['2026-09-12', 'INV-2026-00041', 'Invoice', '312.40', '', '362.40'])
    expect(rows.at(-1)).toEqual(['2026-10-10', '', 'Closing balance', '312.40', '200.00', '162.40'])
  })
})

describe('text people typed is printed as text', () => {
  const X = '<img src=x onerror=alert(1)>'
  const safe = (html: string) => { expect(html).not.toMatch(/<img|<script/i); expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;') }
  test('invoice: parties, lines, payments, notes, codes, numbers and dates', () => {
    const co = { ...seller, name: X, address: X, vat_id: X, vat_number: X, phone: X, email: X, iban: X, invoice_note: X, exempt_note: X }
    const inv = { ...invoice, code: X, order_code: X, status: X, issue_date: X, supply_date: X, due_date: X, credit_note: { code: X, issue_date: X, reason: X } }
    const bad = [{ description: X, sku: X, qty: X, unit_price: 1, vat_rate: X, line_total: 1, discount_pct: 0 }, { ...lines[1], vat_rate: 0 }]
    const html = invoiceHtml({ invoice: inv, lines: bad, payments: [{ received_on: X, method: X, reference: X, amount: 1 }], supplier: co,
      customer: { name: X, address: X, city: X, nui: X, vatNumber: X } }, X)
    safe(html)
    safe(invoiceHtml({ invoice: { ...invoice, business_name: X, business_address: X, business_city: X, business_vat_id: X }, lines: [{ ...lines[0], vat_rate: X }], payments: [], supplier: {} }, X))
  })
  test('credit note and statement', () => {
    safe(creditNoteHtml({ creditNote: { code: X, invoice_code: X, invoice_date: X, issue_date: X, reason: X, subtotal: 1, vat_total: 0, total: 1 },
      lines: [{ description: X, sku: X, qty: X, line_total: 1, vat_rate: X }], seller: { name: X, nui: X, vatNumber: X, address: X }, buyer: { name: X, nui: X, vatNumber: X, address: X, city: X } }))
    const st = { business: { id: 'b1', name: X, address: X, city: X, nui: X, paymentTermsDays: 30 }, from: X, to: X, opening: 0, closing: 0, asOf: X,
      totals: { debit: 0, credit: 0 }, lines: [{ date: X, kind: 'payment', code: X, ref: X, method: X, debit: 0, credit: 1, balance: 0 }],
      aging: { notDue: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90: 0 } } as unknown as Statement
    safe(statementHtml(st, X))
  })
})


describe('statement lines in words, with what they lack left out', () => {
  const line = (o: Record<string, unknown>) => ({ date: '2026-10-01', kind: 'payment', code: null, ref: null, method: null, debit: 0, credit: 0, balance: 0, ...o }) as Statement['lines'][number]
  test('every kind', () => {
    expect(statementText(line({ kind: 'invoice' }))).toBe('Invoice')
    expect(statementText(line({ kind: 'credit_note' }))).toBe('Credit note for ')
    expect(statementText(line({ kind: 'credit_applied' }))).toBe('Paid from shop credit · €0.00')
    expect(statementText(line({ kind: 'credit_applied', ref: 'INV-1', amount: 5 }))).toBe('Paid from shop credit · INV-1 · €5.00')
    expect(statementText(line({ kind: 'refund' }))).toBe('Shop credit paid back')
    expect(statementText(line({ kind: 'refund', method: 'cash', ref: 'R-1' }))).toBe('Shop credit paid back · Cash · R-1')
    expect(statementText(line({ kind: 'correction' }))).toBe('Cash entered by mistake, taken back')
    expect(statementText(line({ kind: 'correction', ref: 'ORD-1' }))).toBe('Cash entered by mistake, taken back · ORD-1')
    expect(statementText(line({ kind: 'payment_undone', method: 'credit' }))).toBe('Payment from shop credit undone · €0.00')
    expect(statementText(line({ kind: 'payment_undone', method: 'card', ref: 'INV-2' }))).toBe('Payment undone · Card · INV-2')
    expect(statementText(line({ kind: 'payment_undone' }))).toBe('Payment undone')
    expect(statementText(line({}))).toBe('Payment')
    expect(methodName('barter')).toBe('barter')
    expect(methodName(null)).toBe('')
  })
})

describe('an invoice with returned goods credited', () => {
  test('lists the credit notes and takes the amount off', () => {
    const html = invoiceHtml({ invoice: { ...invoice, amount_credited: 12.5, returns: [{ code: 'CN-2026-00004' }, { code: 'CN-2026-00005' }] }, lines, payments: [], supplier: seller, customer }, 'Dardania')
    expect(html).toContain('Returned goods credited (CN-2026-00004, CN-2026-00005)')
    expect(html).toContain('−€12.50')
    expect(invoiceHtml({ invoice: { ...invoice, amount_credited: 3, returns: undefined }, lines, payments: [], supplier: seller, customer }, 'D')).toContain('Returned goods credited ()')
  })
})

describe("Magazin's own invoice", () => {
  const payTo = { name: 'Magazin sh.p.k.', address: 'Prishtinë', nui: '811111111', email: 'billing@magazin.test', bank: 'Banka Test', iban: 'XK051212012345678906', vatRate: 18 }
  const inv = { id: 'i1', number: 'MZ-2026-0007', workspace_id: 'w1', buyer: { name: 'Dardania Pije', address: 'Prishtinë', nui: '810000000', email: 'p@d.test' },
    period_from: '2026-11-01', period_to: '2026-11-30', amount: 59, vat_rate: 18, issued_on: '2026-10-25', due_on: '2026-11-01', status: 'open' as const, paid_on: null, void_reason: null }
  test('with VAT: the taxable amount and the VAT; paid: the date; the bank', () => {
    const html = subscriptionInvoiceHtml({ ...inv, status: 'paid', paid_on: '2026-11-02' }, payTo)
    expect(html).toContain('Taxable amount')
    expect(html).toContain('VAT 18%')
    expect(html).toContain('50.00')
    expect(html).toContain('Paid 2 Nov 2026')
    expect(html).toContain('IBAN XK05 1212 0123 4567 8906 · Banka Test')
  })
  test('void with its reason; no VAT, no name, no bank, no tax id', () => {
    const html = subscriptionInvoiceHtml({ ...inv, vat_rate: 0, status: 'void', void_reason: 'sent twice' }, { ...payTo, name: '', nui: '', iban: '', bank: '', vatRate: 0 })
    expect(html).toContain('Void · sent twice')
    expect(html).toContain('<b>Magazin</b>')
    expect(html).not.toContain('Taxable amount')
    expect(html).not.toContain('IBAN')
    expect(subscriptionInvoiceHtml({ ...inv, status: 'void' }, { ...payTo, bank: '' })).toContain('IBAN XK05 1212 0123 4567 8906</div>')
    expect(subscriptionInvoiceHtml({ ...inv, status: 'weird' as never }, payTo)).toContain('weird')
  })
})
