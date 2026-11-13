// @vitest-environment jsdom
// platform-states.test.tsx — the operator's Platform in its other states: clients
// with no owner email, no price, a trial or a note, found by search; Plan opened
// and closed again; a plan saved with the price left empty; an invoice printed
// (or not, before the payee is known); errors with only some details, their list
// failing; and every refusal that comes with no reason says "Could not save".
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api from '../../api.ts'
import type { ErrorReport, PlatformClient, SubscriptionInvoice } from '../../api.ts'
import { registerToast } from '../runtime.ts'

const printSubscriptionInvoice = vi.hoisted(() => vi.fn())
vi.mock('../invoice-print.ts', async (orig) => ({ ...(await orig<object>()), printSubscriptionInvoice }))
const { PlatformScreen } = await import('./platform.tsx')

const said: string[] = []
let off = () => {}
afterEach(() => { cleanup(); vi.restoreAllMocks(); printSubscriptionInvoice.mockReset(); off(); said.length = 0 })
const listen = () => { off = registerToast((m: string) => { said.push(m); return 1 }) }
const noReason = () => Promise.reject(new Error(''))

const invoice = { id: 'si1', number: 'MZ-2026-0042', amount: 49, due_on: '2026-11-10', status: 'open' } as SubscriptionInvoice
const client = (o: Partial<PlatformClient>): PlatformClient => ({
  id: 'w1', name: 'Dardania Pije', created_at: '2026-01-01', plan_price: 49, trial_ends_on: null, paid_until: null, billing_note: null,
  owner_email: 'pronari@dardania-demo.com', owner_name: 'Pronari', staff: 1, shops: 1, orders30: 1, last_order: null,
  state: 'active', dueOn: null, lockOn: null, coveredUntil: null, openInvoice: null, ...o,
} as PlatformClient)
const clients = [
  client({ openInvoice: invoice, state: 'overdue' }),
  client({ id: 'w2', name: 'Kafe Zone', owner_email: null, plan_price: 0, billing_note: 'friend of the family' }),
  client({ id: 'w3', name: 'Market Prova', owner_email: 'prova@shop.test', trial_ends_on: '2026-12-01', staff: 2, shops: 3, orders30: 0 }),
]
const card = (name: string) => [...document.querySelectorAll<HTMLElement>('.plat-client')].find((c) => c.textContent!.includes(name))!

describe('Platform → Clients', () => {
  test('each kind of client; search; Plan opened and closed; one company late', async () => {
    vi.spyOn(api, 'opsClients').mockResolvedValue({ clients, payTo: null as never })
    render(<PlatformScreen />)
    await screen.findByText('Kafe Zone')
    expect(screen.getByText('1 company is late.')).toBeTruthy()
    expect(card('Kafe Zone').textContent).toContain('— · 1 staff · 1 shop · 1 order in 30 days')
    expect(card('Kafe Zone').textContent).toContain('No price set: free, never invoiced · friend of the family')
    expect(card('Market Prova').textContent).toContain('2 staff · 3 shops · 0 orders in 30 days')
    expect(card('Market Prova').textContent).toMatch(/€49\.00 a month · trial until 1 Dec/)
    expect(card('Market Prova').textContent).not.toContain('covered until')
    // No payee yet: Print does nothing.
    fireEvent.click(screen.getByRole('button', { name: 'Print' }))
    expect(printSubscriptionInvoice).not.toHaveBeenCalled()
    fireEvent.change(screen.getByPlaceholderText('Search companies…'), { target: { value: 'prova@' } })
    expect(document.querySelectorAll('.plat-client')).toHaveLength(1)
    fireEvent.change(screen.getByPlaceholderText('Search companies…'), { target: { value: 'zone' } })
    expect(document.querySelectorAll('.plat-client')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Plan' }))
    expect(screen.getByLabelText('Free trial until')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Plan' }))
    expect(screen.queryByLabelText('Free trial until')).toBeNull()
  })

  test('an open invoice is printed for the payee', async () => {
    const payTo = { name: 'Magazin SH.P.K.', iban: 'XK05 1212 0123 4567 8906' }
    vi.spyOn(api, 'opsClients').mockResolvedValue({ clients, payTo: payTo as never })
    render(<PlatformScreen />)
    fireEvent.click(await screen.findByRole('button', { name: 'Print' }))
    expect(printSubscriptionInvoice).toHaveBeenCalledWith(invoice, payTo)
  })

  test('a plan saved with the price left empty is free; refusals with no reason say "Could not save"', async () => {
    listen()
    vi.spyOn(api, 'opsClients').mockResolvedValue({ clients: [clients[0]], payTo: {} as never })
    const plan = vi.spyOn(api, 'updateClientPlan').mockImplementationOnce(noReason).mockResolvedValueOnce({} as never)
    vi.spyOn(api, 'markInvoicePaid').mockImplementation(noReason)
    vi.spyOn(api, 'voidSubscriptionInvoice').mockImplementation(noReason)
    render(<PlatformScreen />)
    fireEvent.click(await screen.findByRole('button', { name: 'Mark paid' }))
    await waitFor(() => expect(said).toEqual(['Could not save']))
    fireEvent.click(screen.getByRole('button', { name: 'Plan' }))
    fireEvent.change(screen.getByPlaceholderText('Reason'), { target: { value: 'sent twice' } })
    fireEvent.click(screen.getByRole('button', { name: 'Void invoice' }))
    await waitFor(() => expect(said).toHaveLength(2))
    fireEvent.change(screen.getByLabelText('Monthly price (VAT included)'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(said).toHaveLength(3))
    expect(said).toEqual(['Could not save', 'Could not save', 'Could not save'])
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(said.at(-1)).toBe('Plan saved for Dardania Pije'))
    expect(plan.mock.calls[1]).toEqual(['w1', { price: 0, trialEndsOn: null, paidUntil: null, staffLimit: null, note: '' }])
  })

  test('a client list that will not load, with no reason given', async () => {
    vi.spyOn(api, 'opsClients').mockImplementation(noReason)
    render(<PlatformScreen />)
    expect(await screen.findByText('Could not load the clients')).toBeTruthy()
  })
})

describe('Platform → Errors', () => {
  const report = (o: Partial<ErrorReport>): ErrorReport => ({
    id: 'e1', source: 'app', message: 'Cannot read properties of undefined', stack: null, path: null, workspace_name: null, user_email: null,
    user_agent: null, version: null, count: 1, first_at: '2026-10-20 08:00:00', last_at: '2026-10-20 09:15:00', resolved_at: null, ...o,
  })
  const open = async () => {
    vi.spyOn(api, 'opsClients').mockResolvedValue({ clients: [], payTo: {} as never })
    render(<PlatformScreen />)
    fireEvent.click(screen.getByRole('button', { name: 'Errors' }))
  }

  test('an app error with only some details: what it has, and the browser under Technical details', async () => {
    listen()
    vi.spyOn(api, 'opsErrors').mockResolvedValue([report({}), report({ id: 'e2', message: 'ResizeObserver loop', user_agent: 'Safari 17', version: '1.4.2' })])
    vi.spyOn(api, 'resolveError').mockImplementation(noReason)
    await open()
    const rows = await waitFor(() => { const r = [...document.querySelectorAll<HTMLElement>('.plat-err')]; expect(r).toHaveLength(2); return r })
    expect(rows[0].querySelector('.plat-meta')!.textContent).toMatch(/^1 time · last [^·]+$/)
    expect(rows[0].querySelector('details')).toBeNull()
    expect(rows[1].querySelector('.plat-meta')!.textContent).toMatch(/ · 1\.4\.2$/)
    expect(rows[1].querySelector('pre')!.textContent).toBe('Safari 17')
    expect(rows[0].textContent).toContain('App')
    fireEvent.click(rows[0].querySelector('button')!)
    await waitFor(() => expect(said).toEqual(['Could not save']))
  })

  test('a list that will not load says why, or "Could not load the errors" with no reason', async () => {
    vi.spyOn(api, 'opsErrors').mockRejectedValueOnce(new Error('only operators may read errors')).mockImplementationOnce(noReason)
    await open()
    expect(await screen.findByText('only operators may read errors')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'All' }))
    expect(await screen.findByText('Could not load the errors')).toBeTruthy()
  })
})
