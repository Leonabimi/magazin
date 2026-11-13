// @vitest-environment jsdom
// employees-states.test.tsx — Team in its other states: an invite with no email
// on the server (a temporary password, shown once, from the empty Team and from
// a full one); an invite whose email could not be sent; refusals with no reason;
// someone already gone when removed; a role the app doesn't know; and a driver's
// zones with none set, a city unticked, no shop cities (one typed in), or the
// Owner-only refusal.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'
import { mzApp, registerToast } from '../runtime.ts'
import { EmployeesScreen } from './employees.tsx'

const said: [string, string | undefined][] = []
let off = () => {}
beforeEach(() => {
  mzApp.current = { live: true, reload: vi.fn(async () => {}), user: { type: 'owner' } } as never
  off = registerToast((m, o) => { said.push([m, o?.kind]); return 1 })
  vi.spyOn(api, 'mailOn').mockResolvedValue(false)
})
afterEach(() => { cleanup(); vi.restoreAllMocks(); off(); said.length = 0; mzApp.current = null })
const noReason = () => Promise.reject(new Error(''))
const invite = (name: string, email: string) => {
  fireEvent.change(screen.getByLabelText('Full name'), { target: { value: name } })
  fireEvent.change(screen.getByLabelText('Work email'), { target: { value: email } })
  fireEvent.click(screen.getByRole('button', { name: 'Send invite' }))
}
const arta = { id: 'm1', name: 'Arta Krasniqi', email: 'arta@x.test', role: 'finance', joined: '2026-10-01', status: 'active' }

describe('inviting', () => {
  test('the first employee with no email on the server: a temporary password, shown once', async () => {
    vi.spyOn(api, 'inviteEmployee').mockResolvedValue({ tempPassword: 'Tmp-4821-xyz' } as never)
    render(<EmployeesScreen employees={[]} setEmployees={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Invite first employee' }))
    invite('Arben Gashi', 'arben@x.test')
    const modal = await screen.findByText('Tmp-4821-xyz')
    expect(said).toEqual([['Arben Gashi invited', 'ok']])
    expect(document.body.textContent).toContain('Arben Gashi · arben@x.test')
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    expect(modal.isConnected).toBe(false)
  })

  test('with a full team: the temporary password too; an invite email that could not be sent; a refusal with no reason', async () => {
    vi.spyOn(api, 'inviteEmployee')
      .mockResolvedValueOnce({ tempPassword: 'Tmp-0000-abc' } as never)
      .mockResolvedValueOnce({ invited: true, emailed: false } as never)
      .mockImplementationOnce(noReason)
    render(<EmployeesScreen employees={[arta]} setEmployees={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Invite employee' }))
    invite('Besnik Hoxha', 'besnik@x.test')
    expect(await screen.findByText('Tmp-0000-abc')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Done' }))
    fireEvent.click(screen.getByText('Invite another'))
    invite('Drita Berisha', 'drita@x.test')
    await waitFor(() => expect(said.at(-1)).toEqual(['The invite email could not be sent. Use “Send invite again” or “Reset password”.', 'warn']))
    expect(said.at(-2)).toEqual(['Drita Berisha invited', 'ok'])
    fireEvent.click(screen.getByRole('button', { name: 'Invite employee' }))
    invite('Ermal Rexha', 'ermal@x.test')
    await waitFor(() => expect(said.at(-1)).toEqual(['Invite failed', 'danger']))
  })
})

describe('the team list', () => {
  test('a role the app does not know shows as it is; a member with no name is "Member" when removed; a removal refused with no reason', async () => {
    vi.spyOn(api, 'removeMember').mockResolvedValueOnce({} as never).mockImplementationOnce(noReason)
    render(<EmployeesScreen employees={[{ ...arta, name: '', role: 'auditor' }]} setEmployees={() => {}} />)
    expect(document.querySelector('.emp-card .pill')!.textContent).toContain('auditor')
    const removeIt = () => {
      fireEvent.click(document.querySelector<HTMLElement>('.emp-card-hd .iconbtn')!)
      fireEvent.click(within(document.querySelector<HTMLElement>('.emp-confirm')!).getByRole('button', { name: 'Remove' }))
    }
    removeIt()
    await waitFor(() => expect(said).toEqual([['Member removed', 'warn']]))
    expect(api.removeMember).toHaveBeenCalledWith('m1')
    removeIt()
    await waitFor(() => expect(said.at(-1)).toEqual(['Remove failed', 'danger']))
  })
})

describe("a driver's zones", () => {
  const driver = { id: 'm2', name: 'Besnik Hoxha', email: 'besnik@x.test', role: 'driver', joined: '2026-10-01', status: 'active' }

  test('none set; shops without a city are left out; a city ticked and unticked; the Owner-only refusal; one with no reason', async () => {
    vi.spyOn(api, 'updateMember').mockRejectedValueOnce(new ApiError(403, 'FORBIDDEN', 'missing permission adm.users')).mockImplementationOnce(noReason)
    render(<EmployeesScreen employees={[driver]} setEmployees={() => {}} businesses={[{ id: 'b1', city: 'Pejë' }, { id: 'b2', city: '' }, { id: 'b3', city: null }, { id: 'b4', city: 'Prizren' }]} />)
    expect(screen.getByText('No zone: gets orders when no zone driver is free')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const pick = screen.getByRole('group', { name: 'Delivery zones' })
    expect(within(pick).getAllByRole('button').map((b) => b.textContent)).toEqual(['Pejë', 'Prizren'])
    const peje = within(pick).getByRole('button', { name: 'Pejë' })
    fireEvent.click(peje); expect(peje.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(peje); expect(peje.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(within(pick).getByRole('button', { name: 'Prizren' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save zones' }))
    await waitFor(() => expect(said).toEqual([['Only the owner sets delivery zones', 'danger']]))
    expect(api.updateMember).toHaveBeenCalledWith('m2', { zones: ['Prizren'] })
    fireEvent.click(screen.getByRole('button', { name: 'Save zones' }))
    await waitFor(() => expect(said.at(-1)).toEqual(['Could not save', 'danger']))
  })

  test('no shop has a city yet: nothing to tick, but a city can be typed in and saved', async () => {
    const save = vi.spyOn(api, 'updateMember').mockResolvedValue({} as never)
    render(<EmployeesScreen employees={[driver]} setEmployees={() => {}} />)
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    expect(screen.queryByRole('group', { name: 'Delivery zones' })).toBeNull()
    expect((screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement).disabled).toBe(true)   // nothing typed yet
    fireEvent.change(screen.getByLabelText('Add a city'), { target: { value: '  Ferizaj ' } })
    fireEvent.keyDown(screen.getByLabelText('Add a city'), { key: 'Enter' })
    expect(screen.getByRole('button', { name: 'Ferizaj' }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: 'Save zones' }))
    await waitFor(() => expect(save).toHaveBeenCalledWith('m2', { zones: ['Ferizaj'] }))
  })
})
