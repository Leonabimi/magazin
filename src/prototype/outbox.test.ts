// @vitest-environment jsdom
// outbox.test.ts — deliveries a driver confirms without signal wait on the
// phone and sync later with their real time; one the server refuses is kept,
// with the reason, until the driver has handed over what it held. A full phone
// makes room, and says so when it can't keep a delivery.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import api, { ApiError } from '../api.ts'
import { clearOutbox, dismissUnsent, flushOutbox, keepUnsent, onOutboxChange, queueDelivery, queued, unsent, whyUnsent, withOutbox } from './outbox.ts'
import { mzApp, registerToast } from './runtime.ts'

const toasts: [string, string | undefined][] = []
let offToast: () => void
beforeEach(() => { localStorage.clear(); api.token = 'tok'; toasts.length = 0; offToast = registerToast((m, o) => { toasts.push([m, o?.kind]); return 1 }) })
afterEach(() => { vi.restoreAllMocks(); clearOutbox(); mzApp.current = null; offToast() })

const d = (apiId: string) => ({ apiId, code: apiId.toUpperCase(), signedByName: 'Besnik', cash: 20, at: '2026-10-08T09:30:00.000Z' })

describe('queue', () => {
  test('one entry per order; listeners hear changes', () => {
    const heard = vi.fn()
    const off = onOutboxChange(heard)
    queueDelivery(d('o1'))
    queueDelivery({ ...d('o1'), notes: 'again' })
    queueDelivery(d('o2'))
    expect(queued().map((q) => [q.apiId, q.notes])).toEqual([['o1', 'again'], ['o2', undefined]])
    expect(heard).toHaveBeenCalledTimes(3)
    off()
  })
  test('queued orders show as delivered until the server confirms', () => {
    queueDelivery(d('o1'))
    const shown = withOutbox([{ apiId: 'o1', stage: 'delivery' }, { apiId: 'o2', stage: 'delivery' }, { apiId: 'o1x', stage: 'picking' }])
    expect(shown).toEqual([{ apiId: 'o1', stage: 'delivered', pendingSync: true }, { apiId: 'o2', stage: 'delivery' }, { apiId: 'o1x', stage: 'picking' }])
  })
})

describe('flushOutbox', () => {
  test('sends each delivery with its real time and cash, then empties the queue', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({})
    mzApp.current = { reload: vi.fn() } as never
    queueDelivery(d('o1'))
    await flushOutbox()
    expect(post).toHaveBeenCalledWith('/orders/o1/deliver', { signedByName: 'Besnik', notes: undefined, cashCollected: 20, deliveredAt: '2026-10-08T09:30:00.000Z' })
    expect(queued()).toEqual([])
    expect(mzApp.current!.reload).toHaveBeenCalled()
  })
  test('empty crates counted offline travel with the delivery', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({})
    mzApp.current = { reload: vi.fn() } as never
    queueDelivery({ ...d('o3'), empties: { crate: '3', keg: '0' } })
    await flushOutbox()
    expect(post.mock.calls[0][1]).toMatchObject({ emptiesReturned: { crate: 3 } })
  })
  test('goods returned offline travel with the delivery, by SKU', async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({})
    mzApp.current = { reload: vi.fn() } as never
    queueDelivery({ ...d('o4'), returns: { 'BIR-001': { qty: '2', reason: 'damaged' }, 'UJE-001': { qty: '', reason: 'refused' } } })
    await flushOutbox()
    expect(post.mock.calls[0][1]).toMatchObject({ returns: [{ sku: 'BIR-001', qty: 2, reason: 'damaged' }] })
  })
  test('still offline: keeps everything for later', async () => {
    vi.spyOn(api, 'post').mockRejectedValue(new ApiError(0, 'NETWORK'))
    queueDelivery(d('o1')); queueDelivery(d('o2'))
    await flushOutbox()
    expect(queued().map((q) => q.apiId)).toEqual(['o1', 'o2'])
  })
  test('server or gateway down, too many requests, or signed out: keeps everything for later', async () => {
    for (const ex of [new ApiError(502, 'HTTP_502'), new ApiError(500, 'INTERNAL'), new ApiError(503, 'HTTP_503'), new ApiError(429, 'TOO_MANY_ATTEMPTS'), new ApiError(401, 'UNAUTHORIZED'), new SyntaxError('Unexpected token')]) {
      vi.spyOn(api, 'post').mockRejectedValue(ex)
      queueDelivery(d('o1')); queueDelivery(d('o2'))
      await flushOutbox()
      expect(queued().map((q) => q.apiId), String(ex)).toEqual(['o1', 'o2'])
      vi.restoreAllMocks(); clearOutbox()
    }
  })
  test('a real refusal (the order is gone) leaves the queue but is kept, with the reason, never dropped', async () => {
    vi.spyOn(api, 'post').mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'order not found'))
    queueDelivery(d('o1'))
    await flushOutbox()
    expect(queued()).toEqual([])
    expect(unsent()).toEqual([expect.objectContaining({ apiId: 'o1', cash: 20, error: { status: 404, code: 'NOT_FOUND', message: 'order not found', stage: undefined } })])
    expect(toasts).toEqual([["O1 couldn't be synced: order not found The €20.00 you collected wasn't recorded: hand it to Finance.", 'danger']])
  })
  test("a delivery waits for the driver who recorded it, not whoever signs in next", async () => {
    const post = vi.spyOn(api, 'post').mockResolvedValue({})
    mzApp.current = { live: true, reload: vi.fn(), user: { email: 'valon@d.test' } } as never
    queueDelivery(d('o1'))
    expect(queued()[0].by).toBe('valon@d.test')
    mzApp.current = { live: true, reload: vi.fn(), user: { email: 'fatos@d.test' } } as never
    await flushOutbox()
    expect(post).not.toHaveBeenCalled()
    expect(queued().map((q) => q.apiId)).toEqual(['o1'])
    mzApp.current = { live: true, reload: vi.fn(), user: { email: 'valon@d.test' } } as never
    await flushOutbox()
    expect(post).toHaveBeenCalledOnce()
    expect(queued()).toEqual([])
  })
  test('delivered by someone else meanwhile: not "synced" — kept with its cash, and the driver is told to hand it over', async () => {
    vi.spyOn(api, 'post').mockRejectedValue(new ApiError(422, 'WRONG_STAGE', 'order is "delivered", expected "delivery"', { stage: 'delivered', expected: 'delivery' }))
    mzApp.current = { live: true, reload: vi.fn(), user: null } as never
    queueDelivery({ ...d('o1'), shop: 'Market Liria', returns: { 'BIR-001': { qty: 2, reason: 'damaged' } }, empties: { crate: 3 } })
    await flushOutbox()
    expect(queued()).toEqual([])
    const [u] = unsent()
    expect(u).toMatchObject({ apiId: 'o1', code: 'O1', shop: 'Market Liria', cash: 20, returns: { 'BIR-001': { qty: 2 } }, empties: { crate: 3 }, error: { code: 'WRONG_STAGE', stage: 'delivered' } })
    expect(toasts).toEqual([['O1 was already delivered by someone else. The €20.00 you collected wasn\'t recorded: hand it to Finance.', 'danger']])
    expect(toasts.some(([m]) => /synced/.test(m))).toBe(false)
    expect(mzApp.current!.reload).toHaveBeenCalled()
  })
  test('accepted by the server (its own earlier send got through): synced, nothing kept', async () => {
    vi.spyOn(api, 'post').mockResolvedValue({ order: { stage: 'delivered' } })
    queueDelivery(d('o1'))
    await flushOutbox()
    expect([queued(), unsent()]).toEqual([[], []])
    expect(toasts).toEqual([['1 offline delivery synced', 'ok']])
  })
  test('the reason names what happened to the order', () => {
    const why = (error: object) => whyUnsent({ code: 'ORD-1', error })
    expect(why({ code: 'WRONG_STAGE', stage: 'cancelled' })).toBe('ORD-1 was cancelled.')
    expect(why({ code: 'WRONG_STAGE', stage: 'delivered' })).toBe('ORD-1 was already delivered by someone else.')
    expect(why({ code: 'WRONG_STAGE' })).toBe('ORD-1 has already moved on.')
    expect(why({ code: 'BAD_REQUEST', message: 'more Birra returned than delivered' })).toBe("ORD-1 couldn't be synced: more Birra returned than delivered")
  })
  test('without cash the message is only the reason; Done takes it off the list; the same one twice is kept once', () => {
    const heard = vi.fn(); const off = onOutboxChange(heard)
    const one = { ...d('o2'), cash: 0 }
    keepUnsent(one, new ApiError(422, 'WRONG_STAGE', 'x', { stage: 'cancelled' }))
    keepUnsent(one, new ApiError(422, 'WRONG_STAGE', 'x', { stage: 'cancelled' }))
    keepUnsent({ ...d('o3') }, new ApiError(400, 'BAD_REQUEST', 'bad'))
    expect(unsent().map((u) => u.apiId)).toEqual(['o2', 'o3'])
    expect(toasts[0]).toEqual(['O2 was cancelled.', 'danger'])
    dismissUnsent(one)
    expect(unsent().map((u) => u.apiId)).toEqual(['o3'])
    expect(heard).toHaveBeenCalled()
    off()
  })
  test('signed out: does nothing', async () => {
    api.token = null
    const post = vi.spyOn(api, 'post')
    queueDelivery(d('o1'))
    await flushOutbox()
    expect(post).not.toHaveBeenCalled()
  })
})

/** Storage that holds only `room` characters (keys and values), like a full phone. */
function fullPhone(room: number) {
  const real = Storage.prototype.setItem
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
    let used = 0
    for (let i = 0; i < this.length; i++) { const k = this.key(i)!; if (k !== key) used += k.length + (this.getItem(k) || '').length }
    if (used + key.length + value.length > room) throw new DOMException('quota', 'QuotaExceededError')
    real.call(this, key, value)
  })
}

describe('a phone with full storage', () => {
  test('makes room by dropping its copies of server data, the orders last', () => {
    localStorage.setItem('mz_cache:valon@d.test:products', 'p'.repeat(3000))
    localStorage.setItem('mz_cache:valon@d.test:orders', 'o'.repeat(1000))
    fullPhone(2000)
    expect(queueDelivery(d('o1'))).toBe(true)
    expect(queued().map((q) => q.apiId)).toEqual(['o1'])
    expect(localStorage.getItem('mz_cache:valon@d.test:products')).toBeNull()
    expect(localStorage.getItem('mz_cache:valon@d.test:orders')).toHaveLength(1000)
  })
  test('still no room: says it was not saved', () => {
    fullPhone(40)
    expect(queueDelivery(d('o1'))).toBe(false)
    expect(queued()).toEqual([])
  })
  test('a refusal with no room left to list it stays queued, and the driver is told to write it down', async () => {
    queueDelivery(d('o1'))
    vi.spyOn(api, 'post').mockRejectedValue(new ApiError(422, 'WRONG_STAGE', 'x', { stage: 'delivered' }))
    fullPhone(0)
    await flushOutbox()
    expect(queued().map((q) => q.apiId)).toEqual(['o1'])
    expect(unsent()).toEqual([])
    expect(toasts).toEqual([["O1 was already delivered by someone else. The €20.00 you collected wasn't recorded: hand it to Finance. This phone's storage is full, so it isn't kept in the list: write it down.", 'danger']])
  })
})
