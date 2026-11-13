// @vitest-environment jsdom
// driver-zones.test.tsx — the Owner gives drivers their delivery zones in Team
// (when inviting them, or later with Edit; an invite the plan refuses says why),
// Dispatch's Auto-assign sends a zone's orders to its driver, and the Owner moves
// a delivery to another driver from the route card. Team's refusals (an invite,
// a removal) in words, and its edits on the device with the offline sample.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import api from '../../api.ts'
import { mzApp, registerToast } from '../runtime.ts'
import { EmployeesScreen } from './employees.tsx'
import { DeliveriesScreen } from './deliveries.tsx'

vi.mock('./leaflet-map.tsx', () => ({ RouteMap: () => null }))
vi.mock('./route-plan.ts', async (orig) => ({ ...(await orig<typeof import('./route-plan.ts')>()), usePlannedRoute: () => null }))

const toasts: [string, string | undefined][] = []
let offToast: () => void
const reload = vi.fn(async () => {})
beforeEach(() => {
  toasts.length = 0; reload.mockClear()
  offToast = registerToast((m, o) => { toasts.push([m, o?.kind]); return 1 })
  mzApp.current = { live: true, reload, user: { type: 'owner' } } as never
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); offToast(); mzApp.current = null })

const arben = { id: 'm1', userId: 'u1', name: 'Arben Gashi', role: 'driver', email: 'arben@x.test', zones: ['Prishtinë'] }
const besnik = { id: 'm2', userId: 'u2', name: 'Besnik Hoxha', role: 'driver', email: 'besnik@x.test', zones: [] }
const shops = [{ id: 'b1', name: 'Market Liria', city: 'Prishtinë' }, { id: 'b2', name: 'Market Ylli', city: 'Prizren' }, { id: 'b3', name: 'Kafe Sheshi', city: 'prishtine' }]
const order = (o: Record<string, unknown>) => ({
  id: 'ORD-1', apiId: 'o1', clientId: 'b1', client: { id: 'b1', name: 'Market Liria', city: 'Prishtinë', color: '#345' },
  total: 20, items: 2, placed: '09:00', priority: 'Normal', driver: null, lines: [], stage: 'delivery', ...o,
})

describe('Team: delivery zones', () => {
  test('a driver card shows its zones; the dialog offers each shop city once and saves the choice', async () => {
    const update = vi.spyOn(api, 'updateMember').mockResolvedValue({} as never)
    render(<EmployeesScreen employees={[arben, besnik]} setEmployees={() => {}} businesses={shops} />)
    expect(screen.getByText('Prishtinë')).toBeTruthy()
    expect(screen.getByText('No zone: gets orders when no zone driver is free')).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[1])                  // Besnik
    const dialog = within(screen.getByRole('group', { name: 'Delivery zones' }))
    expect(dialog.getAllByRole('button').map((b) => b.textContent)).toEqual(['Prishtinë', 'Prizren'])
    fireEvent.click(dialog.getByRole('button', { name: 'Prizren' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save zones' }))
    await waitFor(() => expect(update).toHaveBeenCalledWith('m2', { zones: ['Prizren'] }))
    expect(reload).toHaveBeenCalled()
    expect(toasts).toContainEqual(['Zones saved for Besnik Hoxha', 'ok'])
  })

  test('inviting a driver: tick shop cities or type another one; they go with the invite', async () => {
    const invite = vi.spyOn(api, 'inviteEmployee').mockResolvedValue({ member: {}, invited: false, emailed: false, tempPassword: null } as never)
    render(<EmployeesScreen employees={[arben]} setEmployees={() => {}} businesses={shops} />)
    fireEvent.click(screen.getAllByRole('button', { name: /Invite employee/ })[0])
    fireEvent.change(screen.getByPlaceholderText('e.g. Arben Gashi'), { target: { value: 'Drin Krasniqi' } })
    fireEvent.change(screen.getByPlaceholderText('arben@yourcompany.com'), { target: { value: 'drin@x.test' } })
    expect(screen.queryByLabelText('Add a city')).toBeNull()                                // not for other roles
    fireEvent.click([...document.querySelectorAll('.role-tile')].find((b) => b.textContent?.endsWith('Driver'))!)
    fireEvent.click(within(screen.getByRole('group', { name: 'Delivery zones' })).getByRole('button', { name: 'Prizren' }))
    fireEvent.change(screen.getByLabelText('Add a city'), { target: { value: '  Ferizaj ' } })
    fireEvent.keyDown(screen.getByLabelText('Add a city'), { key: 'Enter' })
    fireEvent.click(screen.getByRole('button', { name: /Send invite/ }))
    await waitFor(() => expect(invite).toHaveBeenCalledWith(expect.objectContaining({ name: 'Drin Krasniqi', role: 'driver', zones: ['Prizren', 'Ferizaj'] })))
  })

  test('the edit dialog takes a typed city too', async () => {
    const update = vi.spyOn(api, 'updateMember').mockResolvedValue({} as never)
    render(<EmployeesScreen employees={[arben]} setEmployees={() => {}} businesses={shops} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.change(screen.getByLabelText('Add a city'), { target: { value: 'Gjilan' } })
    fireEvent.click(screen.getByRole('button', { name: /^Add$/ }))
    fireEvent.click(screen.getByRole('button', { name: 'Save zones' }))
    await waitFor(() => expect(update).toHaveBeenCalledWith('m1', { zones: ['Prishtinë', 'Gjilan'] }))
  })

  test('a refusal says only the owner sets zones', async () => {
    const { ApiError } = await import('../../api.ts')
    vi.spyOn(api, 'updateMember').mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'only the owner sets delivery zones'))
    render(<EmployeesScreen employees={[arben]} setEmployees={() => {}} businesses={shops} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save zones' }))
    await waitFor(() => expect(toasts).toContainEqual(['Only the owner sets delivery zones', 'danger']))
  })
})

describe('Team: the plan is full', () => {
  test('an invite refused by the plan says how many staff it allows', async () => {
    const { ApiError } = await import('../../api.ts')
    vi.spyOn(api, 'inviteEmployee').mockRejectedValue(new ApiError(409, 'STAFF_LIMIT', 'your plan allows 10 staff logins', { limit: 10, staff: 10 }))
    render(<EmployeesScreen employees={[arben]} setEmployees={() => {}} businesses={shops} />)
    fireEvent.click(screen.getByRole('button', { name: /Invite employee/ }))
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Drita Krasniqi' } })
    fireEvent.change(screen.getByLabelText('Work email'), { target: { value: 'drita@x.test' } })
    fireEvent.click(screen.getByRole('button', { name: /Send invite/ }))
    await waitFor(() => expect(toasts).toContainEqual(['Your plan allows 10 staff logins. Remove someone first, or ask Magazin for a bigger plan.', 'danger']))
    expect(reload).not.toHaveBeenCalled()
  })
})

describe('Dispatch', () => {
  test("Auto-assign gives a zone's order to its driver, even when that driver is busier", async () => {
    const assign = vi.spyOn(api, 'assignDriver').mockResolvedValue({} as never)
    const orders = [
      order({ id: 'ORD-9', apiId: 'o9', driver: 'Arben Gashi' }),                         // Arben already has one
      order({ id: 'ORD-1', apiId: 'o1' }),                                               // Prishtinë: Arben's zone
      order({ id: 'ORD-2', apiId: 'o2', client: { id: 'b2', name: 'Market Ylli', city: 'Prizren' } }),
    ]
    render(<DeliveriesScreen orders={orders} setOrders={() => {}} employees={[arben, besnik]} businesses={shops} />)
    fireEvent.click(screen.getByRole('button', { name: /Auto-assign routes/ }))
    await waitFor(() => expect(assign).toHaveBeenCalledTimes(2))
    expect(assign).toHaveBeenCalledWith('o1', 'u1')
    expect(assign).toHaveBeenCalledWith('o2', 'u2')                                      // nobody's zone: the less busy
  })

  test('the Owner moves a delivery to another driver from the route card', async () => {
    const assign = vi.spyOn(api, 'assignDriver').mockResolvedValue({} as never)
    render(<DeliveriesScreen orders={[order({ driver: 'Arben Gashi' })]} setOrders={() => {}} employees={[arben, besnik]} businesses={shops} />)
    const pick = screen.getByRole('combobox', { name: 'Driver for ORD-1' }) as HTMLSelectElement
    expect(pick.selectedOptions[0].textContent).toBe('Arben Gashi')
    fireEvent.change(pick, { target: { value: besnik.id } })   // drivers are picked by login, not by name
    await waitFor(() => expect(assign).toHaveBeenCalledWith('o1', 'u2'))
    expect(toasts).toContainEqual(['ORD-1 moved to Besnik Hoxha', 'ok'])
  })
})

describe('Team: refusals, and the offline sample', () => {
  test('an invite or a removal the server refuses is said in words', async () => {
    const { ApiError } = await import('../../api.ts')
    vi.spyOn(api, 'inviteEmployee').mockRejectedValue(new ApiError(409, 'EMAIL_IN_USE', 'That email already has a login'))
    vi.spyOn(api, 'removeMember').mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'You cannot remove the owner'))
    render(<EmployeesScreen employees={[arben]} setEmployees={() => {}} businesses={shops} />)
    fireEvent.click(screen.getByRole('button', { name: /Invite employee/ }))
    fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Drita Krasniqi' } })
    fireEvent.change(screen.getByLabelText('Work email'), { target: { value: 'arben@x.test' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send invite' }))
    await waitFor(() => expect(toasts).toContainEqual(['That email already has a login', 'danger']))
    fireEvent.click(screen.getByRole('button', { name: 'Remove Arben Gashi' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(toasts).toContainEqual(['You cannot remove the owner', 'danger']))
  })

  test('with the offline sample, removing someone and setting zones happen on the device', () => {
    mzApp.current = null
    const setEmployees = vi.fn()
    render(<EmployeesScreen employees={[arben, besnik]} setEmployees={setEmployees} businesses={shops} />)
    fireEvent.click(screen.getByRole('button', { name: 'Remove Besnik Hoxha' }))
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(setEmployees.mock.calls[0][0]([arben, besnik])).toEqual([arben])
    fireEvent.click(screen.getAllByRole('button', { name: 'Edit' })[0])
    fireEvent.click(within(screen.getByRole('group', { name: 'Delivery zones' })).getByRole('button', { name: 'Prizren' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save zones' }))
    expect(setEmployees.mock.calls[1][0]([arben, besnik])[0].zones).toEqual(['Prishtinë', 'Prizren'])
    expect(screen.queryByRole('button', { name: 'Save zones' })).toBeNull()
  })
})
