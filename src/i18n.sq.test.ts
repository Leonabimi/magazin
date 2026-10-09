// @vitest-environment jsdom
// i18n.sq.test.ts — the app in Albanian: translations, counts, the activity
// feed, and Kosovo-style money and dates. The language is fixed when the
// modules load, so it is chosen before importing them.
import { beforeAll, describe, expect, test } from 'vitest'

let i18n: typeof import('./i18n.ts')
let format: typeof import('./prototype/format.ts')
beforeAll(async () => {
  localStorage.setItem('mz_lang', 'sq')
  i18n = await import('./i18n.ts')
  format = await import('./prototype/format.ts')
})

describe('Albanian', () => {
  test('the language came from the saved choice', () => {
    expect(i18n.lang).toBe('sq')
    expect(document.documentElement.lang).toBe('sq')
  })
  test('t translates by the English text, fills placeholders, keeps English when missing', () => {
    expect(i18n.t('New order')).toBe('Porosi e re')
    expect(i18n.t('Order {code} updated', { code: 'ORD-1' })).toBe('Porosia ORD-1 u përditësua')
    expect(i18n.t('Some brand-new text')).toBe('Some brand-new text')
  })
  test('tn picks singular or plural, then translates', () => {
    expect(i18n.tn(1, '1 line', '{n} lines')).not.toBe(i18n.tn(3, '1 line', '{n} lines'))
    expect(i18n.tn(3, '1 line', '{n} lines')).toContain('3')
  })
  test('tMsg translates activity entries the server stores in English', () => {
    const en = 'Order ORD-30157 placed by Market Liria — €246.90'
    expect(i18n.tMsg(en)).not.toBe(en)
    expect(i18n.tMsg(en)).toContain('ORD-30157')
  })
  test('money: 1.234,50 € — not every web view ships Albanian locale data', () => {
    expect(format.eur(1234.5)).toBe('1.234,50 €')
    expect(format.eur0(-1234.5)).toBe('−1.234 €')
    expect(format.km(12.34)).toBe('12,3 km')
  })
  test('dates and delivery days', () => {
    expect(format.fmtDate('2026-10-06')).toBe('6 tet 2026')
    const now = new Date(2026, 9, 8)
    expect(format.dayLabel('2026-10-09', now)).toBe('Nesër')
    expect(format.dayLabel('2026-10-12', now)).toBe('hën 12 tet')
    expect(format.weekdayNames([1, 4])).toBe('Hën, Enj')
    expect(format.delta(100, 100).label).toBe('pa ndryshim')
  })
})
