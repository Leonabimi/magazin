// @vitest-environment jsdom
// session.test.ts — can(): what the signed-in person may do, as screens check it;
// the data kept on the device for offline use, and what happens when it is full.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cacheGet, cachePut, can } from './session.ts'

afterEach(() => { vi.restoreAllMocks(); localStorage.clear() })

describe('can', () => {
  test('the owner may do everything; staff what GET /me granted them; nobody signed in, nothing', () => {
    expect(can({ type: 'owner' }, 'fin.credit')).toBe(true)
    expect(can({ type: 'staff', permissions: ['fin.view', 'fin.credit'] }, 'adm.users', 'fin.credit')).toBe(true)
    expect(can({ type: 'staff', permissions: ['fin.view'] }, 'adm.users', 'ord.approve')).toBe(false)
    expect(can({ type: 'staff' }, 'ord.view')).toBe(false)   // the offline demo knows no grants
    expect(can(null, 'ord.view')).toBe(false)
  })
})

describe('the offline copy', () => {
  const order = (n: number, stage: string) => ({ id: `ORD-${n}`, stage })
  test('orders: everything open, and only the 300 most recent closed ones', () => {
    const orders = [...Array.from({ length: 350 }, (_, i) => order(i, i % 2 ? 'delivered' : 'cancelled')), order(1000, 'pending'), order(1001, 'delivery')]
    cachePut('a@b.test', 'orders', orders)
    const kept = cacheGet<{ id: string; stage: string }[]>('a@b.test', 'orders')!
    expect(kept).toHaveLength(302)
    expect(kept.slice(-2).map((o) => o.id)).toEqual(['ORD-1000', 'ORD-1001'])
    expect(kept[0].id).toBe('ORD-50')                 // the oldest 50 closed are left out
    cachePut('a@b.test', 'orders', orders.slice(0, 10))
    expect(cacheGet<unknown[]>('a@b.test', 'orders')).toHaveLength(10)
  })
  test('storage full: the stale copy is dropped rather than shown later; nobody signed in, nothing kept', () => {
    cachePut('a@b.test', 'products', [{ sku: 'A' }])
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('full', 'QuotaExceededError') })
    cachePut('a@b.test', 'products', [{ sku: 'B' }])
    expect(cacheGet('a@b.test', 'products')).toBeNull()
    cachePut(undefined, 'products', [{ sku: 'C' }])
    expect(cacheGet(undefined, 'products')).toBeNull()
  })
})
