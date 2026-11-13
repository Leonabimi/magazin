// @vitest-environment jsdom
// staff-states.test.tsx — the staff portal in the states a quiet demo never
// reaches: a manager with a pile of orders, stock out and low, a shop that owes
// a lot (no credit-limit alert any more) and one that stopped ordering; the
// High-priority filter, a search
// that finds nothing, everything selected at once; the warehouse's stock levels;
// Finance's late invoices, a payment from shop credit, a list that won't load;
// and the offline sample, where a step is taken on the device. Also Finance with
// nothing owed, a payment with no signal, and refusals with no reason; the
// driver's route (one order at a stop, two at one).
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'
import { mzApp, registerToast } from '../runtime.ts'
import { EmployeeShell } from './employee-shell.tsx'

vi.mock('./leaflet-map.tsx', () => ({ RouteMap: () => null }))
const toasts: string[] = []
let off: () => void
beforeEach(() => { toasts.length = 0; off = registerToast((m: string) => { toasts.push(m); return 1 }); window.scrollTo = () => {} })
afterEach(() => { cleanup(); vi.restoreAllMocks(); off(); mzApp.current = null; localStorage.clear() })

const DAY = 86_400_000
const ago = (d: number) => new Date(Date.now() - d * DAY).toISOString()
const liria = { id: 'b1', name: 'Market Liria', city: 'Prishtinë', color: '#345', balance: 950 }
const ylli = { id: 'b2', name: 'Market Ylli', city: 'Gjilan', color: '#543', balance: 0 }
let n = 0
const order = (o: Record<string, unknown> = {}) => ({
  id: `ORD-${30100 + ++n}`, apiId: `a${n}`, clientId: 'b1', client: liria, total: 20, items: 2, placed: '09:00', placedAt: ago(0),
  deliveryDate: null, channel: 'Portal', priority: 'Normal', notes: '', driver: null, lines: [{ sku: 'BIR-001', name: 'Birra Peja', qty: 2, price: 10 }],
  approvedAt: null, invoicedAt: null, pickedAt: null, deliveredAt: null, stage: 'pending', ...o,
})
const products = [
  { id: 'p1', sku: 'BIR-001', name: 'Birra Peja', cat: 'Beer', stock: 0, par: 10, price: 14.4 },
  { id: 'p2', sku: 'UJE-001', name: 'Ujë Rugove', cat: 'Water', stock: 3, par: 10, price: 3.6 },
  { id: 'p3', sku: 'RAK-001', name: 'Raki', cat: 'Spirits', stock: 50, par: 10, price: 9.5 },
]
const staff = (role: string, permissions: string[] = [], live = true) => {
  const user = { type: 'staff', live, email: `${role}@d.test`, permissions, emp: { name: 'Valon', role } }
  mzApp.current = { live, reload: vi.fn(async () => {}), user } as never
  return user
}
const shell = (user: object, orders: object[], setOrders = vi.fn()) => {
  render(<EmployeeShell user={user} orders={orders} setOrders={setOrders} products={products} setProducts={() => {}} businesses={[liria, ylli]} onSignOut={() => {}} />)
  return setOrders
}
const navTo = (label: RegExp) => fireEvent.click(screen.getAllByRole('button', { name: label }).find((b) => b.classList.contains('port-nav-item'))!)

describe('the General Manager with a lot going on', () => {
  // Five waiting (one High), a shop that owes a lot, and Market Ylli that ordered weekly and then stopped.
  const quiet = [40, 33, 26, 19].map((d) => order({ clientId: 'b2', client: ylli, stage: 'delivered', placedAt: ago(d), deliveredAt: ago(d) }))
  const waiting = () => [order({ priority: 'High' }), order(), order(), order(), order()]

  test('attention, alerts, the High filter, a search that finds nothing, select all', async () => {
    vi.spyOn(api, 'invoices').mockResolvedValue([])
    shell(staff('manager', ['ord.view', 'ord.approve', 'fin.view']), [...waiting(), ...quiet])
    expect(document.querySelector('.emp-kpi-grid')!.textContent).toContain('approve these first')
    fireEvent.click(screen.getByRole('button', { name: 'High priority' }))
    expect(document.querySelectorAll('tr.emp-row')).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: /^All \(5\)/ }))
    fireEvent.click(document.querySelector('thead input[type=checkbox]')!)
    expect(document.querySelector('.emp-toolbar .btn-accent')!.textContent).toMatch(/\(5\)$/)
    fireEvent.click(document.querySelector('thead input[type=checkbox]')!)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'nothing like it' } })
    expect(screen.getByText('All done')).toBeTruthy()
    navTo(/Alerts/)
    const alerts = document.querySelector('main')!.textContent!
    for (const s of ['Out of stock', 'Birra Peja', 'Shops that stopped ordering', 'Market Ylli']) expect(alerts).toContain(s)
    expect(alerts).not.toContain('Near credit limit')
    navTo(/Completed/)
    expect(screen.getByText('Nothing matches these filters.')).toBeTruthy()
  })

  test('a cancel that leaves money paid says it goes to the shop\'s credit', async () => {
    vi.spyOn(api, 'invoices').mockResolvedValue([])
    vi.spyOn(api, 'cancel').mockResolvedValue({ credited: 12.5 } as never)
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    shell(staff('manager', ['ord.view', 'ord.approve', 'fin.view']), [order()])
    fireEvent.click(document.querySelector('tr.emp-row')!)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel order' }))
    await waitFor(() => expect(toasts).toEqual([expect.stringMatching(/cancelled — €12\.50 paid goes to the shop's credit/)]))
  })
})

describe('the warehouse', () => {
  test('stock out, low and healthy; by category; a search that finds nothing; nothing completed yet', () => {
    shell(staff('warehouse', ['inv.view', 'inv.adjust', 'ord.view']), [order({ stage: 'picking' })])
    expect(document.querySelector('.emp-kpi-grid')!.textContent).toContain('Birra Peja, Ujë Rugove')
    navTo(/Inventory/)
    const pills = () => [...document.querySelectorAll('main .pill')].map((p) => p.textContent)
    expect(pills()).toEqual(expect.arrayContaining(['Out of stock', 'Reorder', 'Healthy']))
    fireEvent.click(screen.getByRole('button', { name: /^Spirits/ }))
    expect(pills()).toEqual(['Healthy'])
    fireEvent.click(screen.getAllByRole('button', { name: /^All/ }).find((b) => b.classList.contains('fchip'))!)
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'zzz' } })
    expect(screen.getByText('No products match these filters.')).toBeTruthy()
    navTo(/Completed/)
    expect(screen.getByText('Nothing completed yet')).toBeTruthy()
  })
})

describe('Finance receivables', () => {
  const inv = (o: Record<string, unknown>) => ({ id: 'i1', code: 'INV-2026-00041', business_id: 'b1', business_name: 'Market Liria', total: 50, amount_paid: 0, amount_credited: 0, balance: 50, status: 'open', issue_date: '2026-09-01', due_date: '2026-09-15', overdue: true, ...o })
  test('late invoices with their days; a payment from shop credit is said as credit used', async () => {
    vi.spyOn(api, 'invoices').mockResolvedValue([inv({}), inv({ id: 'i2', code: 'INV-2026-00042', due_date: null, overdue: false, balance: 20, total: 20 })] as never)
    vi.spyOn(api, 'shopCredit').mockResolvedValue({ available: 30, movements: [] })
    const pay = vi.spyOn(api, 'payInvoice').mockResolvedValue({} as never)
    shell(staff('finance', ['fin.view', 'fin.payment']), [])
    navTo(/Receivables/)
    expect((await screen.findAllByText(/days late/)).length).toBeGreaterThan(0)
    fireEvent.click(screen.getAllByRole('button', { name: 'Record payment' })[0])
    const dialog = document.querySelector('.modal') as HTMLElement
    await within(dialog).findByRole('option', { name: /credit/i })          // the shop's credit arrives a moment later
    fireEvent.change(within(dialog).getByRole('combobox'), { target: { value: 'credit' } })
    fireEvent.click([...dialog.querySelectorAll('button')].find((b) => b.textContent === 'Record payment')!)
    await waitFor(() => expect(pay).toHaveBeenCalledWith('i1', expect.anything(), 'credit', expect.anything()))
    expect(toasts.at(-1)).toMatch(/of shop credit used on INV-2026-00041/)
  })
  test("a list that won't load says why", async () => {
    vi.spyOn(api, 'invoices').mockRejectedValue(new ApiError(500, 'INTERNAL', 'internal server error'))
    shell(staff('finance', ['fin.view', 'fin.payment']), [])
    navTo(/Receivables/)
    expect(await screen.findByText("Couldn't load receivables")).toBeTruthy()
  })
})

describe('the offline sample', () => {
  test('a step is taken on the device: approved by the manager, delivered by the driver with their name', () => {
    const managerSet = shell(staff('manager', ['ord.view', 'ord.approve'], false), [order()])
    fireEvent.click(document.querySelector<HTMLButtonElement>('tr.emp-row button.btn-accent')!)
    const [approved] = managerSet.mock.calls[0][0]([order({ id: 'ORD-30101' })].map((o) => ({ ...o, id: document.querySelector('tr.emp-row b')!.textContent })))
    expect(approved).toMatchObject({ stage: 'approved', approvedAt: expect.any(String) })
    cleanup()
    const driverSet = shell(staff('driver', ['ord.view', 'log.view'], false), [order({ stage: 'delivery', driver: 'Valon' })])
    fireEvent.click(document.querySelector<HTMLButtonElement>('tr.emp-row button.btn-accent')!)
    expect(driverSet).toHaveBeenCalled()
  })
})

describe('the staff portal: what is left', () => {
  const inv = (o: Record<string, unknown>) => ({ id: 'i1', code: 'INV-2026-00041', business_id: 'b1', business_name: 'Market Liria', total: 50, amount_paid: 0, amount_credited: 0, status: 'open', issue_date: '2026-09-01', due_date: '2026-09-15', overdue: true, ...o })

  test('Finance: nothing owed (empty bars); a payment with no signal or no reason; a statement with no company name; leaving before the list loads', async () => {
    let answer!: (v: unknown) => void
    const list = vi.spyOn(api, 'invoices').mockImplementationOnce(() => new Promise((r) => { answer = r }) as never)
    shell(staff('finance', ['fin.view', 'fin.payment']), [])
    navTo(/Receivables/)
    cleanup()
    answer([])
    list.mockResolvedValueOnce([inv({ status: 'paid' })] as never)
    shell(staff('finance', ['fin.view', 'fin.payment']), [])
    navTo(/Receivables/)
    await waitFor(() => expect(document.querySelectorAll('.emp-ar-bucket')).toHaveLength(4))
    expect([...document.querySelectorAll<HTMLElement>('.emp-ar-bucket .bar i')].map((i) => i.style.width)).toEqual(['0%', '0%', '0%', '0%'])
    cleanup()
    list.mockResolvedValue([inv({})] as never)
    vi.spyOn(api, 'shopCredit').mockResolvedValue({ available: 0, movements: [] })
    vi.spyOn(api, 'payInvoice').mockRejectedValueOnce(new ApiError(0, 'NETWORK', 'x')).mockRejectedValueOnce(new Error(''))
    vi.spyOn(api, 'statement').mockReturnValue(new Promise(() => {}) as never)
    shell(staff('finance', ['fin.view', 'fin.payment']), [])
    navTo(/Receivables/)
    const pay = (await screen.findAllByRole('button', { name: 'Record payment' }))[0]
    fireEvent.click(pay)
    const save = () => fireEvent.click([...document.querySelectorAll<HTMLButtonElement>('.modal button')].find((b) => b.textContent === 'Record payment')!)
    save()
    await waitFor(() => expect(toasts.at(-1)).toBe("Can't reach the server — try again when you're online."))
    save()
    await waitFor(() => expect(toasts.at(-1)).toBe('Payment failed'))
    fireEvent.click(document.querySelector<HTMLElement>('.modal .btn')!)
    fireEvent.click(screen.getAllByRole('button', { name: 'Market Liria' })[0])
    await waitFor(() => expect(document.querySelector('.modal')).toBeTruthy())
  })

  test('the manager: a step or a cancel refused with no reason says what failed', async () => {
    vi.spyOn(api, 'invoices').mockResolvedValue([])
    vi.spyOn(api, 'approve').mockRejectedValue(new Error(''))
    vi.spyOn(api, 'cancel').mockRejectedValue(new Error(''))
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    shell(staff('manager', ['ord.view', 'ord.approve', 'ord.create']), [order()])
    fireEvent.click(document.querySelector<HTMLButtonElement>('tr.emp-row button.btn-accent')!)
    await waitFor(() => expect(toasts.at(-1)).toBe('Action failed'))
    fireEvent.click(document.querySelector<HTMLElement>('tr.emp-row')!)
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel order' }))
    await waitFor(() => expect(toasts.at(-1)).toBe('Could not cancel the order'))
  })
})

describe("the driver's route", () => {
  test('a stop with one order opens it from the name, shows its note and that it has no driver yet; a shop with a phone can be called', async () => {
    vi.spyOn(api, 'empties').mockResolvedValue({ balances: [] } as never)
    const user = staff('driver', ['ord.view', 'log.view'])
    render(<EmployeeShell user={user} orders={[order({ stage: 'delivery', driver: null, notes: 'Back door, after 10:00', clientId: 'b2', client: ylli })]} setOrders={vi.fn()} products={products} setProducts={() => {}}
      businesses={[liria, { ...ylli, phone: '+383 44 555 666' }]} onSignOut={() => {}} />)
    fireEvent.click(screen.getAllByRole('button', { name: /Today's route/ })[0])
    const stop = await waitFor(() => { const s = [...document.querySelectorAll<HTMLElement>('.drv-stop:not(.drv-depot)')]; expect(s).toHaveLength(1); return s[0] })
    expect(stop.textContent).toContain('Back door, after 10:00')
    expect(stop.textContent).toContain('Unassigned')
    expect(within(stop).getByRole('link', { name: 'Call Market Ylli' }).getAttribute('href')).toBe('tel:+38344555666')
    fireEvent.click(stop.querySelector('[role=button]')!)
    expect(document.querySelector('.od-drawer')).toBeTruthy()
  })

  test('a stop with two orders: each row opens its own order', async () => {
    vi.spyOn(api, 'empties').mockResolvedValue({ balances: [] } as never)
    shell(staff('driver', ['ord.view', 'log.view']), [order({ stage: 'delivery', driver: 'Valon' }), order({ stage: 'delivery', driver: 'Valon' })])
    fireEvent.click(screen.getAllByRole('button', { name: /Today's route/ })[0])
    const rows = await waitFor(() => { const r = [...document.querySelectorAll<HTMLElement>('.drv-order-row')]; expect(r).toHaveLength(2); return r })
    const code = rows[1].querySelector('.mono')!.textContent
    fireEvent.click(rows[1])
    expect(document.querySelector('.od-drawer')!.textContent).toContain(code)
  })
})
