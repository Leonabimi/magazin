// insights.test.ts — spotting shops that stopped ordering.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { atRiskShops } from './insights.ts'

const NOW = Date.parse('2026-10-08T12:00:00Z')
const daysAgo = (n: number) => new Date(NOW - n * 86_400_000).toISOString()
const shop = (clientId: string, ago: number[], total = 100, stage = 'delivered') => ago.map((a) => ({ clientId, placedAt: daysAgo(a), total, stage }))

test('a weekly shop silent for 15 days is flagged; one silent for 5 is not', () => {
  const r = atRiskShops([...shop('weekly-gone', [15, 22, 29, 36]), ...shop('weekly-ok', [5, 12, 19, 26])], NOW)
  assert.deepEqual(r.map((x) => x.clientId), ['weekly-gone'])
  assert.equal(r[0].everyDays, 7)
  assert.equal(r[0].silentDays, 15)
  assert.equal(r[0].missed, 100) // ~2 orders' worth of silence, minus the one that is merely due
})

test('one odd gap does not change the rhythm', () => {
  const r = atRiskShops(shop('steady', [3, 6, 9, 12, 40]), NOW)
  assert.equal(r.length, 0)
})

test('fewer than three orders is no rhythm yet; cancelled orders do not count', () => {
  assert.equal(atRiskShops(shop('new', [30, 60]), NOW).length, 0)
  assert.equal(atRiskShops([...shop('c', [30, 37]), ...shop('c', [1], 100, 'cancelled')], NOW).length, 0)
})

test('the biggest missed value comes first', () => {
  const r = atRiskShops([...shop('small', [20, 27, 34], 50), ...shop('big', [20, 27, 34], 900)], NOW)
  assert.deepEqual(r.map((x) => x.clientId), ['big', 'small'])
})
