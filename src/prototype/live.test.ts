// @vitest-environment jsdom
// live.test.ts — which open orders wait on this person, by role (drives the
// toast, the app-icon badge and the "new order" notification), and how what is
// new is announced: a toast, and a system notification when the app is behind.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { announce, needsMe } from './live.ts'
import { registerToast } from './runtime.ts'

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

describe('announce', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); delete window.magazinDesktop; delete (document as { hidden?: boolean }).hidden })
  const said: string[] = []
  registerToast((m: string) => { said.push(m) })
  const manager = { live: true, type: 'employee', emp: { role: 'manager' } }
  const before = [{ id: 'ORD-1', stage: 'pending' }]
  const after = [...before, { id: 'ORD-2', stage: 'pending', client: { name: 'Kafe Liria' } }, { id: 'ORD-3', stage: 'pending' }]

  test('only what is new for this person; a shop hears its order is on the way', () => {
    said.length = 0
    announce(manager, before, before)
    announce(manager, before, after)
    announce({ live: true, type: 'client' }, [], [{ id: 'ORD-7', stage: 'delivery' }])
    announce({ live: true, type: 'client' }, [], [{ id: 'ORD-7', stage: 'delivery' }, { id: 'ORD-8', stage: 'delivery' }])
    announce({ live: true, type: 'employee', emp: { role: 'warehouse' } }, [], [{ id: 'ORD-9', stage: 'picking' }])
    expect(said).toEqual(['2 new orders to approve', 'Order ORD-7 is on its way', '2 orders are on their way', 'Order ready to pick'])
  })

  test('with the app behind other windows, a system notification too; a click brings the app forward', () => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    const made: { title: string; opts: { body: string; tag: string }; onclick?: () => void; close: () => void }[] = []
    class FakeNotification {
      static permission = 'granted'
      onclick?: () => void
      close = vi.fn()
      constructor(public title: string, public opts: { body: string; tag: string }) { made.push(this) }
    }
    vi.stubGlobal('Notification', FakeNotification)
    const focus = vi.fn()
    window.magazinDesktop = { platform: 'win32', version: async () => '1.0.0', focus }
    announce(manager, before, after)
    expect(made).toHaveLength(1)
    expect(made[0]).toMatchObject({ title: '2 new orders to approve', opts: { body: 'ORD-2 · Kafe Liria\nORD-3', tag: 'magazin-work' } })
    made[0].onclick!()
    expect(focus).toHaveBeenCalled()
    expect(made[0].close).toHaveBeenCalled()
    // Not allowed: the toast only. A platform that refuses outright doesn't break anything.
    FakeNotification.permission = 'denied'
    announce(manager, before, after)
    expect(made).toHaveLength(1)
    vi.stubGlobal('Notification', Object.assign(function () { throw new TypeError('use a service worker') }, { permission: 'granted' }))
    expect(() => announce(manager, before, after)).not.toThrow()
  })

  test('with the app in front, no system notification', () => {
    const ctor = vi.fn()
    vi.stubGlobal('Notification', Object.assign(ctor, { permission: 'granted' }))
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    announce(manager, before, after)
    expect(ctor).not.toHaveBeenCalled()
  })
})
