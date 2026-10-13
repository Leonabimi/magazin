// @vitest-environment jsdom
// invoices.test.tsx — the owner's Invoices page: overdue follows the server's
// flag (part-paid or not, like the dashboard), and cancelling an invoice by
// credit note happens once however often the button is pressed. And the
// offline Invoices screen (#68): on phones each invoice is a card (customer,
// codes, total, status) that opens the invoice; wider screens keep the table.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import api from '../../api.ts'
import { mzApp } from '../runtime.ts'
import { SEED_ORDERS } from '../data.tsx'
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

describe('offline Invoices on a phone', () => {
  test('one card per invoice, with its customer, codes and total', () => {
    const { container } = render(<InvoicesScreen orders={SEED_ORDERS} setOrders={() => {}} />)
    const cards = container.querySelectorAll('.ocards.only-phone .ocard')
    expect(cards.length).toBe(invoiced.length)
    const first = within(cards[0] as HTMLElement)
    const o = invoiced[0]
    expect(first.getByText(o.client.name)).toBeTruthy()
    expect(cards[0].textContent).toContain(`INV-${o.id.replace('ORD-', '')}`)
    expect(cards[0].textContent).toContain(o.id)
    // The table is still there for wider screens.
    expect(container.querySelector('.tbl-scroll.only-wide table')).toBeTruthy()
  })

  test('tapping a card opens that invoice', () => {
    const { container } = render(<InvoicesScreen orders={SEED_ORDERS} setOrders={() => {}} />)
    fireEvent.click(container.querySelector('.ocards .ocard')!)
    expect(screen.getAllByText(`INV-${invoiced[0].id.replace('ORD-', '')}`).length).toBeGreaterThan(1)
  })
})
