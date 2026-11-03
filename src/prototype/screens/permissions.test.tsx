// @vitest-environment jsdom
// permissions.test.tsx — Roles & permissions: the roles with their people, a role
// opened by click or from the keyboard, and the policy exported as JSON.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import api from '../../api.ts'
import { mzApp, registerToast } from '../runtime.ts'
import { PermissionsScreen } from './permissions.tsx'

afterEach(() => { cleanup(); vi.restoreAllMocks(); mzApp.current = null })

const permissions = [
  { id: 'ord.view', name: 'View orders', group: 'Orders' },
  { id: 'ord.approve', name: 'Approve & cancel orders', group: 'Orders' },
  { id: 'fin.view', name: 'View invoices', group: 'Finance' },
]
const roles = [
  { key: 'manager', name: 'General Manager', permissions: ['ord.view', 'ord.approve'] },
  { key: 'finance', name: 'Finance', permissions: ['ord.view', 'fin.view'] },
  { key: 'driver', name: 'Driver', permissions: ['ord.view'] },
]
function live() {
  mzApp.current = { live: true, reload: async () => {}, user: null }
  vi.spyOn(api, 'roles').mockResolvedValue(roles)
  vi.spyOn(api, 'get').mockResolvedValue({ roles, permissions })
  vi.spyOn(api, 'team').mockResolvedValue([{ id: 'm1', name: 'Arta Krasniqi', email: 'arta@d.test', role_key: 'manager', status: 'active' }, { id: 'm2', name: 'Blerta Gashi', email: 'blerta@d.test', role_key: 'finance', status: 'active' }])
  vi.spyOn(api, 'businesses').mockResolvedValue([])
}
const heading = () => document.querySelector('h2')!.textContent

describe('Roles & permissions', () => {
  test('a role opens by click or from the keyboard, with how many of the permissions it has', async () => {
    live()
    render(<PermissionsScreen />)
    expect((await screen.findAllByText('Approve & cancel orders')).length).toBeGreaterThan(0)
    expect(heading()).toBe('General Manager')
    const items = () => [...document.querySelectorAll<HTMLElement>('.role-item')]
    expect(items().map((i) => i.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false'])
    expect(items()[1].textContent).toContain('2/3')
    fireEvent.click(items()[1])
    expect(heading()).toBe('Finance')
    items()[2].focus()
    fireEvent.keyDown(items()[2], { key: 'Enter' })
    expect(heading()).toBe('Driver')
    fireEvent.keyDown(items()[0], { key: ' ' })
    expect(heading()).toBe('General Manager')
    fireEvent.keyDown(items()[1], { key: 'a' })
    expect(heading()).toBe('General Manager')
  })

  test('Export policy downloads every role and permission as JSON', async () => {
    live()
    const said: string[] = []
    registerToast((m: string) => { said.push(m) })
    let blob: Blob | null = null
    const created = vi.fn((b: Blob) => { blob = b; return 'blob:policy' })
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
    render(<PermissionsScreen />)
    fireEvent.click(await screen.findByRole('button', { name: 'Export policy' }))
    expect(click).toHaveBeenCalled()
    const json = JSON.parse(await blob!.text())
    expect(json.permissions).toEqual(permissions)
    expect(json.roles.finance).toEqual({ name: 'Finance', permissions: ['ord.view', 'fin.view'] })
    expect(said).toEqual(['Policy exported as JSON'])
  })

  test('without the server it says roles need it; a failure to load is shown', async () => {
    render(<PermissionsScreen />)
    expect(screen.getByText('Roles need the live backend')).toBeTruthy()
    cleanup()
    mzApp.current = { live: true, reload: async () => {}, user: null }
    vi.spyOn(api, 'roles').mockRejectedValue(new Error('Network down'))
    vi.spyOn(api, 'get').mockResolvedValue({ permissions })
    vi.spyOn(api, 'team').mockResolvedValue([])
    vi.spyOn(api, 'businesses').mockResolvedValue([])
    render(<PermissionsScreen />)
    expect(await screen.findByText("Couldn't load roles")).toBeTruthy()
  })
})
