// features.test.ts — the switched parts of the app follow the server's /health:
// off until it says on (and when it can't be asked), and back off when it does.
import { afterEach, expect, test, vi } from 'vitest'
import api from '../api.ts'
import { features, loadFeatures, resetFeatures } from './features.ts'

afterEach(() => { vi.restoreAllMocks(); resetFeatures() })

test('off until the server says on, and back off when it stops', async () => {
  expect(features()).toEqual({ vanSales: false })
  const health = vi.spyOn(api, 'get').mockResolvedValue({ ok: true, features: { vanSales: true } })
  expect(await loadFeatures()).toEqual({ vanSales: true })
  expect(health).toHaveBeenCalledWith('/health')
  health.mockResolvedValue({ ok: true, features: { vanSales: false } })
  expect(await loadFeatures()).toEqual({ vanSales: false })
})

test('an older server without the switches: off', async () => {
  vi.spyOn(api, 'get').mockResolvedValue({ ok: true, signup: false })
  expect(await loadFeatures()).toEqual({ vanSales: false })
})

test('no answer: what it had stays', async () => {
  vi.spyOn(api, 'get').mockResolvedValueOnce({ features: { vanSales: true } }).mockRejectedValueOnce(new Error('offline'))
  await loadFeatures()
  await expect(loadFeatures()).rejects.toThrow('offline')
  expect(features()).toEqual({ vanSales: true })
})
