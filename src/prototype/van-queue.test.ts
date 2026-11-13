// @vitest-environment jsdom
// van-queue.test.ts — van sales on the phone: sent at once with signal, kept
// and sent later without; a sale the server refuses for good is kept with the
// reason (its cash must reach Finance); the van is cached per person. A sale
// the phone has no room to keep is refused, never reported as kept.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import api, { ApiError } from '../api.ts'
import { cacheVan, cachedVan, clearVanQueue, dismissUnsentSale, flushVanQueue, onVanChange, queueSale, queuedSales, sell, unsentSales } from './van-queue.ts'
import type { QueuedSale } from './van.ts'
import { mzApp, registerToast } from './runtime.ts'

const toasts: [string, string | undefined][] = []
let offToast: () => void
beforeEach(() => {
  localStorage.clear(); api.token = 'tok'; toasts.length = 0
  offToast = registerToast((m, o) => { toasts.push([m, o?.kind]); return 1 })
  mzApp.current = { live: true, reload: vi.fn(), user: { email: 'valon@d.test' } } as never
})
afterEach(() => { vi.restoreAllMocks(); clearVanQueue(); mzApp.current = null; offToast() })

const sale = (key: string, o: Partial<QueuedSale> = {}): QueuedSale => ({
  key, at: '2026-10-19T09:30:00.000Z', loadId: 'L1', businessId: 'shop1', shopName: 'Market Liria',
  lines: [{ productId: 'a', qty: 3 }], priced: [], total: 38.88, cash: 20, signedByName: 'Arta', ...o,
})
const order = { id: 'ORD-1', apiId: 'o1' }

describe('sell', () => {
  test('with signal: sent at once with its key and its moment', async () => {
    const send = vi.spyOn(api, 'sellFromVan').mockResolvedValue({ order, invoice: { invoice: { code: 'INV-1' } } } as never)
    const r = await sell(sale('k1'))
    expect(r).toMatchObject({ sent: true, order })
    expect(send).toHaveBeenCalledWith({ loadId: 'L1', businessId: 'shop1', lines: [{ productId: 'a', qty: 3 }], cash: 20, emptiesReturned: undefined, signedByName: 'Arta', notes: undefined, at: '2026-10-19T09:30:00.000Z' }, 'k1')
    expect(queuedSales()).toEqual([])
  })
  test('no signal, or the server down: kept on the phone', async () => {
    vi.spyOn(api, 'sellFromVan').mockRejectedValueOnce(new ApiError(0, 'NETWORK')).mockRejectedValueOnce(new ApiError(503))
    const heard = vi.fn(); const off = onVanChange(heard)
    expect(await sell(sale('k1'))).toMatchObject({ sent: false })
    expect(await sell(sale('k2'))).toMatchObject({ sent: false })
    expect(queuedSales().map((s) => [s.key, s.by])).toEqual([['k1', 'valon@d.test'], ['k2', 'valon@d.test']])
    expect(heard).toHaveBeenCalledTimes(2)
    off()
  })
  test('a real refusal is thrown, not queued', async () => {
    vi.spyOn(api, 'sellFromVan').mockRejectedValue(new ApiError(409, 'VAN_SHORTAGE'))
    await expect(sell(sale('k1'))).rejects.toMatchObject({ code: 'VAN_SHORTAGE' })
    expect(queuedSales()).toEqual([])
  })
  test('no signal and no room on the phone, even after dropping its copies of server data: refused as NOT_KEPT', async () => {
    vi.spyOn(api, 'sellFromVan').mockRejectedValue(new ApiError(0, 'NETWORK'))
    localStorage.setItem('mz_cache:valon@d.test:products', 'p'.repeat(500))
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('quota', 'QuotaExceededError') })
    await expect(sell(sale('k1'))).rejects.toMatchObject({ code: 'NOT_KEPT' })
    expect(queuedSales()).toEqual([])
    expect(localStorage.getItem('mz_cache:valon@d.test:products')).toBeNull()
  })
})

describe('flushVanQueue', () => {
  test('sends what waits, oldest first, and reloads', async () => {
    const send = vi.spyOn(api, 'sellFromVan').mockResolvedValue({ order, invoice: {} } as never)
    queueSale(sale('k1')); queueSale(sale('k2'))
    await flushVanQueue()
    expect(send.mock.calls.map((c) => c[1])).toEqual(['k1', 'k2'])
    expect(queuedSales()).toEqual([])
    expect(toasts).toEqual([['2 van sales sent: their invoices are issued', 'ok']])
    expect(mzApp.current!.reload).toHaveBeenCalled()
  })
  test('still no signal: everything stays for the next try', async () => {
    vi.spyOn(api, 'sellFromVan').mockRejectedValue(new ApiError(0, 'NETWORK'))
    queueSale(sale('k1')); queueSale(sale('k2'))
    await flushVanQueue()
    expect(queuedSales().map((s) => s.key)).toEqual(['k1', 'k2'])
  })
  test('refused for good: kept with the reason and the cash to hand over, until the driver marks it done', async () => {
    vi.spyOn(api, 'sellFromVan').mockRejectedValueOnce(new ApiError(422, 'VAN_CLOSED', 'this van was already counted at the warehouse')).mockResolvedValue({ order, invoice: {} } as never)
    queueSale(sale('k1')); queueSale(sale('k2'))
    await flushVanQueue()
    expect(queuedSales()).toEqual([])
    expect(unsentSales()).toEqual([expect.objectContaining({ key: 'k1', error: { status: 422, code: 'VAN_CLOSED', message: 'this van was already counted at the warehouse' } })])
    expect(toasts[0]).toEqual(["The sale to Market Liria couldn't be sent: The van was already counted at the warehouse. Hand the €20.00 you took to Finance.", 'danger'])
    dismissUnsentSale('k1')
    expect(unsentSales()).toEqual([])
  })
  test("another person's sale on this phone waits for them", async () => {
    const send = vi.spyOn(api, 'sellFromVan').mockResolvedValue({ order, invoice: {} } as never)
    queueSale({ ...sale('k1'), by: 'other@d.test' })
    await flushVanQueue()
    expect(send).not.toHaveBeenCalled()
    expect(queuedSales()).toHaveLength(1)
  })
})

test('the cached van is this person\'s only, and signing out (the cache prefix) forgets it', () => {
  cacheVan({ load: null, pricing: null })
  expect(cachedVan()).toMatchObject({ load: null, by: 'valon@d.test' })
  expect(Object.keys(localStorage).filter((k) => k.startsWith('mz_cache:'))).toEqual(['mz_cache:van'])
  mzApp.current = { live: true, reload: vi.fn(), user: { email: 'someone@d.test' } } as never
  expect(cachedVan()).toBeNull()
})
