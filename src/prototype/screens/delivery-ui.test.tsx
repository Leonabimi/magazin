// @vitest-environment jsdom
// delivery-ui.test.tsx — the delivery schedule in the app: Workspace settings
// (days, cut-off, minimum), the delivery-day / Late badge on orders, and the
// standing-orders list with pause / stop.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api from '../../api.ts'
import type { StandingOrder } from '../../api.ts'
import { WorkspaceSettingsScreen } from './settings.tsx'
import { DeliveryDay } from './order-cards.tsx'
import { RepeatPicker, StandingOrdersList } from './standing.tsx'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const inDays = (n: number) => iso(new Date(Date.now() + n * 86_400_000))

describe('Workspace settings → Deliveries', () => {
  const ws = { name: 'Dardania Pije', vat_id: '811234567', address: 'Prishtinë', country: 'XK', deliveryDays: [1, 2, 3, 4, 5, 6], orderCutoff: '16:00', minOrder: 0, deliveryDates: [inDays(1), inDays(2)] }
  test('saves weekdays, cut-off and a comma-decimal minimum', async () => {
    vi.spyOn(api, 'workspace').mockResolvedValue(ws)
    const save = vi.spyOn(api, 'updateWorkspace').mockImplementation(async (w) => ({ ...ws, ...w }))
    render(<WorkspaceSettingsScreen live />)
    fireEvent.click(await screen.findByRole('button', { name: 'Sat' }))   // stop delivering Saturdays
    fireEvent.click(screen.getByRole('button', { name: 'Sun' }))          // start on Sundays
    fireEvent.change(screen.getByLabelText('Order cut-off'), { target: { value: '14:30' } })
    fireEvent.change(screen.getByLabelText('Minimum order (€, 0 = none)'), { target: { value: '49,90' } })
    expect(screen.getByText(/Shops can't send orders under €49.90/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(save).toHaveBeenCalled())
    expect(save.mock.calls[0][0]).toMatchObject({ deliveryDays: [1, 2, 3, 4, 5, 7], orderCutoff: '14:30', minOrder: 49.9 })
  })
  test('the last delivery day cannot be switched off', async () => {
    vi.spyOn(api, 'workspace').mockResolvedValue({ ...ws, deliveryDays: [3] })
    render(<WorkspaceSettingsScreen live />)
    const wed = await screen.findByRole('button', { name: 'Wed' })
    fireEvent.click(wed)
    expect(wed.getAttribute('aria-pressed')).toBe('true')
  })
})

describe('DeliveryDay badge', () => {
  test('upcoming day, late, and nothing once delivered', () => {
    const { container, rerender } = render(<DeliveryDay order={{ stage: 'approved', deliveryDate: inDays(1) }} />)
    expect(container.textContent).toBe('Tomorrow')
    rerender(<DeliveryDay order={{ stage: 'picking', deliveryDate: inDays(-2) }} />)
    expect(container.textContent).toMatch(/^Late · due /)
    rerender(<DeliveryDay order={{ stage: 'delivered', deliveryDate: inDays(-2) }} />)
    expect(container.textContent).toBe('')
    rerender(<DeliveryDay order={{ stage: 'pending', deliveryDate: null }} />)
    expect(container.textContent).toBe('')
  })
})

describe('standing orders', () => {
  test('RepeatPicker toggles only the delivery days it is given', () => {
    const onChange = vi.fn()
    render(<RepeatPicker allowed={[1, 4]} value={[4]} onChange={onChange} />)
    expect(screen.queryByRole('button', { name: 'Tue' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Mon' }))
    expect(onChange).toHaveBeenCalledWith([1, 4])
    fireEvent.click(screen.getByRole('button', { name: 'Thu' }))
    expect(onChange).toHaveBeenLastCalledWith([])
  })

  const so: StandingOrder = {
    id: 's1', business_id: 'b1', business_name: 'Market Liria', days: [1, 4], notes: '', active: true,
    lines: [{ productId: 'p', qty: 4, sku: 'BIR-001', name: 'Birra Peja', price: 14.4 }],
    next_delivery: inDays(1), last_run: { delivery_date: inDays(-3), status: 'partial', order_id: 'o' },
  }
  test('lists days, lines, next delivery and a short-stock warning; pause and stop call the API', async () => {
    vi.spyOn(api, 'standingOrders').mockResolvedValue([so])
    const update = vi.spyOn(api, 'updateStanding').mockResolvedValue({ ...so, active: false })
    const del = vi.spyOn(api, 'deleteStanding').mockResolvedValue({})
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<StandingOrdersList showShop />)
    expect(await screen.findByText('Market Liria · Every Mon, Thu')).toBeTruthy()
    expect(screen.getByText(/4 × Birra Peja/)).toBeTruthy()
    expect(screen.getByText(/Next: delivery Tomorrow/)).toBeTruthy()
    expect(screen.getByText('Last one was short on stock')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }))
    await waitFor(() => expect(update).toHaveBeenCalledWith('s1', { active: false }))
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }))
    await waitFor(() => expect(del).toHaveBeenCalledWith('s1'))
  })
  test('renders nothing when there are none', async () => {
    const list = vi.spyOn(api, 'standingOrders').mockResolvedValue([])
    const { container } = render(<StandingOrdersList />)
    await waitFor(() => expect(list).toHaveBeenCalled())
    expect(container.textContent).toBe('')
  })
})
