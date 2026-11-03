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
const pick = (name: string) => fireEvent.change(screen.getByRole('combobox'), { target: { value: name } })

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
