// format.test.ts — how money, dates, names and searches look (English).
// The Albanian forms are in i18n.sq.test.ts.
import { describe, expect, test } from 'vitest'
import {
  dayLabel, daysBetween, delta, displayName, eur, eur0, fmtDate, fold, groupIban, hm, initials, int, km,
  localDay, matches, monthYear, pct1, productArt, sevTone, weekdayNames,
} from './format.ts'

describe('money and numbers', () => {
  test('euros with and without cents', () => {
    expect(eur(1234.5)).toBe('€1,234.50')
    expect(eur0(1234.5)).toBe('€1,235')
    expect(eur('abc')).toBe('€0.00')
    expect(int(1234.4)).toBe('1,234')
  })
  test('km and percentages keep one decimal', () => {
    expect(km(202.94)).toBe('202.9 km')
    expect(pct1(40.25)).toBe('40.3%')
  })
  test('delta says up, down or no change', () => {
    expect(delta(110, 100)).toEqual({ up: true, label: '▲ 10.0%' })
    expect(delta(90, 100)).toEqual({ up: false, label: '▼ 10.0%' })
    expect(delta(100, 100)).toEqual({ flat: true, label: 'no change' })
    expect(delta(5, 0)).toEqual({ flat: true, label: '—' })
  })
})

describe('dates', () => {
  test('fmtDate: "10 Sep 2026", optional year, unparseable passes through', () => {
    expect(fmtDate('2026-09-10')).toBe('10 Sep 2026')
    expect(fmtDate('2026-09-10', { year: false })).toBe('10 Sep')
    expect(fmtDate(null)).toBe('—')
    expect(fmtDate('soon')).toBe('soon')
  })
  test('hm is 24-hour', () => {
    expect(hm(new Date(2026, 9, 8, 14, 5))).toBe('14:05')
    expect(hm(null)).toBe('')
  })
  test('dayLabel: today, tomorrow, then weekday + date', () => {
    const now = new Date(2026, 9, 8, 9, 0) // Thu 8 Oct
    expect(dayLabel('2026-10-08', now)).toBe('Today')
    expect(dayLabel('2026-10-09', now)).toBe('Tomorrow')
    expect(dayLabel('2026-10-12', now)).toBe('Mon 12 Oct')
    expect(dayLabel(null, now)).toBe('—')
  })
  test('weekdayNames and monthYear', () => {
    expect(weekdayNames([1, 4, 7])).toBe('Mon, Thu, Sun')
    expect(monthYear(new Date(2026, 9, 1))).toBe('October 2026')
  })
  test('daysBetween counts whole days', () => {
    expect(daysBetween('2026-10-01', new Date(2026, 9, 8, 12))).toBe(7)
    expect(daysBetween('nope')).toBeNull()
  })
})

describe('names and search', () => {
  test('initials skip demo prefixes and punctuation', () => {
    expect(initials('[NW] Hotel Miramar')).toBe('HM')
    expect(initials('Ujë Rugove', 1)).toBe('U')
    expect(initials('')).toBe('?')
  })
  test('activity severities map to the tones the styles know', () => {
    expect(sevTone('warning')).toBe('warn')
    expect(sevTone('error')).toBe('danger')
    expect(sevTone('critical')).toBe('danger')
    expect(sevTone('ok')).toBe('ok')
    expect(sevTone(undefined)).toBe('info')
  })
  test('displayName drops the "[XX] " demo prefix only at the start', () => {
    expect(displayName('[NW] Brew & Co')).toBe('Brew & Co')
    expect(displayName('Bar [VIP]')).toBe('Bar [VIP]')
  })
  test('fold and matches ignore case and accents; each word may hit a different field', () => {
    expect(fold('Ujë Përshëndetje')).toBe('uje pershendetje')
    expect(matches('uje rugove', 'Ujë Rugove 0.5L', 'UJE-001')).toBe(true)
    expect(matches('peja prishtin', 'Birra Peja', 'Prishtinë')).toBe(true)
    expect(matches('fanta', 'Coca-Cola')).toBe(false)
    expect(matches('   ', 'anything')).toBe(true)
  })
  test('groupIban groups by four', () => {
    expect(groupIban('xk051212012345678906')).toBe('XK05 1212 0123 4567 8906')
    expect(groupIban(null)).toBe('')
  })
  test('productArt uses the picture when there is one', () => {
    expect(productArt({ image: 'a.png' }).backgroundImage).toBe('url(a.png)')
    expect(productArt(null).background).toMatch(/gradient/)
  })
})

describe('localDay', () => {
  test("the calendar day in the workspace's time zone, not UTC", () => {
    // 22:30 UTC is already the next day in Prishtinë (summer time, UTC+2).
    expect(localDay('2026-10-06T22:30:00Z', 'Europe/Belgrade')).toBe('2026-10-07')
    expect(localDay('2026-10-06T21:30:00Z', 'Europe/Belgrade')).toBe('2026-10-06')
    expect(localDay(new Date('2026-01-15T23:30:00Z'), 'Europe/Belgrade')).toBe('2026-01-16')   // winter, UTC+1
  })
  test("the device's day without a zone or with an unknown one; nothing for nothing", () => {
    const d = new Date(2026, 9, 12, 8, 0)
    expect(localDay(d)).toBe('2026-10-12')
    expect(localDay(d, 'Nowhere/Atlantis')).toBe('2026-10-12')
    expect([localDay(null), localDay('not a date')]).toEqual(['', ''])
  })
})
