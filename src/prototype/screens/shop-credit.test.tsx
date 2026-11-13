// @vitest-environment jsdom
// shop-credit.test.tsx — money we owe a shop, as people use it: the payment
// dialog offering the shop's credit (never choosing it, booking once), the credit dialog (use it on an invoice,
// pay it back), the shop's own Account panel, Finance's list of shops in
// credit, a statement that ends in credit, and correcting door cash entered by mistake;
// each of them refused by the server, said in words. Also every kind of movement,
// a credit that won't load, Use / Refund closed again, and leaving mid-load.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'
import type { ShopCredit, Statement } from '../../api.ts'
import { mzApp, registerToast } from '../runtime.ts'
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

describe('Correcting door cash entered by mistake', () => {
  const typo = (available: number, correctable: number): ShopCredit => ({
    available,
    movements: [
      { id: 'o1', kind: 'overpaid', amount: 900, on: '2026-10-12', at: '2026-10-12 10:00:00', invoice_code: null, credit_note_code: null, order_code: 'ORD-30170', method: null, reference: null, by_name: 'Valon', correctable },
      { id: 'r1', kind: 'return', amount: 30, on: '2026-10-10', at: '2026-10-10 09:00:00', invoice_code: 'INV-2026-00041', credit_note_code: 'CN-2026-00003', order_code: 'ORD-30157', method: null, reference: null, by_name: 'Valon' },
    ],
  })

  test('Finance corrects it: up to what is left, only with a reason, then the history shows it', async () => {
    signedIn({ type: 'employee', permissions: ['fin.view', 'fin.payment'] })
    const after: ShopCredit = { available: 31, movements: [
      { id: 'c1', kind: 'correction', amount: -899, on: '2026-10-12', at: '2026-10-12 18:00:00', invoice_code: null, credit_note_code: null, order_code: 'ORD-30170', method: null, reference: null, note: 'typed 1000', by_name: 'Blerta' },
      ...typo(31, 1).movements] }
    vi.spyOn(api, 'shopCredit').mockResolvedValueOnce(typo(930, 900)).mockResolvedValue(after)
    const fix = vi.spyOn(api, 'correctCredit').mockResolvedValue(after)
    render(<ShopCreditDialog biz={{ id: 'b1', name: 'Market Ylli' }} onClose={() => {}} />)
    expect(await screen.findByText('Cash above what was due · ORD-30170')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: 'Correct' })).toHaveLength(1)   // only on door cash
    fireEvent.click(screen.getByRole('button', { name: 'Correct' }))
    expect(screen.getByDisplayValue('900.00')).toBeTruthy()
    expect(screen.getByText('Up to €900.00')).toBeTruthy()
    const take = screen.getByRole('button', { name: 'Take back' }) as HTMLButtonElement
    expect(take.disabled).toBe(true)                                    // no reason yet
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'typed 1000' } })
    const amount = screen.getByLabelText('Amount to take back')
    fireEvent.change(amount, { target: { value: '900,01' } })
    expect(take.disabled).toBe(true)                                    // more than is left
    fireEvent.change(amount, { target: { value: '899' } })
    fireEvent.click(take)
    await waitFor(() => expect(fix).toHaveBeenCalledWith('b1', { creditId: 'o1', amount: 899, note: 'typed 1000' }))
    expect(await screen.findByText('Cash entered by mistake, taken back · ORD-30170')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Take back' })).toBeNull()
  })

  test('no Correct for a manager who only looks, nor once nothing is left of it', async () => {
    signedIn({ type: 'employee', permissions: ['fin.view'] })
    vi.spyOn(api, 'shopCredit').mockResolvedValue(typo(930, 900))
    render(<ShopCreditDialog biz={{ id: 'b1', name: 'Market Ylli' }} onClose={() => {}} />)
    expect(await screen.findByText('Cash above what was due · ORD-30170')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Correct' })).toBeNull()
    cleanup()
    signedIn({ type: 'owner' })
    vi.spyOn(api, 'shopCredit').mockResolvedValue(typo(30, 0))
    render(<ShopCreditDialog biz={{ id: 'b1', name: 'Market Ylli' }} onClose={() => {}} />)
    expect(await screen.findByText('Cash above what was due · ORD-30170')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Correct' })).toBeNull()
  })
})

describe('shop credit: refusals', () => {
  test('using it, paying it back and correcting it, each refused, are said in words; the dialog stays', async () => {
    signedIn({ type: 'owner' })
    const said: string[] = []
    const off = registerToast((m: string) => { said.push(m); return 1 })
    const movements: ShopCredit['movements'] = [{ id: 'o1', kind: 'overpaid', amount: 30, on: '2026-10-12', at: '2026-10-12 10:00:00', invoice_code: null, credit_note_code: null, order_code: 'ORD-30170', method: null, reference: null, by_name: 'Valon', correctable: 30 }]
    vi.spyOn(api, 'shopCredit').mockResolvedValue({ available: 30, movements })
    vi.spyOn(api, 'invoices').mockResolvedValue([{ id: 'i1', code: 'INV-2026-00050', business_id: 'b1', status: 'open', balance: 12 }])
    vi.spyOn(api, 'payInvoice').mockRejectedValue(new ApiError(422, 'OVERPAID', 'That invoice is already paid'))
    vi.spyOn(api, 'refundCredit').mockRejectedValue(new ApiError(422, 'NO_CREDIT', 'There is no credit left'))
    vi.spyOn(api, 'correctCredit').mockRejectedValue(new ApiError(422, 'DAY_COUNTED', 'That day was already counted'))
    render(<ShopCreditDialog biz={{ id: 'b1', name: 'Market Liria' }} onClose={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Use on an invoice' }))
    await screen.findByRole('option', { name: /INV-2026-00050/ })
    fireEvent.click(screen.getByRole('button', { name: 'Use credit' }))
    await waitFor(() => expect(said).toEqual(['That invoice is already paid']))
    fireEvent.click(screen.getByRole('button', { name: 'Refund' }))
    fireEvent.change(screen.getByLabelText('Amount to pay back'), { target: { value: '5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Pay back' }))
    await waitFor(() => expect(said).toEqual(['That invoice is already paid', 'There is no credit left']))
    fireEvent.click(screen.getByRole('button', { name: 'Correct' }))
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'typed twice' } })
    fireEvent.click(screen.getByRole('button', { name: 'Take back' }))
    await waitFor(() => expect(said.at(-1)).toBe('That day was already counted'))
    expect(screen.getByRole('button', { name: 'Take back' })).toBeTruthy()
    off()
  })
})

describe('shop credit: which invoice', () => {
  test('choosing another of the shop\'s invoices sets the amount to what it owes; a list that fails leaves nothing to pick', async () => {
    signedIn({ type: 'owner' })
    vi.spyOn(api, 'shopCredit').mockResolvedValue(credit(50))
    const inv = vi.spyOn(api, 'invoices').mockResolvedValueOnce([
      { id: 'i1', code: 'INV-2026-00050', business_id: 'b1', status: 'open', balance: 12 },
      { id: 'i2', code: 'INV-2026-00051', business_id: 'b1', status: 'open', balance: 30 },
    ]).mockRejectedValueOnce(new Error('offline'))
    render(<ShopCreditDialog biz={{ id: 'b1', name: 'Market Liria' }} onClose={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Use on an invoice' }))
    await screen.findByRole('option', { name: /INV-2026-00051/ })
    fireEvent.change(screen.getByLabelText('Invoice'), { target: { value: 'i2' } })
    expect((screen.getByLabelText('Credit to use') as HTMLInputElement).value).toBe('30.00')
    cleanup()
    render(<ShopCreditDialog biz={{ id: 'b1', name: 'Market Liria' }} onClose={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Use on an invoice' }))
    await waitFor(() => expect(inv).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('option', { name: /INV-/ })).toBeNull()
  })
})

describe('shop credit: the rest of its states', () => {
  const mv = (o: Partial<ShopCredit['movements'][number]>) => ({ id: 'x', kind: 'return', amount: 10, on: '2026-10-12', at: '2026-10-12 10:00:00', invoice_code: null, credit_note_code: null, order_code: null, method: null, reference: null, by_name: null, ...o }) as ShopCredit['movements'][number]

  test('each kind of movement in words, with its note; door cash with nothing to correct has no Correct', async () => {
    signedIn({ type: 'owner' })
    vi.spyOn(api, 'shopCredit').mockResolvedValue({ available: 40, movements: [
      mv({ id: 'a', kind: 'cancel', invoice_code: 'INV-2026-00041' }),
      mv({ id: 'b', kind: 'unapplied', amount: 5, invoice_code: 'INV-2026-00049', note: 'paid twice by mistake' }),
      mv({ id: 'c', kind: 'refund', amount: -20, method: 'transfer', reference: 'TRF-77' }),
      mv({ id: 'd', kind: 'overpaid', order_code: 'ORD-30170' }),
    ] })
    render(<ShopCreditDialog biz={{ id: 'b1', name: 'Market Liria' }} onClose={() => {}} />)
    expect(await screen.findByText('Paid invoice cancelled · INV-2026-00041')).toBeTruthy()
    expect(screen.getByText('Given back: payment undone · INV-2026-00049')).toBeTruthy()
    expect(screen.getByText('Paid back · Bank transfer · TRF-77')).toBeTruthy()
    expect(screen.getByText(/· paid twice by mistake$/)).toBeTruthy()
    expect(screen.getByText('−€20.00')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Correct' })).toBeNull()
  })

  test("a credit that won't load says why, or \"Could not load\" with no reason", async () => {
    signedIn({ type: 'owner' })
    vi.spyOn(api, 'shopCredit').mockRejectedValueOnce(new Error('business not found')).mockRejectedValueOnce(new Error(''))
    render(<ShopCreditDialog biz={{ id: 'b1', name: 'Market Liria' }} onClose={() => {}} />)
    expect((await screen.findByRole('alert')).textContent).toBe('business not found')
    cleanup()
    render(<ShopCreditDialog biz={{ id: 'b1', name: 'Market Liria' }} onClose={() => {}} />)
    expect((await screen.findByRole('alert')).textContent).toBe('Could not load')
  })

  test('Use and Refund close again on a second press; leaving before the invoices load; cash then transfer', async () => {
    signedIn({ type: 'owner' })
    vi.spyOn(api, 'shopCredit').mockResolvedValue(credit(20))
    const answers: ((v: unknown) => void)[] = []
    const fails: ((e: Error) => void)[] = []
    vi.spyOn(api, 'invoices').mockImplementation(() => new Promise((ok, no) => { answers.push(ok); fails.push(no) }) as never)
    const refund = vi.spyOn(api, 'refundCredit').mockResolvedValue({} as never)
    render(<ShopCreditDialog biz={{ id: 'b1', name: 'Market Liria' }} onClose={() => {}} />)
    const use = await screen.findByRole('button', { name: 'Use on an invoice' })
    fireEvent.click(use)
    expect(screen.getByText('Loading invoices…')).toBeTruthy()
    fireEvent.click(use)
    expect(use.getAttribute('aria-pressed')).toBe('false')
    answers[0]([{ id: 'i1', code: 'INV-2026-00050', business_id: 'b1', status: 'open', balance: 12 }])
    fireEvent.click(use)
    fireEvent.click(use)
    fails[1](new Error('offline'))
    await new Promise((r) => setTimeout(r, 10))
    expect(screen.queryByText('Loading invoices…')).toBeNull()
    const back = screen.getByRole('button', { name: 'Refund' })
    fireEvent.click(back)
    fireEvent.click(back)
    expect(screen.queryByRole('button', { name: 'Pay back' })).toBeNull()
    fireEvent.click(back)
    const method = screen.getByLabelText('Method')
    fireEvent.change(method, { target: { value: 'cash' } })
    fireEvent.change(method, { target: { value: 'transfer' } })
    fireEvent.click(screen.getByRole('button', { name: 'Pay back' }))
    await waitFor(() => expect(refund).toHaveBeenCalledWith('b1', { amount: 20, method: 'transfer', reference: '', note: '' }))
  })

  test('refusals with no reason: "Payment failed", "Could not save"; door cash with no order code says —', async () => {
    signedIn({ type: 'owner' })
    const said: string[] = []
    const off = registerToast((m: string) => { said.push(m); return 1 })
    vi.spyOn(api, 'shopCredit').mockResolvedValue({ available: 30, movements: [mv({ id: 'o1', kind: 'overpaid', amount: 30, correctable: 30 })] })
    vi.spyOn(api, 'invoices').mockResolvedValue([{ id: 'i1', code: 'INV-2026-00050', business_id: 'b1', status: 'open', balance: 12 }])
    vi.spyOn(api, 'payInvoice').mockRejectedValue(new Error(''))
    vi.spyOn(api, 'refundCredit').mockRejectedValue(new Error(''))
    vi.spyOn(api, 'correctCredit').mockRejectedValue(new Error(''))
    render(<ShopCreditDialog biz={{ id: 'b1', name: 'Market Liria' }} onClose={() => {}} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Use on an invoice' }))
    await screen.findByRole('option', { name: /INV-2026-00050/ })
    fireEvent.click(screen.getByRole('button', { name: 'Use credit' }))
    await waitFor(() => expect(said).toEqual(['Payment failed']))
    fireEvent.click(screen.getByRole('button', { name: 'Refund' }))
    fireEvent.click(screen.getByRole('button', { name: 'Pay back' }))
    await waitFor(() => expect(said).toEqual(['Payment failed', 'Could not save']))
    fireEvent.click(screen.getByRole('button', { name: 'Correct' }))
    expect(screen.getByRole('group', { name: 'Correct cash entered by mistake' }).textContent).toContain('Cash on — was entered')
    fireEvent.change(screen.getByLabelText('Reason'), { target: { value: 'typed twice' } })
    fireEvent.click(screen.getByRole('button', { name: 'Take back' }))
    await waitFor(() => expect(said).toHaveLength(3))
    expect(said[2]).toBe('Could not save')
    off()
  })

  test("the shop's Account panel left before its credit loads shows nothing", async () => {
    let answer!: (c: ShopCredit) => void
    vi.spyOn(api, 'shopCredit').mockReturnValue(new Promise((r) => { answer = r }))
    const { container, unmount } = render(<ShopCreditPanel businessId="b1" />)
    unmount()
    answer(credit(20))
    await new Promise((r) => setTimeout(r, 10))
    expect(container.textContent).toBe('')
  })
})
