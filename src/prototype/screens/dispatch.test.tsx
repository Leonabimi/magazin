// @vitest-environment jsdom
// dispatch.test.tsx — the Owner's Dispatch screen: a driver picked for a waiting
// order (on the device with the sample workspace; through the server when live,
// where an order that has moved on meanwhile is reported, not assigned).
import * as React from 'react'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'
import { mzApp, registerToast } from '../runtime.ts'
import { DeliveriesScreen } from './deliveries.tsx'

afterEach(() => { cleanup(); vi.restoreAllMocks(); mzApp.current = null })

const shop = { id: 'b1', name: 'Kafe Liria', city: 'Prishtinë', color: '#A8552B' }
const waiting = { id: 'ORD-30157', apiId: 'o1', stage: 'delivery', driver: null, client: shop, items: 4, total: 57.6, priority: 'Normal' }
const drivers = [
  { id: 'e1', name: 'Valon Berisha', role: 'driver', userId: 'u1' },
  { id: 'e2', name: 'Kujtim Hoxha', role: 'driver', userId: 'u2' },
]

function Dispatch({ initial }: { initial: typeof waiting[] }) {
  const [orders, setOrders] = React.useState(initial)
  return <DeliveriesScreen orders={orders} setOrders={setOrders} employees={drivers} businesses={[shop]} />
}
// The pickers' options are drivers' ids: two drivers may share a name (they are told apart by login).
const idOf = (name: string) => drivers.find((d) => d.name === name)!.id
const pick = (name: string) => fireEvent.change(screen.getByRole('combobox'), { target: { value: idOf(name) } })

describe('picking a driver in Awaiting dispatch', () => {
  test('on the device (sample workspace): the order goes to that driver', async () => {
    render(<Dispatch initial={[waiting]} />)
    expect(screen.getByRole('button', { name: /Awaiting dispatch \(1\)/ }).getAttribute('aria-pressed')).toBe('true')
    pick('Kujtim Hoxha')
    await waitFor(() => expect(screen.getByRole('button', { name: /Active routes \(1\)/ })).toBeTruthy())
    expect(screen.getByText('No orders awaiting')).toBeTruthy()
  })

  test('live: through the server; one that has moved on meanwhile is said so', async () => {
    const reload = vi.fn(async () => {})
    mzApp.current = { live: true, reload, user: null }
    const said: string[] = []
    registerToast((m: string) => { said.push(m) })
    const assign = vi.spyOn(api, 'assignDriver').mockRejectedValueOnce(new ApiError(422, 'WRONG_STAGE', 'order must be picked'))
    render(<Dispatch initial={[waiting]} />)
    pick('Valon Berisha')
    await waitFor(() => expect(said).toEqual(['This order has already moved on.']))
    expect(assign).toHaveBeenCalledWith('o1', 'u1')
    expect(reload).toHaveBeenCalled()
  })
})

describe('Dispatch, the rest of the way', () => {
  const inTransit = (o: Record<string, unknown>) => ({ ...waiting, id: 'ORD-30160', apiId: 'o2', driver: 'Valon Berisha', ...o })
  const said: string[] = []
  let off = () => {}
  const listen = () => { said.length = 0; off = registerToast((m: string) => { said.push(m); return 1 }) }
  afterEach(() => off())

  test('Auto-assign: no driver yet; nothing waiting; a driver with no login; two at once; a refusal', async () => {
    mzApp.current = { live: true, reload: vi.fn(async () => {}), user: null }
    listen()
    const { rerender } = render(<DeliveriesScreen orders={[waiting]} setOrders={() => {}} employees={[]} businesses={[shop]} />)
    fireEvent.click(screen.getByRole('button', { name: /Auto-assign routes/ }))
    expect(said.at(-1)).toBe('Invite a driver first (Team → Invite employee)')
    rerender(<DeliveriesScreen orders={[]} setOrders={() => {}} employees={drivers} businesses={[shop]} />)
    fireEvent.click(screen.getByRole('button', { name: /Auto-assign routes/ }))
    expect(said.at(-1)).toBe('Nothing waiting for a driver')
    const noLogin = [{ id: 'e9', name: 'Ilir Pa Llogari', role: 'driver' }]
    rerender(<DeliveriesScreen orders={[waiting]} setOrders={() => {}} employees={noLogin} businesses={[shop]} />)
    fireEvent.click(screen.getByRole('button', { name: /Auto-assign routes/ }))
    await waitFor(() => expect(said.at(-1)).toBe("1 order couldn't be assigned: Ilir Pa Llogari has no login yet"))
    const assign = vi.spyOn(api, 'assignDriver').mockResolvedValueOnce({} as never).mockResolvedValueOnce({} as never).mockRejectedValueOnce(new Error('the driver is off today'))
    const two = [waiting, { ...waiting, id: 'ORD-30158', apiId: 'o3', client: { ...shop, city: 'Pejë' } }]
    rerender(<DeliveriesScreen orders={two} setOrders={() => {}} employees={drivers} businesses={[shop]} />)
    fireEvent.click(screen.getByRole('button', { name: /Auto-assign routes/ }))
    await waitFor(() => expect(said.at(-1)).toMatch(/^2 orders assigned to/))
    rerender(<DeliveriesScreen orders={[waiting]} setOrders={() => {}} employees={drivers} businesses={[shop]} />)
    fireEvent.click(screen.getByRole('button', { name: /Auto-assign routes/ }))
    await waitFor(() => expect(said.at(-1)).toBe("1 order couldn't be assigned: the driver is off today"))
    expect(assign).toHaveBeenCalledTimes(3)
  })

  test('a stop moved to another driver from the route card, or refused; the Completed tab; a High-priority order waiting', async () => {
    mzApp.current = { live: true, reload: vi.fn(async () => {}), user: null }
    listen()
    vi.spyOn(api, 'assignDriver').mockResolvedValueOnce({} as never).mockRejectedValueOnce(new Error('already delivered'))
    const done = { ...waiting, id: 'ORD-30100', apiId: 'o0', stage: 'delivered', driver: null, deliveredAt: null, placed: '12 Aug' }
    const { rerender } = render(<DeliveriesScreen orders={[inTransit({}), done, { ...waiting, id: 'ORD-30199', priority: 'High' }]} setOrders={() => {}} employees={drivers} businesses={[shop]} />)
    const move = screen.getByRole('combobox', { name: 'Driver for ORD-30160' })
    fireEvent.change(move, { target: { value: idOf('Valon Berisha') } })        // the same driver: nothing to do
    fireEvent.change(move, { target: { value: idOf('Kujtim Hoxha') } })
    await waitFor(() => expect(said.at(-1)).toBe('ORD-30160 moved to Kujtim Hoxha'))
    fireEvent.change(move, { target: { value: idOf('Kujtim Hoxha') } })
    await waitFor(() => expect(said.at(-1)).toBe('already delivered'))
    fireEvent.click(screen.getByRole('button', { name: /^Completed/ }))
    const row = [...document.querySelectorAll('tbody tr')].find((r) => r.textContent!.includes('ORD-30100'))!
    expect(row.textContent).toContain('—')
    expect(row.textContent).toContain('12 Aug')
    rerender(<DeliveriesScreen orders={[]} setOrders={() => {}} employees={drivers} businesses={[shop]} />)
    fireEvent.click(screen.getByRole('button', { name: /^Completed/ }))
    expect(screen.getByText('No deliveries yet')).toBeTruthy()
    rerender(<DeliveriesScreen orders={[{ ...waiting, priority: 'High' }]} setOrders={() => {}} employees={drivers} businesses={[shop]} />)
    fireEvent.click(screen.getByRole('button', { name: /^Awaiting dispatch/ }))
    expect(document.querySelector('tbody')!.textContent).toContain('High')
  })
})
