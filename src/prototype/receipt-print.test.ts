// receipt-print.test.ts — the printed fiscal receipt has what ATK's technical
// requirements list (and says TEST / OFFLINE / CANCELLATION when it should).
import { describe, expect, test } from 'vitest'
import type { FiscalReceipt } from '../api.ts'
import { receiptHtml } from './receipt-print.ts'

const base: FiscalReceipt = {
  id: 'r1', code: 'FR-00000042', number: 42, daily_no: 7, kind: 'regular', order_id: 'o1', issued_at: '2026-10-09T09:41:07',
  total: 30.4, mode: 'test', status: 'fiscalized', nuikf: 'TEST-ABCDEF0123456789ABCD', qr: 'eyJ9|MEUC', attempts: 1, last_error: null, cancelled_by: null, ref_receipt_id: null,
  receipt: {
    type: 'regular',
    seller: { nui: '811234567', vatNumber: '330123456', name: 'Dardania Pije sh.p.k.', address: 'Rr. Lidhja e Prizrenit 12', unit: '01', pos: '02' },
    operator: { name: 'Valon Berisha', id: 'u9' },
    items: [
      { name: 'Birra Peja 0.5L × 20', sku: 'BIR-001', qty: 2, unitPrice: 13.248, value: 26.5, vatLetter: 'E', vatRate: 18, discountPct: 8 },
      { name: 'Bukë', sku: 'BUK-1', qty: 3, unitPrice: 1.3, value: 3.9, vatLetter: 'D', vatRate: 8, discountPct: 0 },
    ],
    vat: [{ letter: 'D', rate: 8, base: 3.61, amount: 0.29 }, { letter: 'E', rate: 18, base: 22.46, amount: 4.04 }],
    totalExclVat: 26.07, total: 30.4, payments: [{ method: 'cash', amount: 10 }, { method: 'later', amount: 20.4 }],
    issuedAt: '2026-10-09T09:41:07', dailyNo: 7, number: 42, references: null, efs: 'Magazin EFS 0.1 (not certified)', test: true,
  },
}

describe('fiscal receipt printout', () => {
  const html = receiptHtml(base, '<svg id="qr"></svg>')
  test('seller, unit/POS and operator', () => {
    for (const s of ['Dardania Pije sh.p.k.', 'NUI 811234567', 'VAT no. 330123456', 'Unit 01 · POS 02', 'Operator: Valon Berisha']) expect(html).toContain(s)
  })
  test('each item: "qty X unit price" (4 decimals), name, value with its VAT letter, discount', () => {
    expect(html).toContain('2 X 13.2480')
    expect(html).toContain('26.50 E')
    expect(html).toContain('3.90 D')
    expect(html).toContain('Discount −8%')
  })
  test('total, payments, VAT per letter, total excluding VAT', () => {
    for (const s of ['TOTAL IN EURO', '30.40', 'CASH', 'TO PAY LATER', 'VAT D 8%', '0.29', 'VAT E 18%', '4.04', 'TOTAL EXCLUDING VAT', '26.07']) expect(html).toContain(s)
  })
  test('numbers, date and time, EFS, QR, NUIKF, e-receipt, TEST', () => {
    for (const s of ['FR-00000042', 'ITEMS 2', '09-10-2026 09:41', 'EFS: Magazin EFS 0.1 (not certified)', 'FISCAL RECEIPT NO. 7', '<svg id="qr">', 'NUIKF TEST-ABCDEF0123456789ABCD', 'e-receipt', 'TEST — NOT A VALID FISCAL RECEIPT'])
      expect(html).toContain(s)
    expect(html).not.toContain('OFFLINE')
  })
  test('OFFLINE until it is reported; a cancellation names the receipt it cancels', () => {
    expect(receiptHtml({ ...base, status: 'pending', nuikf: null, qr: null })).toContain('OFFLINE')
    const c = receiptHtml({ ...base, kind: 'cancellation', receipt: { ...base.receipt, type: 'cancellation', references: { number: 41, issuedAt: '2026-10-08T17:00:00', reason: 'wrong customer' } } })
    expect(c).toContain('CANCELLATION RECEIPT')
    expect(c).toContain('Cancels receipt FR-00000041 of 08-10-2026 17:00: wrong customer')
  })
})

test('text on the receipt is printed as text, never as markup', () => {
  const X = '<img src=x onerror=alert(1)>'
  const r = base.receipt
  const html = receiptHtml({ ...base, code: X, nuikf: X, receipt: { ...r,
    seller: { nui: X, vatNumber: X, name: X, address: X, unit: X, pos: X }, operator: { name: X, id: 'u9' }, efs: X, issuedAt: `2026-10-09T${X}`,
    items: [{ ...r.items[0], name: X, qty: X, vatLetter: X, discountPct: X }] as unknown as typeof r.items,
    vat: [{ letter: X, rate: X, base: 1, amount: 1 }] as unknown as typeof r.vat, dailyNo: X as unknown as number,
    references: { number: 41, issuedAt: '2026-10-08T17:00:00', reason: X } } })
  expect(html).not.toMatch(/<img|<script/i)
  expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;')
})

