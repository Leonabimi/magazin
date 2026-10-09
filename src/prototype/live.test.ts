// live.test.ts — which open orders wait on this person, by role (drives the
// toast, the app-icon badge and the "new order" notification).
import { describe, expect, test } from 'vitest'
import { needsMe } from './live.ts'

const orders = [
  { id: 'P', stage: 'pending' }, { id: 'A', stage: 'approved' }, { id: 'K', stage: 'picking' },
  { id: 'D1', stage: 'delivery', driver: 'Valon Berisha' }, { id: 'D2', stage: 'delivery', driver: 'Fatos Morina' }, { id: 'D3', stage: 'delivery', driver: null },
  { id: 'X', stage: 'delivered' },
]
const ids = (user: Record<string, unknown> | null) => needsMe(user, orders).map((o) => o.id)

describe('needsMe', () => {
  test('owner and manager approve, finance invoices, warehouse picks', () => {
    expect(ids({ live: true, type: 'owner' })).toEqual(['P'])
    expect(ids({ live: true, type: 'employee', emp: { role: 'manager' } })).toEqual(['P'])
    expect(ids({ live: true, type: 'employee', emp: { role: 'finance' } })).toEqual(['A'])
    expect(ids({ live: true, type: 'employee', emp: { role: 'warehouse' } })).toEqual(['K'])
  })
  test('a driver: own stops plus unassigned ones, not a colleague’s', () => {
    expect(ids({ live: true, type: 'employee', emp: { role: 'driver', name: 'Valon Berisha' } })).toEqual(['D1', 'D3'])
  })
  test('a shop sees what is on the way; the offline demo and unknown roles see nothing', () => {
    expect(ids({ live: true, type: 'client' })).toEqual(['D1', 'D2', 'D3'])
    expect(ids({ live: false, type: 'owner' })).toEqual([])
    expect(ids(null)).toEqual([])
    expect(ids({ live: true, type: 'employee', emp: { role: 'intern' } })).toEqual([])
  })
})
