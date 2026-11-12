// @vitest-environment jsdom
// staff-flows.test.tsx — the staff screens as people use them: a stage button
// pressed twice sends one request (and "already moved on" is said in the app's
// words), a driver's refused delivery keeps its cash, the sidebar counts
// today's work only, the order's Invoice tab shows the real invoice (never an
// invented number), Dispatch counts only the assignments that worked, drivers
// are told apart by login (not by name), a full phone never says "saved", and
// van sales is in the menu only where the server has it on.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'
import { mzApp, registerToast } from '../runtime.ts'
import { clearOutbox, queued, unsent } from '../outbox.ts'
import { loadFeatures, resetFeatures } from '../features.ts'
import { EmployeeShell } from './employee-shell.tsx'
import { OrderDetail } from './order-detail.tsx'
import { DeliveriesScreen } from './deliveries.tsx'

vi.mock('./leaflet-map.tsx', () => ({ RouteMap: () => null }))

const toasts: [string, string | undefined][] = []
let offToast: () => void
const reload = vi.fn(async () => {})
beforeEach(() => {
  toasts.length = 0; reload.mockClear(); localStorage.clear()
  offToast = registerToast((m, o) => { toasts.push([m, o?.kind]); return 1 })
  window.scrollTo = () => {}
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); clearOutbox(); offToast(); mzApp.current = null; resetFeatures() })

const NOW = new Date().toISOString()
const DAYS_AGO = new Date(Date.now() - 3 * 86400_000).toISOString()
const order = (o: Record<string, unknown> = {}) => ({
  id: 'ORD-30157', apiId: 'a1', clientId: 'b1', client: { id: 'b1', name: 'Market Liria', city: 'Prishtinë', color: '#345' },
  total: 20, amountDue: 20, items: 2, placed: '09:00', placedAt: DAYS_AGO, deliveryDate: null, channel: 'Portal', priority: 'Normal',
  notes: '', driver: null, lines: [{ sku: 'BIR-001', name: 'Birra Peja', qty: 2, price: 10 }],
  approvedAt: null, invoicedAt: null, pickedAt: null, deliveredAt: null, stage: 'pending', ...o,
})
const staff = (role: string, permissions: string[] = []) => {
  const user = { type: 'staff', live: true, email: `${role}@d.test`, permissions, emp: { name: 'Valon', role } }
  mzApp.current = { live: true, reload, user } as never
  return user
}
const shell = (user: object, orders: object[]) => render(
  <EmployeeShell user={user} orders={orders} setOrders={() => {}} products={[]} setProducts={() => {}} businesses={[]} onSignOut={() => {}} />)
const rowButton = () => document.querySelector<HTMLButtonElement>('tr.emp-row button.btn-accent')!

describe('a stage button', () => {
  test('pressed twice sends the step once', () => {
    const step = vi.spyOn(api, 'advanceOrder').mockReturnValue(new Promise(() => {}))
    shell(staff('warehouse'), [order({ stage: 'picking' })])
    fireEvent.click(rowButton()); fireEvent.click(rowButton())
    expect(step).toHaveBeenCalledOnce()
  })
  test('an order someone already moved on: a message in the app\'s words, and the list reloads', async () => {
    vi.spyOn(api, 'advanceOrder').mockRejectedValue(new ApiError(422, 'WRONG_STAGE', 'order is "delivery", expected "picking"', { stage: 'delivery' }))
    shell(staff('warehouse'), [order({ stage: 'picking' })])
    fireEvent.click(rowButton())
    await waitFor(() => expect(toasts).toEqual([['This order has already moved on.', 'warn']]))
    expect(reload).toHaveBeenCalled()
  })
})

describe("a driver's delivery", () => {
  const confirmWithCash = async () => {
    vi.spyOn(api, 'empties').mockResolvedValue({ balances: [] } as never)
    shell(staff('driver', ['ord.view', 'log.view']), [order({ stage: 'delivery', driver: 'Valon' })])
    fireEvent.click(document.querySelector('tr.emp-row')!)
    fireEvent.click(await screen.findByRole('button', { name: 'Proof' }))
    fireEvent.change(screen.getByPlaceholderText('Only if paid in cash'), { target: { value: '20' } })
    fireEvent.click(document.querySelector('.od-hd-r .btn-accent')!)
  }
  test('refused because someone else delivered it: the cash is kept on the phone and the driver is told', async () => {
    const step = vi.spyOn(api, 'advanceOrder').mockRejectedValue(new ApiError(422, 'WRONG_STAGE', 'order is "delivered", expected "delivery"', { stage: 'delivered' }))
    await confirmWithCash()
    await waitFor(() => expect(unsent()).toHaveLength(1))
    expect(step.mock.calls[0][1]).toMatchObject({ cash: '20', at: expect.any(String) })
    expect(unsent()[0]).toMatchObject({ apiId: 'a1', code: 'ORD-30157', shop: 'Market Liria', cash: 20, names: { 'BIR-001': 'Birra Peja' } })
    expect(toasts).toContainEqual(["ORD-30157 was already delivered by someone else. The €20.00 you collected wasn't recorded: hand it to Finance.", 'danger'])
  })
  test('no signal: queued with the same time the server was sent, so a lost answer replays as the same delivery', async () => {
    const step = vi.spyOn(api, 'advanceOrder').mockRejectedValue(new ApiError(0, 'NETWORK'))
    await confirmWithCash()
    await waitFor(() => expect(queued()).toHaveLength(1))
    expect(queued()[0].at).toBe(step.mock.calls[0][1]!.at)
  })
  test('no signal and a full phone: never "saved" — the driver is told, and the delivery stays open with what was typed', async () => {
    vi.spyOn(api, 'advanceOrder').mockRejectedValue(new ApiError(0, 'NETWORK'))
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('quota', 'QuotaExceededError') })
    await confirmWithCash()
    await waitFor(() => expect(toasts).toContainEqual(["No signal, and this phone's storage is full: ORD-30157 was not saved. Confirm it again where there is signal.", 'danger']))
    expect(toasts.some(([m]) => /saved on this phone/.test(m))).toBe(false)
    expect(queued()).toEqual([])
    expect((screen.getByPlaceholderText('Only if paid in cash') as HTMLInputElement).value).toBe('20')
  })
  test('two drivers with the same name: each sees only the stops given to their own login', () => {
    const user = { type: 'staff', live: true, email: 'valon@d.test', permissions: ['ord.view', 'log.view'], emp: { id: 'u-valon-1', name: 'Valon', role: 'driver' } }
    mzApp.current = { live: true, reload, user } as never
    shell(user, [
      order({ id: 'ORD-1', apiId: 'o1', stage: 'delivery', driver: 'Valon', driverId: 'u-valon-1' }),
      order({ id: 'ORD-2', apiId: 'o2', stage: 'delivery', driver: 'Valon', driverId: 'u-valon-2' }),
      order({ id: 'ORD-3', apiId: 'o3', stage: 'delivery', driver: null, driverId: null }),
    ])
    const rows = Array.from(document.querySelectorAll('tr.emp-row')).map((r) => r.querySelector('.mono')?.textContent)
    expect(rows).toEqual(['ORD-1', 'ORD-3'])
  })
})

describe("the sidebar's progress", () => {
  test("counts what was done today, not all time", () => {
    const done = [order({ id: 'ORD-1', apiId: 'o1', stage: 'delivered', invoicedAt: NOW }),
      ...[2, 3, 4].map((n) => order({ id: `ORD-${n}`, apiId: `o${n}`, stage: 'delivered', invoicedAt: DAYS_AGO }))]
    const waiting = [order({ id: 'ORD-5', apiId: 'o5', stage: 'approved' }), order({ id: 'ORD-6', apiId: 'o6', stage: 'approved' })]
    shell(staff('finance', ['fin.view']), [...done, ...waiting])
    expect(document.querySelector('.emp-side-stat .mono')!.textContent).toBe('1 / 3')
  })
})

describe("the order's Invoice tab", () => {
  const open = (o: object) => render(<OrderDetail order={o} role="finance" products={[]} businesses={[]} onClose={() => {}} />)
  test('shows the real invoice, loaded for staff screens that do not keep the list', async () => {
    staff('finance', ['fin.view'])
    vi.spyOn(api, 'invoices').mockResolvedValue([{ id: 'i1', code: 'INV-2026-00077', order_id: 'a1', business_id: 'b1', status: 'open', issue_date: '2026-10-01', due_date: '2026-10-31' }])
    open(order({ stage: 'picking', invoicedAt: DAYS_AGO }))
    fireEvent.click(screen.getByRole('button', { name: 'Invoice' }))
    expect(await screen.findByText('INV-2026-00077')).toBeTruthy()
    expect(document.body.textContent).not.toContain('INV-30157')
  })
  test('says there is no invoice yet instead of inventing a number', async () => {
    staff('finance', ['fin.view'])
    vi.spyOn(api, 'invoices').mockResolvedValue([])
    open(order({ stage: 'approved' }))
    fireEvent.click(screen.getByRole('button', { name: 'Invoice' }))
    expect(await screen.findByText('No invoice yet')).toBeTruthy()
    expect(document.body.textContent).not.toContain('INV-30157')
  })
})

describe("the order drawer shows a shop's money only to fin.view", () => {
  const shop = { id: 'b1', name: 'Market Liria', city: 'Prishtinë', color: '#345', balance: 420, terms: 14 }
  const open = (role: string) => render(<OrderDetail order={order({ client: shop })} role={role} products={[]} businesses={[]} onClose={() => {}} />)
  test('the manager sees what the shop owes and the Account, and no credit limit', () => {
    staff('manager', ['ord.view', 'fin.view'])
    vi.spyOn(api, 'invoices').mockResolvedValue([])
    open('manager')
    expect(screen.getByText('Balance').nextElementSibling!.textContent).toMatch(/420/)
    for (const text of ['Credit limit', 'Within credit', 'Tier']) expect(document.body.textContent).not.toContain(text)
    fireEvent.click(screen.getByRole('button', { name: 'Customer' }))
    expect(screen.getByText('Account')).toBeTruthy()
    expect(screen.getByText('Balance')).toBeTruthy()
  })
  for (const [role, perms] of [['driver', ['ord.view', 'log.view', 'log.assign']], ['warehouse', ['inv.view', 'inv.adjust', 'ord.view', 'log.view']]] as const) {
    test(`the ${role} sees the shop, but no balance or terms`, () => {
      staff(role, [...perms])
      // The server leaves these out for them; even if a stale copy had them, nothing shows.
      open(role)
      for (const tab of ['Customer', ...(role === 'driver' ? ['Overview'] : [])]) {
        fireEvent.click(screen.getByRole('button', { name: tab }))
        expect(document.body.textContent).toContain('Market Liria')
        for (const text of ['Credit limit', 'Balance', 'Payment terms', 'Within credit', 'No credit limit set', 'Account']) expect(document.body.textContent, `${tab}: ${text}`).not.toContain(text)
      }
    })
  }
})

describe('Dispatch: auto-assign', () => {
  test('counts only the orders that were assigned, and reports the rest', async () => {
    mzApp.current = { live: true, reload, user: { type: 'owner' } } as never
    vi.spyOn(api, 'assignDriver').mockResolvedValueOnce({} as never).mockRejectedValueOnce(new ApiError(422, 'WRONG_STAGE', 'order must be picked', { stage: 'delivered' }))
    const ready = [order({ id: 'ORD-1', apiId: 'o1', stage: 'delivery' }), order({ id: 'ORD-2', apiId: 'o2', stage: 'delivery' })]
    render(<DeliveriesScreen orders={ready} setOrders={() => {}} employees={[{ id: 'e1', userId: 'u1', name: 'Valon', role: 'driver' }]} businesses={[]} />)
    fireEvent.click(screen.getByRole('button', { name: /Auto-assign routes/ }))
    await waitFor(() => expect(toasts).toEqual([
      ['1 order assigned to 1 driver', 'ok'],
      ["1 order couldn't be assigned: This order has already moved on.", 'danger'],
    ]))
  })
})

describe('Dispatch: two drivers with the same name', () => {
  test('each has their own route, and a stop moves to the one picked, by login', async () => {
    mzApp.current = { live: true, reload, user: { type: 'owner' } } as never
    const assign = vi.spyOn(api, 'assignDriver').mockResolvedValue({} as never)
    const drivers = [{ id: 'e1', userId: 'u1', name: 'Valon Berisha', role: 'driver' }, { id: 'e2', userId: 'u2', name: 'Valon Berisha', role: 'driver' }]
    const onRoad = [
      order({ id: 'ORD-1', apiId: 'o1', stage: 'delivery', driver: 'Valon Berisha', driverId: 'u1' }),
      order({ id: 'ORD-2', apiId: 'o2', stage: 'delivery', driver: 'Valon Berisha', driverId: 'u2', clientId: 'b2', client: { id: 'b2', name: 'Kafe Sheshi', city: 'Prishtinë', color: '#543' } }),
    ]
    render(<DeliveriesScreen orders={onRoad} setOrders={() => {}} employees={drivers} businesses={[]} />)
    const routes = Array.from(document.querySelectorAll('.dsp-card')).map((c) => Array.from(c.querySelectorAll('.route-stop .mono')).map((m) => m.textContent))
    expect(routes).toEqual([['ORD-1'], ['ORD-2']])
    fireEvent.change(screen.getByLabelText('Driver for ORD-1'), { target: { value: 'e2' } })
    await waitFor(() => expect(assign).toHaveBeenCalledWith('o1', 'u2'))
  })
})

describe('van sales in the menu (features.ts)', () => {
  const menu = () => Array.from(document.querySelectorAll('.port-nav-item')).map((e) => e.textContent)
  test('switched off on the server: no My van for the driver, no Vans for the warehouse', () => {
    shell(staff('driver', ['log.van']), [])
    expect(menu().some((l) => l?.includes("Today's route"))).toBe(true)
    expect(menu().some((l) => l?.includes('My van'))).toBe(false)
    cleanup()
    shell(staff('warehouse', ['inv.adjust', 'inv.receive']), [])
    expect(menu().some((l) => l?.includes('Vans'))).toBe(false)
  })
  test('switched on: both come back', async () => {
    vi.spyOn(api, 'get').mockResolvedValue({ features: { vanSales: true } })
    await loadFeatures()
    shell(staff('driver', ['log.van']), [])
    expect(menu().some((l) => l?.includes('My van'))).toBe(true)
    cleanup()
    shell(staff('warehouse', ['inv.adjust', 'inv.receive']), [])
    expect(menu().some((l) => l?.includes('Vans'))).toBe(true)
  })
})
