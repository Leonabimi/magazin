// @vitest-environment jsdom
// invoice-states.test.tsx — the Invoices screen in the states the other tests
// don't set up: none yet; each tab; a manual invoice and one with no shop name;
// a cancel that is called off, that leaves paid money as credit or cancels the
// order too; a payment from shop credit; an invoice cancelled by a credit note
// or with returns, whose prints fail; undoing a credit payment, or one undone
// meanwhile; and the offline list's tabs, cards and a product it doesn't know.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'
import { mzApp, registerToast } from '../runtime.ts'
import { SEED_ORDERS } from '../data.tsx'

const print = vi.hoisted(() => ({ invoice: vi.fn(async () => {}), creditNote: vi.fn(async () => {}) }))
vi.mock('../invoice-print.ts', async (orig) => ({ ...(await orig<object>()), printInvoice: print.invoice, printCreditNote: print.creditNote }))
const { InvoicesScreen } = await import('./invoices.tsx')

const said: string[] = []
let off = () => {}
afterEach(() => { cleanup(); vi.restoreAllMocks(); mzApp.current = null; off(); said.length = 0 })
const live = () => {
  mzApp.current = { live: true, reload: vi.fn(async () => {}), user: { type: 'owner', company: 'Dardania Pije' } } as never
  off = registerToast((m: string) => { said.push(m); return 1 })
  vi.spyOn(api, 'workspace').mockResolvedValue({ name: 'Dardania Pije', address: 'Rr. Industriale 4, Prishtinë', vat_id: '811234567', phone: '+383 44 111 222', email: 'info@dardania.test' } as never)
  vi.spyOn(api, 'shopCredit').mockResolvedValue({ available: 0, movements: [] })
}
const inv = (code: string, o: Record<string, unknown> = {}) => ({
  id: code, code, order_id: 'o1', order_code: 'ORD-30101', business_id: 'b1', business_name: 'Market Liria', business_email: 'liria@shop.test',
  issue_date: '2026-08-01', due_date: '2026-08-31', subtotal: 84.75, vat_total: 15.25, total: 100, amount_paid: 0,
  amount_credited: 0, credit_used: 0, returns: [], status: 'open', overdue: false, ...o,
})
const rowOf = (code: string) => [...document.querySelectorAll<HTMLElement>('table tbody tr')].find((r) => r.textContent!.includes(code))!

describe('the live Invoices screen', () => {
  test('none yet says so', () => {
    live()
    render(<InvoicesScreen live invoices={[]} orders={[]} setOrders={() => {}} onRefresh={() => {}} />)
    expect(screen.getByText('No invoices yet')).toBeTruthy()
  })

  test('each tab; a manual invoice; one with no shop name; a card opens with Enter', async () => {
    live()
    vi.spyOn(api, 'invoice').mockResolvedValue({ payments: [] } as never)
    const list = [inv('INV-A'), inv('INV-P', { status: 'paid', amount_paid: 100 }), inv('INV-V', { status: 'void' }), inv('INV-M', { order_id: null, order_code: null, business_name: null }), inv('INV-T', { amount_paid: 40 })]
    render(<InvoicesScreen live invoices={list} orders={[]} setOrders={() => {}} onRefresh={() => {}} />)
    const codes = () => [...document.querySelectorAll('table tbody tr')].map((r) => r.querySelector('td')!.textContent)
    fireEvent.click(screen.getByRole('button', { name: /^Paid \(/ }))
    expect(codes()).toEqual(['INV-P'])
    fireEvent.click(screen.getByRole('button', { name: /^Void \(/ }))
    expect(codes()).toEqual(['INV-V'])
    expect(rowOf('INV-V').textContent).toContain('Void')
    fireEvent.click(screen.getByRole('button', { name: /^Open \(/ }))
    expect(codes().sort()).toEqual(['INV-A', 'INV-M', 'INV-T'])
    expect(rowOf('INV-M').textContent).toContain('Manual')
    expect(rowOf('INV-M').textContent).toContain('—')
    expect(rowOf('INV-T').textContent).toContain('Part-paid')
    const card = [...document.querySelectorAll<HTMLElement>('.ocards .ocard')].find((c) => c.textContent!.includes('INV-A'))!
    fireEvent.keyDown(card, { key: 'Enter' })
    expect(await screen.findByRole('button', { name: 'Cancel with credit note' })).toBeTruthy()
  })

  test('cancelling: called off; with money paid (it becomes credit) and the order cancelled too; no reason given', async () => {
    live()
    vi.spyOn(api, 'invoice').mockResolvedValue({ payments: [] } as never)
    const ask = vi.spyOn(window, 'prompt').mockReturnValueOnce(null).mockReturnValueOnce('  ')
    const cancel = vi.spyOn(api, 'voidInvoice').mockResolvedValue({ creditNote: { code: 'CN-2026-00009' }, credited: 40, orderCancelled: true } as never)
    const refresh = vi.fn()
    render(<InvoicesScreen live invoices={[inv('INV-T', { amount_paid: 40 })]} orders={[]} setOrders={() => {}} onRefresh={refresh} />)
    fireEvent.click(rowOf('INV-T'))
    const btn = await screen.findByRole('button', { name: 'Cancel with credit note' })
    fireEvent.click(btn)
    expect(cancel).not.toHaveBeenCalled()
    expect(ask.mock.calls[0][0]).toContain("€40.00 already paid becomes the shop's credit")
    fireEvent.click(btn)
    await waitFor(() => expect(cancel).toHaveBeenCalledWith('INV-T', 'cancelled'))
    expect(said[0]).toBe("INV-T cancelled by credit note CN-2026-00009; order ORD-30101 is cancelled too · €40.00 paid goes to the shop's credit")
    expect(refresh).toHaveBeenCalled()
  })

  test('a payment from shop credit is said as credit used', async () => {
    live()
    vi.mocked(api.shopCredit).mockResolvedValue({ available: 30, movements: [] })
    vi.spyOn(api, 'payInvoice').mockResolvedValue({} as never)
    render(<InvoicesScreen live invoices={[inv('INV-A')]} orders={[]} setOrders={() => {}} onRefresh={() => {}} />)
    const card = [...document.querySelectorAll<HTMLElement>('.ocards .ocard')].find((c) => c.textContent!.includes('INV-A'))!
    fireEvent.click(within(card).getByRole('button', { name: /Record payment/ }))
    const dialog = document.querySelector('.modal') as HTMLElement
    await within(dialog).findByRole('option', { name: /credit/i })
    fireEvent.change(within(dialog).getByRole('combobox'), { target: { value: 'credit' } })
    expect(dialog.textContent).toContain('Ready')
    fireEvent.click([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Record payment')!)
    await waitFor(() => expect(said).toEqual(['€30.00 of shop credit used on INV-A']))
  })

  test('cancelled by a credit note, with returns: the prints that fail say so; the company phone and email show', async () => {
    live()
    vi.spyOn(api, 'invoice').mockResolvedValue({ payments: [] } as never)
    print.creditNote.mockRejectedValue(new Error('The printer is offline'))
    print.invoice.mockRejectedValueOnce(new Error('No paper'))
    const cn = { id: 'cn1', code: 'CN-2026-00003', issue_date: '2026-08-05', reason: 'wrong shop' }
    render(<InvoicesScreen live invoices={[inv('INV-C', { status: 'void', credit_note: cn, returns: [{ id: 'cn2', code: 'CN-2026-00004' }], amount_credited: 10 })]} orders={[]} setOrders={() => {}} onRefresh={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: /^Void \(/ }))
    fireEvent.click(rowOf('INV-C'))
    const doc = await waitFor(() => { const d = document.querySelector<HTMLElement>('.inv-doc'); expect(d).toBeTruthy(); return d! })
    await waitFor(() => expect(doc.textContent).toContain('+383 44 111 222 · info@dardania.test'))
    expect(doc.textContent).toContain('Cancelled by credit note CN-2026-00003')
    for (const b of [...doc.querySelectorAll<HTMLButtonElement>('.inv-credit button')]) fireEvent.click(b)
    fireEvent.click(within(doc).getByRole('button', { name: 'Print / PDF' }))
    await waitFor(() => expect(said).toEqual(expect.arrayContaining(['The printer is offline', 'No paper'])))
  })

  test('undoing: called off; a credit payment gives the credit back; one undone meanwhile says so', async () => {
    live()
    const payments = [{ id: 'p1', method: 'credit', amount: 30, received_on: '2026-08-02', undone_on: null, undo_blocked: null }]
    vi.spyOn(api, 'invoice').mockResolvedValue({ payments } as never)
    const ask = vi.spyOn(window, 'prompt').mockReturnValueOnce(null).mockReturnValue('booked twice')
    const undo = vi.spyOn(api, 'undoPayment').mockRejectedValueOnce(new ApiError(409, 'ALREADY_UNDONE', 'x')).mockResolvedValueOnce({} as never)
    render(<InvoicesScreen live invoices={[inv('INV-P', { status: 'paid', amount_paid: 30, credit_used: 30 })]} orders={[]} setOrders={() => {}} onRefresh={() => {}} />)
    fireEvent.click(rowOf('INV-P'))
    const btn = await screen.findByRole('button', { name: 'Undo' })
    fireEvent.click(btn)
    expect(undo).not.toHaveBeenCalled()
    fireEvent.click(btn)
    await waitFor(() => expect(said).toEqual(['This payment was already undone']))
    fireEvent.click(btn)
    await waitFor(() => expect(said.at(-1)).toBe('Payment of €30.00 undone; the shop credit is back'))
    expect(ask).toHaveBeenCalledTimes(3)
  })
})

describe('the offline Invoices screen', () => {
  test('its tabs, a card opened with Enter, and a line whose product is not in the catalog any more', () => {
    const orders = SEED_ORDERS.map((o, i) => i === 0 ? { ...o, lines: [...o.lines, { sku: 'GONE-1', name: 'Old product', qty: 1, price: 5 }], client: { ...o.client, contact: '', email: '' } } : o)
    render(<InvoicesScreen orders={orders} setOrders={() => {}} />)
    const count = () => document.querySelectorAll('table tbody tr').length
    const all = count()
    for (const tab of [/^Drafts/, /^Open/, /^Paid/]) { fireEvent.click(screen.getByRole('button', { name: tab })); expect(count()).toBeLessThanOrEqual(all) }
    fireEvent.click(screen.getByRole('button', { name: /^All/ }))
    const mine = [...document.querySelectorAll<HTMLElement>('.ocards .ocard')]
    for (const card of [mine.find((c) => c.textContent!.includes(orders[0].id)), ...mine.slice(0, 3)].filter(Boolean) as HTMLElement[]) {
      fireEvent.keyDown(card, { key: 'Enter' })
      const doc = document.querySelector('.inv-doc')
      if (doc) { expect(doc.textContent).toBeTruthy(); fireEvent.click(document.querySelector('.modal-bg')!) }
    }
  })
})
