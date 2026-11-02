// @vitest-environment jsdom
// staff-flows.test.tsx — the staff screens as people use them: a stage button
// pressed twice sends one request (and "already moved on" is said in the app's
// words), a driver's refused delivery keeps its cash, the sidebar counts
// today's work only, the order's Invoice tab shows the real invoice (never an
// invented number), the General Manager cancels from the drawer, the driver
// counts a shop's first empties without the catalog, a delivered
// order asks for its fiscal receipts only for
// those who may read them, Dispatch counts only the assignments that worked,
// and van sales is in the menu only where the server has it on.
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
  const shop = { id: 'b1', name: 'Market Liria', city: 'Prishtinë', color: '#345', limit: 900, balance: 420, terms: 14 }
  const open = (role: string) => render(<OrderDetail order={order({ client: shop })} role={role} products={[]} businesses={[]} onClose={() => {}} />)
  test('the manager sees the credit limit, the credit check and the Account', () => {
    staff('manager', ['ord.view', 'fin.view'])
    vi.spyOn(api, 'invoices').mockResolvedValue([])
    open('manager')
    expect(screen.getByText('Credit limit')).toBeTruthy()
    expect(screen.getByText(/Within credit/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Customer' }))
    expect(screen.getByText('Account')).toBeTruthy()
    expect(screen.getByText('Balance')).toBeTruthy()
  })
  for (const [role, perms] of [['driver', ['ord.view', 'log.view', 'log.assign']], ['warehouse', ['inv.view', 'inv.adjust', 'ord.view', 'log.view']]] as const) {
    test(`the ${role} sees the shop, but no credit limit, balance, terms or credit check`, () => {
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

describe('cancelling from the staff portal', () => {
  test('the General Manager cancels a pending order from its drawer', async () => {
    const cancel = vi.spyOn(api, 'cancel').mockResolvedValue({ order: {} })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    vi.spyOn(api, 'invoices').mockResolvedValue([])
    shell(staff('manager', ['ord.view', 'ord.approve', 'fin.view']), [order({ stage: 'pending' })])
    fireEvent.click(document.querySelector('tr.emp-row')!)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel order' }))
    await waitFor(() => expect(cancel).toHaveBeenCalledWith('a1', 'cancelled by the general manager'))
    expect(reload).toHaveBeenCalled()
    expect(toasts).toContainEqual(['ORD-30157 cancelled', 'warn'])
  })
  test('not once it is out for delivery, and never for the other roles', () => {
    vi.spyOn(api, 'invoices').mockResolvedValue([])
    shell(staff('manager', ['ord.view', 'ord.approve', 'fin.view']), [order({ stage: 'delivery' })])
    fireEvent.click(screen.getByRole('button', { name: /Completed/ }))
    fireEvent.click(screen.getAllByText('ORD-30157')[0])
    expect(screen.queryByRole('button', { name: 'Cancel order' })).toBeNull()
    cleanup()
    shell(staff('warehouse', ['inv.view', 'inv.adjust', 'ord.view']), [order({ stage: 'picking' })])
    fireEvent.click(document.querySelector('tr.emp-row')!)
    expect(screen.queryByRole('button', { name: 'Cancel order' })).toBeNull()
  })
})

describe("the driver's Proof tab counts empties without the catalog", () => {
  test("a shop's first crates: the line itself says it is returnable", async () => {
    vi.spyOn(api, 'empties').mockResolvedValue({ balances: [], total: { qty: 0, value: 0 } } as never)
    staff('driver', ['ord.view', 'log.view'])
    const crates = { sku: 'BIR-001', name: 'Birra Peja 0.5L × 20', qty: 6, price: 16.8, returnable: true, productId: 'p-crate' }
    render(<OrderDetail order={order({ stage: 'delivery', driver: 'Valon', lines: [crates, { sku: 'UJE-001', name: 'Ujë', qty: 2, price: 3.6 }] })} role="driver" products={[]} businesses={[]} onClose={() => {}} onAdvance={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Proof' }))
    expect(await screen.findByRole('heading', { name: 'Empties' })).toBeTruthy()
    expect(screen.getByText('+6 with this delivery', { exact: false })).toBeTruthy()
    expect(screen.getByLabelText('Empties returned: Birra Peja 0.5L × 20')).toBeTruthy()
    expect(screen.queryByLabelText('Empties returned: Ujë')).toBeNull()
  })
})

describe("a delivered order's fiscal receipts", () => {
  const open = (role: string) => render(<OrderDetail order={order({ stage: 'delivered', deliveredAt: NOW })} role={role} products={[]} businesses={[]} onClose={() => {}} />)
  test('the driver and the warehouse never ask for them (the server would refuse: 403)', () => {
    for (const [role, perms] of [['driver', ['ord.view', 'log.view']], ['warehouse', ['inv.view', 'ord.view', 'log.view']]] as const) {
      const receipts = vi.spyOn(api, 'fiscalReceipts').mockResolvedValue([])
      staff(role, [...perms])
      open(role)
      expect(receipts, role).not.toHaveBeenCalled()
      cleanup(); vi.restoreAllMocks()
    }
  })
  test('Finance does', async () => {
    const receipts = vi.spyOn(api, 'fiscalReceipts').mockResolvedValue([])
    vi.spyOn(api, 'invoices').mockResolvedValue([])
    staff('finance', ['ord.view', 'fin.view', 'fin.invoice'])
    open('finance')
    await waitFor(() => expect(receipts).toHaveBeenCalledWith('a1'))
  })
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
