// @vitest-environment jsdom
// businesses-states.test.tsx — Businesses in its other states: no shops yet (for
// someone who adds them, and someone who only looks); tiers, a search with no
// match and Clear filters, each sort; credit used near and over the warning
// lines; empties a shop holds; and Portal logins: a list that won't load, each
// status, a login made with a password (shown once) or by invite email, refused.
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
const shop = (o: Record<string, unknown>) => ({ id: 'b1', code: 'C-1', name: 'Market Liria', city: 'Prishtinë', tier: 'Gold', contact: 'Besnik', email: 'liria@shop.test', limit: 1000, balance: 0, color: '#345', ...o })
const shops = [
  shop({}),
  shop({ id: 'b2', code: 'C-2', name: 'Kafe Diamond', city: 'Pejë', tier: 'Silver', balance: 750 }),     // 75% used
  shop({ id: 'b3', code: 'C-3', name: 'Hotel Ari', city: 'Gjakovë', tier: 'Platinum', balance: 950, limit: 1000 }), // 95%
  shop({ id: 'b4', code: 'C-4', name: 'Bar pa limit', city: 'Ferizaj', tier: 'Bronze', balance: 20, limit: 0, contact: '', email: '' }),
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

  test('tiers, a search with no match and Clear filters, each sort; credit near and over the lines; empties held', async () => {
    as(['adm.users', 'fin.view', 'inv.receive'], 'owner')
    render(<BusinessesScreen businesses={shops} setBusinesses={() => {}} products={[]} />)
    await waitFor(() => expect(document.body.textContent).toContain('Empties out'))
    expect(document.querySelector('.credit-bar i.is-warn')).toBeTruthy()
    expect(document.querySelector('.credit-bar i.is-bad')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /^Platinum/ }))
    expect(document.querySelectorAll('.biz-card:not(.emp-add)')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: /^All tiers/ }))
    fireEvent.change(screen.getByPlaceholderText('Search name, city or contact'), { target: { value: 'nothing like it' } })
    expect(screen.getByText('No businesses match these filters.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    expect(document.querySelectorAll('.biz-card:not(.emp-add)')).toHaveLength(4)
    const sort = screen.getByRole('combobox')
    const order = (v: string) => { fireEvent.change(sort, { target: { value: v } }); return [...document.querySelectorAll('.biz-card:not(.emp-add)')].map((c) => c.textContent!.includes('Hotel Ari') ? 'Ari' : c.textContent!.includes('Kafe Diamond') ? 'Diamond' : c.textContent!.includes('Bar pa limit') ? 'Bar' : 'Liria') }
    expect(order('balance')[0]).toBe('Ari')
    expect(order('credit')[0]).toBe('Bar')                        // no limit: 20 of "1"
    expect(order('limit').at(-1)).toBe('Bar')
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
