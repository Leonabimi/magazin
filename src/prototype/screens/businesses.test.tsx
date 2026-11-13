// @vitest-environment jsdom
// businesses.test.tsx — the Businesses screen offers each person only what the
// server lets them do (backend/src/routes/businesses.ts): Finance sets payment
// terms; the General Manager adds and removes shops and their portal logins and
// edits their details, with the terms read-only ("Set by Finance"). No tiers or
// credit limits: the card shows what the shop owes.
// A shop in credit opens its credit; the offline sample edits and removes (with Undo) on the device.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import api from '../../api.ts'
import type { Business } from '../../api.ts'
import { mzApp, registerToast } from '../runtime.ts'
import { BusinessesScreen } from './businesses.tsx'

afterEach(() => { cleanup(); vi.restoreAllMocks(); mzApp.current = null })

// The default grants (backend/src/permissions.ts → ROLE_GRANTS), as GET /me sends them.
const MANAGER = ['inv.view', 'inv.edit', 'inv.receive', 'ord.view', 'ord.create', 'ord.approve', 'ord.discount', 'fin.view', 'log.view', 'log.assign', 'log.route', 'adm.users', 'adm.audit']
const FINANCE = ['inv.view', 'ord.view', 'fin.view', 'fin.invoice', 'fin.payment', 'fin.vat', 'fin.credit', 'adm.audit']
const liria = {
  id: 'b1', code: 'C-001', name: 'Market Liria', city: 'Prishtinë', contact: 'Besnik', email: 'liria@shop.test',
  phone: '', address: '', vatId: '', vatNumber: '', kind: 'business', notes: 'back door', terms: 60, balance: 1200, color: '#A8552B',
} as Business

function openAs(type: string, permissions: string[]) {
  mzApp.current = { live: true, reload: vi.fn(async () => {}), user: { type, permissions } }
  vi.spyOn(api, 'empties').mockResolvedValue({ balances: [] } as never)
  const update = vi.spyOn(api, 'updateBusiness').mockResolvedValue({} as never)
  const create = vi.spyOn(api, 'createBusiness').mockResolvedValue({} as never)
  render(<BusinessesScreen businesses={[liria]} setBusinesses={() => {}} products={[]} />)
  return { update, create }
}
const button = (name: string | RegExp) => screen.queryByRole('button', { name })
const field = (label: RegExp) => screen.getByLabelText(label) as HTMLInputElement | HTMLSelectElement
/** Disabled itself or by its <fieldset>: the browser won't let anyone change it. */
const locked = (el: Element) => el.matches(':disabled')

describe('Finance', () => {
  test('changes the payment terms only: no adding, removing or portal logins', async () => {
    const { update } = openAs('staff', FINANCE)
    for (const hidden of [/Add business/, 'Portal logins', 'Remove Market Liria', 'Prices', 'Empties']) expect(button(hidden), String(hidden)).toBeNull()
    expect(button('Statement')).toBeTruthy()
    // The card shows what the shop owes; no tier, no credit limit.
    expect(screen.getByText('Outstanding')).toBeTruthy()
    for (const gone of [/Credit used/, /^Gold$/, /Credit limit/]) expect(screen.queryByText(gone), String(gone)).toBeNull()
    fireEvent.click(button('Edit')!)
    expect(screen.getByText(/The Owner or General Manager changes the shop's details/)).toBeTruthy()
    expect(locked(screen.getByDisplayValue('Market Liria'))).toBe(true)
    expect(locked(screen.getByDisplayValue('back door'))).toBe(true)
    expect(screen.queryByText(/Set by Finance/)).toBeNull()
    expect(screen.queryByLabelText(/Credit limit/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Platinum' })).toBeNull()
    expect(locked(field(/Payment terms/))).toBe(false)
    expect(field(/Payment terms/).value).toBe('60')            // the shop's own terms, not a default
    fireEvent.change(field(/Payment terms/), { target: { value: '30' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(update).toHaveBeenCalledWith('b1', { paymentTerms: 30 }))
  })
})

describe('the General Manager', () => {
  test('edits the details; the payment terms are read-only, set by Finance', async () => {
    const { update } = openAs('staff', MANAGER)
    for (const shown of ['Portal logins', 'Remove Market Liria', 'Prices', 'Statement']) expect(button(shown), shown).toBeTruthy()
    fireEvent.click(button('Edit')!)
    expect(screen.getAllByText(/Set by Finance/)).toHaveLength(1)
    expect(locked(field(/Payment terms/))).toBe(true)
    expect(locked(screen.getByDisplayValue('back door'))).toBe(false)
    fireEvent.change(screen.getByDisplayValue('Market Liria'), { target: { value: 'Market Liria 2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(update).toHaveBeenCalled())
    const sent = update.mock.calls[0][1]
    expect(sent).toEqual(expect.objectContaining({ name: 'Market Liria 2', city: 'Prishtinë', notes: 'back door' }))
    expect(sent).not.toHaveProperty('paymentTerms')
  })

  test('adds a shop with the usual terms, for Finance to change', async () => {
    const { create } = openAs('staff', MANAGER)
    fireEvent.click(screen.getAllByRole('button', { name: /Add business/ })[0])
    const form = within(document.querySelector<HTMLElement>('.modal')!)
    expect(form.getByLabelText(/Payment terms/).closest('label')!.textContent).toMatch(/Set by Finance/)
    fireEvent.change(form.getByPlaceholderText('e.g. Kafe Dardania'), { target: { value: 'Bar Nou' } })
    fireEvent.change(form.getByPlaceholderText('Prishtinë'), { target: { value: 'Pejë' } })
    fireEvent.click(form.getByRole('button', { name: 'Add business' }))
    await waitFor(() => expect(create).toHaveBeenCalledWith({
      name: 'Bar Nou', city: 'Pejë', contact: '', email: '', phone: '', address: '', vatId: '', vatNumber: '', kind: 'business', notes: '',
    }))
  })

  test('a portal login with an email from another workspace shows why it was refused', async () => {
    openAs('staff', MANAGER)
    vi.spyOn(api, 'contacts').mockResolvedValue([])
    vi.spyOn(api, 'addContact').mockRejectedValue(new Error('this email already has a Magazin login — use a different email'))
    fireEvent.click(button('Portal logins')!)
    const dialog = within(document.querySelector<HTMLElement>('.modal')!)
    await dialog.findByText(/No logins yet/)
    fireEvent.change(dialog.getByPlaceholderText('orders@bar.com'), { target: { value: 'someone@elsewhere.test' } })
    fireEvent.click(dialog.getByRole('button', { name: 'Create login' }))
    expect(await dialog.findByText('this email already has a Magazin login — use a different email')).toBeTruthy()
  })
})

describe('the Owner', () => {
  test('sees every action, and the form sends details and terms together', async () => {
    const { update } = openAs('owner', [])
    for (const shown of ['Portal logins', 'Remove Market Liria', 'Prices', 'Statement']) expect(button(shown), shown).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /Add business/ }).length).toBeGreaterThan(0)
    fireEvent.click(button('Edit')!)
    expect(screen.queryByText(/Set by Finance/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(update).toHaveBeenCalledWith('b1', expect.objectContaining({ name: 'Market Liria', paymentTerms: 60, notes: 'back door' })))
  })
})

describe('saving a shop', () => {
  test('a refusal keeps the form open with what was typed', async () => {
    const { update } = openAs('owner', [])
    update.mockRejectedValue(new Error('only the Owner or General Manager can change shop details'))
    fireEvent.click(button('Edit')!)
    fireEvent.change(screen.getByDisplayValue('Market Liria'), { target: { value: 'Market Liria 2' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(update).toHaveBeenCalled())
    await new Promise(r => setTimeout(r, 0))
    expect((screen.getByDisplayValue('Market Liria 2') as HTMLInputElement).value).toBe('Market Liria 2')
    expect(screen.getByRole('button', { name: 'Save changes' })).toBeTruthy()
  })
  test('a saved shop closes the form', async () => {
    const { update } = openAs('owner', [])
    fireEvent.click(button('Edit')!)
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(update).toHaveBeenCalled())
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull())
  })
  test('clearing the email is sent as an empty email, so it is cleared', async () => {
    const { update } = openAs('owner', [])
    fireEvent.click(button('Edit')!)
    fireEvent.change(screen.getByDisplayValue('liria@shop.test'), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(update).toHaveBeenCalledWith('b1', expect.objectContaining({ email: '' })))
  })
})

describe('shop credit on the card, and the offline sample', () => {
  test('a shop the supplier owes money shows its credit, which opens the credit dialog', async () => {
    mzApp.current = { live: true, reload: vi.fn(async () => {}), user: { type: 'owner', permissions: [] } } as never
    vi.spyOn(api, 'empties').mockResolvedValue({ balances: [] } as never)
    vi.spyOn(api, 'shopCredit').mockResolvedValue({ available: 30, movements: [] })
    render(<BusinessesScreen businesses={[{ ...liria, credit: 30 } as Business]} setBusinesses={() => {}} products={[]} />)
    const row = document.querySelector<HTMLElement>('.biz-card .sc-row-btn') ?? document.querySelector<HTMLElement>('button.sc-row-btn')!
    expect(row.textContent).toContain('€30.00')
    fireEvent.click(row)
    expect(await screen.findByText(/Market Liria/, { selector: '.modal *' })).toBeTruthy()
  })

  test('offline: an edit and a removal happen on the device; Undo brings the shop back', () => {
    mzApp.current = { live: false, reload: vi.fn(async () => {}), user: { type: 'owner', permissions: [] } } as never
    const toasts: { msg: string; undo?: () => void }[] = []
    const off = registerToast((msg: string, o?: { undo?: () => void }) => { toasts.push({ msg, undo: o?.undo }); return 1 })
    const set = vi.fn()
    render(<BusinessesScreen businesses={[liria]} setBusinesses={set} products={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByDisplayValue('back door'), { target: { value: 'front door' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    const [edited] = set.mock.calls[0][0]([liria])
    expect(edited).toMatchObject({ id: 'b1', notes: 'front door', balance: 1200, color: '#A8552B' })
    expect(toasts[0].msg).toBe('Market Liria updated')
    fireEvent.click(screen.getByRole('button', { name: 'Remove Market Liria' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(set.mock.calls[1][0]([liria])).toEqual([])
    expect(toasts[1].msg).toBe('Market Liria removed')
    toasts[1].undo!()
    expect(set.mock.calls[2][0]([])).toEqual([liria])
    off()
  })
})
