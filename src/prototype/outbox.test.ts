// @vitest-environment jsdom
// outbox.test.ts — deliveries a driver confirms without signal wait on the
// phone and sync later with their real time.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import api, { ApiError } from '../api.ts'
import { clearOutbox, flushOutbox, onOutboxChange, queueDelivery, queued, withOutbox } from './outbox.ts'
import { mzApp } from './runtime.ts'

beforeEach(() => { localStorage.clear(); api.token = 'tok' })
afterEach(() => { vi.restoreAllMocks(); clearOutbox(); mzApp.current = null })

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
  test('already delivered (an earlier sync got through) counts as done', async () => {
    vi.spyOn(api, 'post').mockRejectedValue(new ApiError(422, 'WRONG_STAGE'))
    queueDelivery(d('o1'))
    await flushOutbox()
    expect(queued()).toEqual([])
  })
  test('signed out: does nothing', async () => {
    api.token = null
    const post = vi.spyOn(api, 'post')
    queueDelivery(d('o1'))
    await flushOutbox()
    expect(post).not.toHaveBeenCalled()
  })
})
