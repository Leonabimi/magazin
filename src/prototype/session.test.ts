// @vitest-environment jsdom
// session.test.ts — can(): what the signed-in person may do, as screens check it.
import { describe, expect, test } from 'vitest'
import { can, seesFinance } from './session.ts'

describe('can', () => {
  test('the owner may do everything; staff what GET /me granted them; nobody signed in, nothing', () => {
    expect(can({ type: 'owner' }, 'fin.credit')).toBe(true)
    expect(can({ type: 'staff', permissions: ['fin.view', 'fin.credit'] }, 'adm.users', 'fin.credit')).toBe(true)
    expect(can({ type: 'staff', permissions: ['fin.view'] }, 'adm.users', 'ord.approve')).toBe(false)
    expect(can({ type: 'staff' }, 'ord.view')).toBe(false)   // the offline demo knows no grants
    expect(can(null, 'ord.view')).toBe(false)
  })
})

describe('seesFinance', () => {
  test('fin.view decides in a live session: owner, General Manager and Finance yes; warehouse and drivers no', () => {
    expect(seesFinance({ live: true, type: 'owner' })).toBe(true)
    expect(seesFinance({ live: true, type: 'staff', permissions: ['ord.view', 'fin.view', 'adm.users'] })).toBe(true)
    expect(seesFinance({ live: true, type: 'staff', permissions: ['inv.view', 'inv.edit', 'inv.receive', 'ord.view', 'log.view'] })).toBe(false)
    expect(seesFinance({ live: true, type: 'staff', permissions: ['ord.view', 'log.view', 'log.assign'] })).toBe(false)
    expect(seesFinance({ live: true, type: 'staff' })).toBe(false)
  })
  test('the offline demo is one sample dataset: it shows everything', () => {
    expect(seesFinance({ type: 'staff', emp: { role: 'warehouse' } })).toBe(true)
    expect(seesFinance(null)).toBe(true)
  })
})
