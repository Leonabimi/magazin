// format.days.test.ts — calendar days on the device's clock: "today" for deals and deliveries,
// and the last 30 days of the dashboard chart on the nights the clocks change (Kosovo, Europe/Belgrade).
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest'
import { dayStart, fmtDate, lastDays, localDay } from './format.ts'

beforeAll(() => {
  process.env.TZ = 'Europe/Belgrade'
  // 25 Oct 2026 is 25 hours long: CEST (+2) at midnight, CET (+1) by the end.
  expect(new Date(2026, 9, 25, 0).getTimezoneOffset()).toBe(-120)
  expect(new Date(2026, 9, 26, 0).getTimezoneOffset()).toBe(-60)
})
afterEach(() => vi.useRealTimers())

/** Pin "now" without freezing timers. */
const at = (iso: string) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(iso)) }
const labels = (days: { start: Date }[]) => days.map(d => fmtDate(d.start, { year: false }))

describe('localDay', () => {
  test("is the day on the device's clock, not the UTC day", () => {
    at('2026-10-11T22:30:00Z')                       // 00:30 on 12 Oct in Kosovo
    expect(localDay()).toBe('2026-10-12')
    expect(new Date().toISOString().slice(0, 10)).toBe('2026-10-11')   // what the catalog used to compare with
  })
  test('pads month and day, and takes any date', () => {
    expect(localDay(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
    expect(localDay(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31')
  })
})

describe('dayStart', () => {
  test('midnight of the day, and of the days before and after it', () => {
    const now = new Date('2026-10-25T22:30:00Z')     // 23:30 on 25 Oct
    expect(dayStart(now).toISOString()).toBe('2026-10-24T22:00:00.000Z')          // 25 Oct 00:00 CEST
    expect(dayStart(now, 1).toISOString()).toBe('2026-10-25T23:00:00.000Z')       // 26 Oct 00:00 CET: 25 hours later
    expect(dayStart(now, -1).toISOString()).toBe('2026-10-23T22:00:00.000Z')
  })
  test('counts calendar days across the spring change, a 23-hour day', () => {
    const now = new Date('2026-03-30T10:00:00Z')
    expect(dayStart(now, -1).toISOString()).toBe('2026-03-28T23:00:00.000Z')      // 29 Mar 00:00 CET
    expect(dayStart(now).toISOString()).toBe('2026-03-29T22:00:00.000Z')          // 30 Mar 00:00 CEST: 23 hours later
  })
})

describe('lastDays: the dashboard chart', () => {
  test('30 days in a row, today last, each ending where the next begins', () => {
    at('2026-10-12T10:00:00Z')
    const days = lastDays(30)
    expect(days).toHaveLength(30)
    expect(labels(days)[0]).toBe('13 Sep')
    expect(labels(days)[29]).toBe('12 Oct')
    days.slice(1).forEach((d, i) => expect(d.start.getTime()).toBe(days[i].end))
  })

  // Counting back in 24-hour steps from 23:30 landed on the same date twice after the clocks went back, and
  // from 00:30 skipped a date after they went forward. Opening the dashboard at those hours showed it.
  test('around 25 Oct: after the clocks go back, no day twice and none missing', () => {
    for (const iso of ['2026-10-25T22:30:00Z', '2026-10-30T22:30:00Z']) {   // 23:30 on 25 Oct and on 30 Oct
      at(iso)
      const names = labels(lastDays(30))
      expect(new Set(names).size, iso).toBe(30)
      const first = new Date(); first.setHours(0, 0, 0, 0); first.setDate(first.getDate() - 29)
      expect(names[0], iso).toBe(fmtDate(first, { year: false }))
      expect(names[29], iso).toBe(fmtDate(new Date(), { year: false }))
    }
    at('2026-10-30T22:30:00Z')
    const names = labels(lastDays(30))
    expect(names[0]).toBe('1 Oct')
    expect(names).toContain('24 Oct'); expect(names).toContain('25 Oct'); expect(names).toContain('26 Oct')
  })

  test('25 Oct is one bucket of 25 hours: an order in its last hour counts on that day', () => {
    at('2026-10-30T22:30:00Z')
    const day = lastDays(30).find(d => fmtDate(d.start, { year: false }) === '25 Oct')!
    expect((day.end - day.start.getTime()) / 3600000).toBe(25)
    const lastHour = Date.parse('2026-10-25T22:30:00Z')   // 23:30 CET, 25 Oct
    expect(lastHour >= day.start.getTime() && lastHour < day.end).toBe(true)
  })

  test('around 29 Mar: after the clocks go forward, 29 Mar is not skipped and lasts 23 hours', () => {
    at('2026-03-29T22:30:00Z')                       // 00:30 on 30 Mar
    const days = lastDays(30)
    const names = labels(days)
    expect(new Set(names).size).toBe(30)
    expect(names[29]).toBe('30 Mar')
    expect(names).toContain('29 Mar')
    const day = days.find(d => fmtDate(d.start, { year: false }) === '29 Mar')!
    expect((day.end - day.start.getTime()) / 3600000).toBe(23)
  })
})
