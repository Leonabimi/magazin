// @vitest-environment jsdom
// invoices.test.tsx — the owner's Invoices page: overdue follows the server's
// flag (part-paid or not, like the dashboard), cancelling an invoice by credit
// note happens once however often the button is pressed, and a payment booked by
// mistake is undone with a reason (or says why it can't be). And the
// offline Invoices screen (#68): on phones each invoice is a card (customer,
// codes, total, status) that opens the invoice; wider screens keep the table.
// Payments from a phone card, and what is said when the server refuses.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'
import { mzApp, registerToast } from '../runtime.ts'
import { SEED_ORDERS, sampleInvoiceOf } from '../data.tsx'
import { InvoicesScreen } from './invoices.tsx'

afterEach(() => { cleanup(); vi.restoreAllMocks(); mzApp.current = null })

const inv = (code: string, o: Record<string, unknown>) => ({
  id: code, code, order_id: null, order_code: null, business_id: 'b1', business_name: `Shop ${code}`,
  issue_date: '2026-08-01', due_date: '2026-08-31', subtotal: 0, vat_total: 0, total: 100, amount_paid: 0,
  amount_credited: 0, credit_used: 0, returns: [], status: 'open', overdue: false, ...o,
})
const LIST = [
  inv('INV-A', { total: 100, overdue: true }),                        // overdue, nothing paid
  inv('INV-B', { total: 100, amount_paid: 40, overdue: true }),       // overdue and part-paid: €60 late
  inv('INV-C', { total: 50, amount_paid: 10, due_date: '2026-12-31' }), // part-paid, not due yet
  inv('INV-D', { total: 70, amount_paid: 70, status: 'paid' }),
]

describe('Invoices: overdue', () => {
  test('a part-paid invoice past its due date counts as overdue, sorts as late and says so', async () => {
    vi.spyOn(api, 'workspace').mockResolvedValue({ name: 'Dardania Pije' })
    render(<InvoicesScreen live invoices={LIST} orders={[]} setOrders={() => {}} onRefresh={() => {}} />)
    const kpi = [...document.querySelectorAll('.kpi')].find((k) => k.textContent!.startsWith('Overdue'))!
    expect(kpi.querySelector('.kpi-val')!.textContent).toBe('€160')                 // 100 + the 60 still due on B
    const rows = [...document.querySelectorAll('table tbody tr')].map((r) => r.querySelector('td')!.textContent)
    expect(rows.slice(0, 2).sort()).toEqual(['INV-A', 'INV-B'])                     // the late ones first
    const pill = (code: string) => [...document.querySelectorAll('table tbody tr')].find((r) => r.textContent!.includes(code))!.querySelector('.pill, [class*="pill"]')?.textContent
    expect(pill('INV-B')).toBe('Overdue · part-paid')
    expect(pill('INV-A')).toBe('Overdue')
    expect(pill('INV-C')).toBe('Part-paid')
    await waitFor(() => expect(api.workspace).toHaveBeenCalled())
  })
})

describe('Invoices: cancel with a credit note', () => {
  test('a double press asks once and cancels once', async () => {
    mzApp.current = { live: true, reload: vi.fn(async () => {}), user: { type: 'owner' } } as never
    vi.spyOn(api, 'workspace').mockResolvedValue({ name: 'Dardania Pije' })
    vi.spyOn(api, 'invoice').mockResolvedValue({ payments: [] })
    const ask = vi.spyOn(window, 'prompt').mockReturnValue('wrong shop')
    let finish: (v: unknown) => void = () => {}
    const cancel = vi.spyOn(api, 'voidInvoice').mockReturnValue(new Promise((r) => { finish = r }) as never)
    render(<InvoicesScreen live invoices={LIST} orders={[]} setOrders={() => {}} onRefresh={() => {}} />)
    fireEvent.click([...document.querySelectorAll('table tbody tr')].find((r) => r.textContent!.includes('INV-A'))!)
    const btn = await screen.findByRole('button', { name: 'Cancel with credit note' })
    fireEvent.click(btn); fireEvent.click(btn)
    expect(ask).toHaveBeenCalledOnce()
    expect(cancel).toHaveBeenCalledOnce()
    await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(true))
    finish({ creditNote: { code: 'CN-2026-00001' }, credited: 0 })
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Cancel with credit note' })).toBeNull())
  })
})

const invoiced = SEED_ORDERS.filter((o) => ['approved', 'picking', 'delivery', 'delivered'].includes(o.stage))
// The sample's invoice number; an approved order has none yet (a draft).
const codeOf = (o: { id: string }) => sampleInvoiceOf(o.id)?.code ?? `INV-${o.id.replace('ORD-', '')}`

describe('offline Invoices on a phone', () => {
  test('one card per invoice, with its customer, codes and total', () => {
    const { container } = render(<InvoicesScreen orders={SEED_ORDERS} setOrders={() => {}} />)
    const cards = container.querySelectorAll('.ocards.only-phone .ocard')
    expect(cards.length).toBe(invoiced.length)
    const first = within(cards[0] as HTMLElement)
    const o = invoiced[0]
    expect(first.getByText(o.client.name)).toBeTruthy()
    expect(cards[0].textContent).toContain(codeOf(o))
    expect(cards[0].textContent).toContain(o.id)
    // The table is still there for wider screens.
    expect(container.querySelector('.tbl-scroll.only-wide table')).toBeTruthy()
  })

  test('tapping a card opens that invoice', () => {
    const { container } = render(<InvoicesScreen orders={SEED_ORDERS} setOrders={() => {}} />)
    fireEvent.click(container.querySelector('.ocards .ocard')!)
    expect(screen.getAllByText(codeOf(invoiced[0])).length).toBeGreaterThan(1)
  })
})

describe('Invoices: undo a payment', () => {
  const PAYMENTS = [
    { id: 'p1', method: 'transfer', amount: 70, received_on: '2026-08-02', reference: 'PAG-1', undone_on: null, undo_blocked: null },
    { id: 'p2', method: 'cash', amount: 30, received_on: '2026-08-01', undone_on: null, undo_blocked: 'UNDO_TOO_LATE' },
    { id: 'p3', method: 'card', amount: 20, received_on: '2026-08-01', undone_on: '2026-08-01', undo_reason: 'wrong shop', undone_by: 'Nuria', undo_blocked: 'ALREADY_UNDONE' },
  ]
  const open = async () => {
    const reload = vi.fn(async () => {})
    mzApp.current = { live: true, reload, user: { type: 'employee', permissions: ['fin.payment'] } } as never
    vi.spyOn(api, 'workspace').mockResolvedValue({ name: 'Dardania Pije' })
    vi.spyOn(api, 'invoice').mockResolvedValue({ payments: PAYMENTS })
    const refresh = vi.fn()
    render(<InvoicesScreen live invoices={LIST} orders={[]} setOrders={() => {}} onRefresh={refresh} />)
    fireEvent.click([...document.querySelectorAll('table tbody tr')].find((r) => r.textContent!.includes('INV-D'))!)
    await screen.findByText(/PAG-1/)
    return { reload, refresh }
  }

  test('only the payment that may be undone has the button; the others say why not, or when it was undone', async () => {
    await open()
    expect(screen.getAllByRole('button', { name: 'Undo' })).toHaveLength(1)
    expect(screen.getByText('Only the Owner can undo it after the day it was recorded')).toBeTruthy()
    const undone = document.querySelector('.inv-pay.is-undone')!
    expect(undone.textContent).toContain('wrong shop')
    expect(undone.textContent).toContain('Nuria')
  })

  test('a reason is required; then it is undone once, and every screen reloads', async () => {
    const { reload, refresh } = await open()
    const ask = vi.spyOn(window, 'prompt').mockReturnValueOnce('  ').mockReturnValue('booked twice')
    let finish: (v: unknown) => void = () => {}
    const undo = vi.spyOn(api, 'undoPayment').mockReturnValue(new Promise((r) => { finish = r }) as never)
    const btn = screen.getByRole('button', { name: 'Undo' })
    fireEvent.click(btn)
    expect(undo).not.toHaveBeenCalled()             // no reason: nothing sent
    fireEvent.click(btn); fireEvent.click(btn)
    expect(ask).toHaveBeenCalledTimes(2)
    expect(undo).toHaveBeenCalledExactlyOnceWith('p1', 'booked twice')
    finish({ ok: true })
    await waitFor(() => expect(refresh).toHaveBeenCalled())
    expect(reload).toHaveBeenCalled()
  })

  test("the server's refusal is said in words", async () => {
    const said = vi.fn()
    const unregister = registerToast(said)
    await open()
    vi.spyOn(window, 'prompt').mockReturnValue('typo')
    vi.spyOn(api, 'undoPayment').mockRejectedValue(Object.assign(new Error('x'), { code: 'CASH_COUNTED' }))
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(said).toHaveBeenCalledWith("The driver's cash for that day is counted", { kind: 'danger' }))
    unregister()
  })
})

describe('Invoices: payments and refusals', () => {
  const live = () => {
    mzApp.current = { live: true, reload: vi.fn(async () => {}), user: { type: 'owner' } } as never
    vi.spyOn(api, 'workspace').mockResolvedValue({ name: 'Dardania Pije' })
    vi.spyOn(api, 'invoice').mockResolvedValue({ payments: [] })
    vi.spyOn(api, 'shopCredit').mockResolvedValue({ available: 0, movements: [] })
  }
  const said: string[] = []
  const listen = () => { said.length = 0; return registerToast((m: string) => { said.push(m); return 1 }) }

  test('a payment recorded from a phone card; one the server refuses is said in words', async () => {
    live()
    const off = listen()
    const refresh = vi.fn()
    const pay = vi.spyOn(api, 'payInvoice').mockResolvedValueOnce({} as never).mockRejectedValueOnce(new ApiError(422, 'OVERPAID', 'That is more than is still due'))
    render(<InvoicesScreen live invoices={LIST} orders={[]} setOrders={() => {}} onRefresh={refresh} />)
    const card = [...document.querySelectorAll<HTMLElement>('.ocards.only-phone .ocard')].find((c) => c.textContent!.includes('INV-A'))!
    for (let i = 0; i < 2; i++) {
      fireEvent.click(within(card).getByRole('button', { name: /Record payment/ }))
      const dialog = document.querySelector('.modal')!
      fireEvent.click([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Record payment')!)
      await waitFor(() => expect(said).toHaveLength(i + 1))
    }
    expect(pay.mock.calls[0].slice(0, 2)).toEqual(['INV-A', '100.00'])
    expect(said).toEqual(['Payment of €100.00 recorded', 'That is more than is still due'])
    expect(refresh).toHaveBeenCalledTimes(1)
    off()
  })

  test('a cancel the server refuses is said in words, and can be tried again', async () => {
    live()
    const off = listen()
    vi.spyOn(window, 'prompt').mockReturnValue('wrong shop')
    vi.spyOn(api, 'voidInvoice').mockRejectedValue(new ApiError(422, 'ALREADY_VOID', 'This invoice is already cancelled'))
    render(<InvoicesScreen live invoices={LIST} orders={[]} setOrders={() => {}} onRefresh={() => {}} />)
    fireEvent.click([...document.querySelectorAll('table tbody tr')].find((r) => r.textContent!.includes('INV-A'))!)
    const btn = await screen.findByRole('button', { name: 'Cancel with credit note' })
    fireEvent.click(btn)
    await waitFor(() => expect(said).toEqual(['This invoice is already cancelled']))
    expect((btn as HTMLButtonElement).disabled).toBe(false)
    off()
  })

  test('offline, the table\'s View opens the invoice', () => {
    render(<InvoicesScreen orders={SEED_ORDERS} setOrders={() => {}} />)
    const row = document.querySelector<HTMLElement>('table tbody tr')!
    const code = row.querySelector('td')!.textContent!
    fireEvent.click(within(row).getByRole('button', { name: 'View' }))
    expect(document.querySelector('.inv-doc')!.textContent).toContain(code)
  })
})
