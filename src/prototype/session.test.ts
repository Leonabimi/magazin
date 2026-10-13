// @vitest-environment jsdom
// session.test.ts — can(): what the signed-in person may do, as screens check it.
import { describe, expect, test } from 'vitest'
import { can } from './session.ts'

describe('can', () => {
  test('the owner may do everything; staff what GET /me granted them; nobody signed in, nothing', () => {
    expect(can({ type: 'owner' }, 'fin.credit')).toBe(true)
    expect(can({ type: 'staff', permissions: ['fin.view', 'fin.credit'] }, 'adm.users', 'fin.credit')).toBe(true)
    expect(can({ type: 'staff', permissions: ['fin.view'] }, 'adm.users', 'ord.approve')).toBe(false)
    expect(can({ type: 'staff' }, 'ord.view')).toBe(false)   // the offline demo knows no grants
    expect(can(null, 'ord.view')).toBe(false)
  })
})
