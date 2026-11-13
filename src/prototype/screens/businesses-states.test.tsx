// @vitest-environment jsdom
// businesses-states.test.tsx — Businesses in its other states: no shops yet (for
// someone who adds them, and someone who only looks); what each shop owes, a
// search with no match and Clear filters, each sort; empties a shop holds; and
// Portal logins: a list that won't load, each
// status, a login made with a password (shown once) or by invite email, refused.
// Also logins with a status the app doesn't name, an invite that couldn't be sent,
// refusals with no reason, the add card from the keyboard, and an offline edit.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'
import { mzApp } from '../runtime.ts'
import { BusinessesScreen } from './businesses.tsx'

afterEach(() => { cleanup(); vi.restoreAllMocks(); mzApp.current = null })
const as = (permissions: string[], type = 'staff') => {
  mzApp.current = { live: true, reload: vi.fn(async () => {}), user: { type, permissions } } as never
  vi.spyOn(api, 'empties').mockResolvedValue({ balances: [{ business_id: 'b2', business_name: 'Kafe Diamond', product_id: 'p1', sku: 'A', name: 'Arkë Peja', deposit: 2, qty: 6, value: 12 }], total: { qty: 6, value: 12 } } as never)
}
const shop = (o: Record<string, unknown>) => ({ id: 'b1', code: 'C-1', name: 'Market Liria', city: 'Prishtinë', contact: 'Besnik', email: 'liria@shop.test', balance: 0, color: '#345', ...o })
const shops = [
  shop({}),
  shop({ id: 'b2', code: 'C-2', name: 'Kafe Diamond', city: 'Pejë', balance: 750 }),
  shop({ id: 'b3', code: 'C-3', name: 'Hotel Ari', city: 'Gjakovë', balance: 950 }),
  shop({ id: 'b4', code: 'C-4', name: 'Bar pa limit', city: 'Ferizaj', balance: 20, contact: '', email: '' }),
]
const names = () => [...document.querySelectorAll('.biz-card:not(.emp-add)')].map((c) => c.querySelector('.biz-name, h3, b')?.textContent ?? c.textContent!.slice(0, 20))

describe('Businesses', () => {
  test('no shops yet: "Add your first client" for a manager; "No clients yet" for someone who only looks', () => {
    as(['adm.users'])
    render(<BusinessesScreen businesses={[]} setBusinesses={() => {}} products={[]} />)
    expect(screen.getByText('Add your first client')).toBeTruthy()
    cleanup()
    as(['fin.view'])
    render(<BusinessesScreen embedded businesses={[]} setBusinesses={() => {}} products={[]} />)
    expect(screen.getByText('No clients yet')).toBeTruthy()
  })

  test('what each shop owes, a search with no match and Clear filters, each sort; empties held', async () => {
    as(['adm.users', 'fin.view', 'inv.receive'], 'owner')
    render(<BusinessesScreen businesses={shops} setBusinesses={() => {}} products={[]} />)
    await waitFor(() => expect(document.body.textContent).toContain('Empties out'))
    const ari = [...document.querySelectorAll('.biz-card:not(.emp-add)')].find((c) => c.textContent!.includes('Hotel Ari'))!
    expect(ari.textContent).toContain('Outstanding€950')
    // No tiers and no credit limits any more (#94).
    for (const gone of ['All tiers', 'Platinum', 'Credit limit']) expect(document.body.textContent).not.toContain(gone)
    expect(document.querySelector('.credit-bar')).toBeNull()
    fireEvent.change(screen.getByPlaceholderText('Search name, city or contact'), { target: { value: 'gjakove' } })
    expect(document.querySelectorAll('.biz-card:not(.emp-add)')).toHaveLength(1)
    fireEvent.change(screen.getByPlaceholderText('Search name, city or contact'), { target: { value: 'nothing like it' } })
    expect(screen.getByText('No businesses match these filters.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(document.querySelectorAll('.biz-card:not(.emp-add)')).toHaveLength(4)
    const sort = screen.getByRole('combobox')
    const order = (v: string) => { fireEvent.change(sort, { target: { value: v } }); return [...document.querySelectorAll('.biz-card:not(.emp-add)')].map((c) => c.textContent!.includes('Hotel Ari') ? 'Ari' : c.textContent!.includes('Kafe Diamond') ? 'Diamond' : c.textContent!.includes('Bar pa limit') ? 'Bar' : 'Liria') }
    expect(order('balance')).toEqual(['Ari', 'Diamond', 'Bar', 'Liria'])
    expect(order('name')).toEqual(['Bar', 'Ari', 'Diamond', 'Liria'])
    // A card and "Add" open from the keyboard.
    fireEvent.keyDown(document.querySelector('.biz-card:not(.emp-add)')!, { key: 'Enter' })
    expect(document.querySelector('.modal')).toBeTruthy()
    void names
  })
})

describe('Portal logins', () => {
  const open = async () => {
    as(['adm.users', 'ord.approve'], 'owner')
    render(<BusinessesScreen businesses={[shops[0]]} setBusinesses={() => {}} products={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Portal logins' }))
    return document.querySelector('.modal') as HTMLElement
  }

  test('a list that will not load says why', async () => {
    vi.spyOn(api, 'contacts').mockRejectedValue(new ApiError(500, 'INTERNAL', 'internal server error'))
    const dialog = await open()
    expect(await within(dialog).findByText('internal server error')).toBeTruthy()
  })

  test('each status; a login with a password is shown once; one by invite email; a refusal in words', async () => {
    vi.spyOn(api, 'contacts').mockResolvedValue([
      { id: 'c1', name: 'Besnik', email: 'liria@shop.test', status: 'active' },
      { id: 'c2', name: 'Arta', email: 'arta@shop.test', status: 'invited' },
      { id: 'c3', name: 'Old', email: 'old@shop.test', status: 'disabled' },
    ] as never)
    vi.spyOn(api, 'mailOn').mockResolvedValue(true)
    const add = vi.spyOn(api, 'addContact')
      .mockResolvedValueOnce({ contact: { email: 'new@shop.test' } } as never)
      .mockResolvedValueOnce({ contact: { email: 'invite@shop.test' }, invited: true, emailed: true } as never)
      .mockRejectedValueOnce(new ApiError(400, 'BAD_REQUEST', 'this person already has access to this workspace'))
    const dialog = await open()
    await within(dialog).findByText('arta@shop.test')
    await within(dialog).findByPlaceholderText('Leave empty to send an invite email')
    expect([...dialog.querySelectorAll('.pill')].map((p) => p.textContent)).toEqual(['Active', 'Invite sent', 'Disabled'])
    const fill = (email: string, password = '') => {
      fireEvent.change(within(dialog).getByPlaceholderText('orders@bar.com'), { target: { value: email } })
      fireEvent.change(within(dialog).getByPlaceholderText('Leave empty to send an invite email'), { target: { value: password } })
      fireEvent.click(within(dialog).getByRole('button', { name: /Create login/ }))
    }
    fill('new@shop.test', 'Tmp-1234')
    expect(await within(dialog).findByText(/Share these with the client/)).toBeTruthy()
    expect(dialog.textContent).toContain('new@shop.test · Tmp-1234')
    fill('invite@shop.test')
    expect(await within(dialog).findByText(/We emailed invite@shop.test a link/)).toBeTruthy()
    fill('liria@shop.test')
    expect(await within(dialog).findByText('this person already has access to this workspace')).toBeTruthy()
    expect(add).toHaveBeenCalledTimes(3)
  })
})

describe('removing a shop', () => {
  test('the server refuses (orders in progress): said in words', async () => {
    as(['adm.users'], 'owner')
    const said: string[] = []
    const { registerToast } = await import('../runtime.ts')
    const off = registerToast((m: string) => { said.push(m); return 1 })
    vi.spyOn(api, 'deleteBusiness').mockRejectedValue(new ApiError(400, 'BAD_REQUEST', 'business has orders in progress — close them before removing'))
    render(<BusinessesScreen businesses={[shops[0]]} setBusinesses={() => {}} products={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove Market Liria' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(said).toEqual(['business has orders in progress — close them before removing']))
    off()
  })
})

describe('Businesses: what is left', () => {
  test('Portal logins: a list that will not load with no reason; a status the app does not name; a login made with an emailed invite that could not go, or for someone who already had a password; a refusal with no reason', async () => {
    as(['adm.users'], 'owner')
    const contacts = vi.spyOn(api, 'contacts').mockRejectedValueOnce(new Error(''))
    vi.spyOn(api, 'mailOn').mockResolvedValue(true)
    render(<BusinessesScreen businesses={[shop({ contact: '', email: '' })]} setBusinesses={() => {}} products={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Portal logins' }))
    const dialog = document.querySelector('.modal') as HTMLElement
    expect(await within(dialog).findByText('Could not load logins')).toBeTruthy()
    cleanup()
    contacts.mockResolvedValue([{ id: 'c1', name: 'Besnik', email: 'liria@shop.test', status: 'suspended' }] as never)
    vi.spyOn(api, 'addContact')
      .mockResolvedValueOnce({ contact: { email: 'a@shop.test' }, invited: true, emailed: false } as never)
      .mockResolvedValueOnce({ contact: { email: 'b@shop.test' } } as never)
      .mockRejectedValueOnce(new Error(''))
    render(<BusinessesScreen businesses={[shop({ contact: '', email: '' })]} setBusinesses={() => {}} products={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Portal logins' }))
    const d2 = document.querySelector('.modal') as HTMLElement
    expect(await within(d2).findByText('suspended')).toBeTruthy()
    expect((within(d2).getByPlaceholderText('orders@bar.com') as HTMLInputElement).value).toBe('')
    const make = (email: string) => {
      fireEvent.change(within(d2).getByPlaceholderText('orders@bar.com'), { target: { value: email } })
      fireEvent.click(within(d2).getByRole('button', { name: /Create login/ }))
    }
    make('a@shop.test')
    expect(await within(d2).findByText(/The invite email could not be sent/)).toBeTruthy()
    make('b@shop.test')
    expect(await within(d2).findByText(/b@shop\.test · \(existing password\)/)).toBeTruthy()
    make('c@shop.test')
    expect(await within(d2).findByText('Could not create login')).toBeTruthy()
  })

  test('refusals with no reason when saving or removing; the add card opens from the keyboard', async () => {
    as(['adm.users'], 'owner')
    const said: string[] = []
    const { registerToast } = await import('../runtime.ts')
    const off = registerToast((m: string) => { said.push(m); return 1 })
    vi.spyOn(api, 'deleteBusiness').mockRejectedValue(new Error(''))
    vi.spyOn(api, 'updateBusiness').mockRejectedValue(new Error(''))
    render(<BusinessesScreen businesses={[shops[0]]} setBusinesses={() => {}} products={[]} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove Market Liria' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(said).toEqual(['Delete failed']))
    const add = document.querySelector<HTMLElement>('.biz-card.emp-add')!
    fireEvent.keyDown(add, { key: 'Tab' })
    expect(document.querySelector('.modal')).toBeNull()
    fireEvent.keyDown(add, { key: 'Enter' })
    expect(document.querySelector('.modal')).toBeTruthy()
    fireEvent.click(within(document.querySelector('.modal') as HTMLElement).getByRole('button', { name: 'Cancel' }))
    fireEvent.click(document.querySelector<HTMLElement>('.biz-card:not(.emp-add)')!)
    fireEvent.click(within(document.querySelector('.modal') as HTMLElement).getByRole('button', { name: /Save/ }))
    await waitFor(() => expect(said.at(-1)).toBe('Save failed'))
    off()
  })

  test('the offline sample: an edit keeps the balance and colour the shop had', () => {
    mzApp.current = null
    let list = [shop({ balance: 120, color: '#123' })]
    const set = vi.fn((fn) => { list = fn(list) })
    vi.spyOn(api, 'empties').mockResolvedValue({ balances: [], total: { qty: 0, value: 0 } } as never)
    render(<BusinessesScreen businesses={list} setBusinesses={set} products={[]} />)
    fireEvent.click(document.querySelector<HTMLElement>('.biz-card:not(.emp-add)')!)
    fireEvent.click(within(document.querySelector('.modal') as HTMLElement).getByRole('button', { name: /Save/ }))
    expect(list[0]).toMatchObject({ id: 'b1', balance: 120, color: '#123' })
  })
})
