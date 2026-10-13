// @vitest-environment jsdom
// shop-credit.test.tsx — money we owe a shop, as people use it: the payment
// dialog offering the shop's credit (never choosing it, booking once), the credit dialog (use it on an invoice,
// pay it back), the shop's own Account panel, Finance's list of shops in
// credit, and a statement that ends in credit.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api from '../../api.ts'
import type { ShopCredit, Statement } from '../../api.ts'
import { mzApp } from '../runtime.ts'
import { PaymentModal } from './invoices.tsx'
import { ShopCreditDialog, ShopCreditPanel, ShopsInCredit } from './shop-credit.tsx'
import { StatementDialog } from './statement.tsx'

afterEach(() => { cleanup(); vi.restoreAllMocks(); mzApp.current = null })

const signedIn = (user: Record<string, unknown>) => { mzApp.current = { live: true, reload: vi.fn(async () => {}), user } as never }
const credit = (available: number): ShopCredit => ({
  available,
  movements: [
    { id: 'm2', kind: 'applied', amount: -10, on: '2026-10-11', at: '2026-10-11 09:00:00', invoice_code: 'INV-2026-00049', credit_note_code: null, order_code: 'ORD-30160', method: null, reference: null, by_name: 'Blerta' },
    { id: 'm1', kind: 'return', amount: 30, on: '2026-10-10', at: '2026-10-10 09:00:00', invoice_code: 'INV-2026-00041', credit_note_code: 'CN-2026-00003', order_code: 'ORD-30157', method: null, reference: null, by_name: 'Valon' },
  ],
})

describe('Record payment when the shop has credit', () => {
  test('Shop credit is offered with its amount, but the usual method stays chosen; picking it fills in up to the credit', async () => {
    signedIn({ type: 'owner' })
    vi.spyOn(api, 'shopCredit').mockResolvedValue(credit(20))
    const done = vi.fn()
    render(<PaymentModal inv={{ code: 'INV-2026-00050', customer: 'Market Liria', balance: 35.5, businessId: 'b1' }} onClose={() => {}} onDone={done} />)
    expect(await screen.findByText('Market Liria has €20.00 in shop credit.')).toBeTruthy()
    expect(api.shopCredit).toHaveBeenCalledWith('b1')
    const method = screen.getByRole('combobox') as HTMLSelectElement
    expect(method.value).toBe('transfer')                              // credit only when Finance picks it
    expect(screen.getByDisplayValue('35.50')).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Shop credit · €20.00' })).toBeTruthy()
    fireEvent.change(method, { target: { value: 'credit' } })
    expect(screen.getByDisplayValue('20.00')).toBeTruthy()            // up to the credit
    fireEvent.change(method, { target: { value: 'transfer' } })
    expect(screen.getByDisplayValue('35.50')).toBeTruthy()           // money: up to the balance
    fireEvent.change(method, { target: { value: 'credit' } })
    fireEvent.change(screen.getByDisplayValue('20.00'), { target: { value: '25' } })
    expect((screen.getByRole('button', { name: 'Record payment' }) as HTMLButtonElement).disabled).toBe(true)   // more than the credit
    expect(screen.getByText('Up to €20.00')).toBeTruthy()
    fireEvent.change(screen.getByDisplayValue('25'), { target: { value: '15,50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Record payment' }))
    expect(done).toHaveBeenCalledWith('15.50', 'credit', '')
  })
  test("the credit's late answer changes nothing the clerk chose or typed", async () => {
    signedIn({ type: 'owner' })
    let answer: (c: ShopCredit) => void = () => {}
    vi.spyOn(api, 'shopCredit').mockReturnValue(new Promise((r) => { answer = r }))
    render(<PaymentModal inv={{ code: 'INV-2026-00041', customer: 'Market Liria', balance: 120, businessId: 'b1' }} onClose={() => {}} onDone={() => {}} />)
    const method = screen.getByRole('combobox') as HTMLSelectElement
    fireEvent.change(method, { target: { value: 'cash' } })
    fireEvent.change(screen.getByDisplayValue('120.00'), { target: { value: '100' } })
    answer(credit(50))
    expect(await screen.findByText('Market Liria has €50.00 in shop credit.')).toBeTruthy()
    expect(method.value).toBe('cash')
    expect(screen.getByDisplayValue('100')).toBeTruthy()
    // Switching method after typing keeps the typed amount.
    fireEvent.change(method, { target: { value: 'credit' } })
    expect(screen.getByDisplayValue('100')).toBeTruthy()
    expect(screen.getByText('Up to €50.00')).toBeTruthy()
  })
  test('a double click books the payment once, and the button waits while it saves', async () => {
    signedIn({ type: 'owner' })
    vi.spyOn(api, 'shopCredit').mockResolvedValue({ available: 0, movements: [] })
    let finish: () => void = () => {}
    const done = vi.fn(() => new Promise<void>((r) => { finish = r }))
    render(<PaymentModal inv={{ code: 'INV-2026-00053', customer: 'Kafe Diamond', balance: 80, businessId: 'b2' }} onClose={() => {}} onDone={done} />)
    const save = screen.getByRole('button', { name: 'Record payment' }) as HTMLButtonElement
    fireEvent.click(save); fireEvent.click(save)
    expect(done).toHaveBeenCalledOnce()
    await waitFor(() => expect(save.disabled).toBe(true))
    finish()
    await waitFor(() => expect(save.disabled).toBe(false))
  })
  test('a shop without credit gets the usual methods only', async () => {
    signedIn({ type: 'owner' })
    vi.spyOn(api, 'shopCredit').mockResolvedValue({ available: 0, movements: [] })
    render(<PaymentModal inv={{ code: 'INV-1', customer: 'Kafe Diamond', balance: 10, businessId: 'b2' }} onClose={() => {}} onDone={() => {}} />)
    await waitFor(() => expect(api.shopCredit).toHaveBeenCalled())
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('transfer')
    expect(screen.queryByRole('option', { name: /Shop credit/ })).toBeNull()
  })
})

describe('Shop credit dialog', () => {
  test('Finance pays the rest back: amount with a comma, cash, and the credit reloads', async () => {
    signedIn({ type: 'staff', permissions: ['fin.view', 'fin.payment'] })
    const load = vi.spyOn(api, 'shopCredit').mockResolvedValueOnce(credit(20)).mockResolvedValue(credit(7.5))
    const refund = vi.spyOn(api, 'refundCredit').mockResolvedValue(credit(7.5))
    const changed = vi.fn()
    render(<ShopCreditDialog biz={{ id: 'b1', name: 'Market Liria' }} onClose={() => {}} onChanged={changed} />)
    expect(await screen.findByText('Goods returned after they were paid · CN-2026-00003 · INV-2026-00041')).toBeTruthy()
    expect(screen.getByText('Used on an invoice · INV-2026-00049')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Refund' }))
    fireEvent.change(screen.getByLabelText('Amount to pay back'), { target: { value: '12,50' } })
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'cash' } })
    fireEvent.click(screen.getByRole('button', { name: 'Pay back' }))
    await waitFor(() => expect(refund).toHaveBeenCalledWith('b1', { amount: 12.5, method: 'cash', reference: '', note: '' }))
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2))
    expect(changed).toHaveBeenCalled()
    expect(await screen.findByText('€7.50')).toBeTruthy()
  })
  test('uses it on one of the shop\'s unpaid invoices, for up to what is due', async () => {
    signedIn({ type: 'owner' })
    vi.spyOn(api, 'shopCredit').mockResolvedValue(credit(20))
    vi.spyOn(api, 'invoices').mockResolvedValue([
      { id: 'i1', code: 'INV-2026-00050', business_id: 'b1', status: 'open', balance: 12 },
      { id: 'i2', code: 'INV-2026-00051', business_id: 'other', status: 'open', balance: 90 },
      { id: 'i3', code: 'INV-2026-00052', business_id: 'b1', status: 'paid', balance: 0 },
    ])
    const pay = vi.spyOn(api, 'payInvoice').mockResolvedValue({ ok: true })
    render(<ShopCreditDialog biz={{ id: 'b1', name: 'Market Liria' }} onClose={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Use on an invoice' }))
    expect(await screen.findByRole('option', { name: /INV-2026-00050/ })).toBeTruthy()
    expect(screen.queryByRole('option', { name: /INV-2026-00051|INV-2026-00052/ })).toBeNull()
    expect((screen.getByLabelText('Credit to use') as HTMLInputElement).value).toBe('12.00')
    fireEvent.click(screen.getByRole('button', { name: 'Use credit' }))
    await waitFor(() => expect(pay).toHaveBeenCalledWith('i1', 12, 'credit'))
  })
  test('without fin.payment it is only shown: no Use or Refund', async () => {
    signedIn({ type: 'staff', permissions: ['fin.view'] })
    vi.spyOn(api, 'shopCredit').mockResolvedValue(credit(20))
    render(<ShopCreditDialog biz={{ id: 'b1', name: 'Market Liria' }} onClose={() => {}} />)
    expect(await screen.findByText('€20.00')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Refund' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Use on an invoice' })).toBeNull()
  })
})

describe('where shop credit shows', () => {
  test('the shop\'s Account: what its supplier owes it and why', async () => {
    vi.spyOn(api, 'shopCredit').mockResolvedValue(credit(20))
    render(<ShopCreditPanel businessId="b1" />)
    expect(await screen.findByText('Your supplier owes you')).toBeTruthy()
    expect(screen.getByText('+€30.00')).toBeTruthy()
    expect(screen.getByText('−€10.00')).toBeTruthy()
  })
  test('Finance: the shops in credit, most first; Open opens one', () => {
    const open = vi.fn()
    render(<ShopsInCredit businesses={[{ id: 'a', name: 'Kafe Diamond', credit: 5 }, { id: 'b', name: 'Market Liria', credit: 20 }, { id: 'c', name: 'Hotel', credit: 0 }]} onOpen={open} />)
    expect(screen.getAllByText(/Kafe Diamond|Market Liria|Hotel/).map((e) => e.textContent)).toEqual(['Market Liria', 'Kafe Diamond'])
    fireEvent.click(screen.getAllByRole('button', { name: 'Open' })[0])
    expect(open).toHaveBeenCalledWith(expect.objectContaining({ id: 'b' }))
  })
  test('a statement that ends below zero says the shop is in credit', async () => {
    const st: Statement = {
      business: { id: 'b1', name: 'Market Liria', address: null, city: null, nui: null, paymentTermsDays: 30 },
      from: '2026-01-01', to: '2026-10-10', opening: 0, closing: -20, asOf: '2026-10-10', totals: { debit: 100, credit: 120 },
      lines: [{ date: '2026-10-01', kind: 'invoice', code: 'INV-2026-00041', ref: null, method: null, debit: 100, credit: 0, balance: 100 },
        { date: '2026-10-01', kind: 'payment', code: '', ref: 'INV-2026-00041', method: 'transfer', debit: 0, credit: 100, balance: 0 },
        { date: '2026-10-02', kind: 'credit_note', code: 'CN-2026-00004', ref: 'INV-2026-00041', method: null, debit: 0, credit: 20, balance: -20 }],
      aging: { notDue: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90: 0 },
    }
    vi.spyOn(api, 'statement').mockResolvedValue(st)
    render(<StatementDialog biz={{ id: 'b1', name: 'Market Liria' }} supplier="Dardania" onClose={() => {}} />)
    expect(await screen.findByText('In credit: €20.00')).toBeTruthy()
    expect(screen.getByText('Market Liria is in credit: it is used on the next invoice or paid back.')).toBeTruthy()
    expect(screen.getAllByText('€20.00 in credit').length).toBeGreaterThan(0)
  })
})
