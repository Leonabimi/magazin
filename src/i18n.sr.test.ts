// @vitest-environment jsdom
// i18n.sr.test.ts — the app in Serbian (Latin): translations, the activity
// feed, and Kosovo-style money and dates. The language is fixed when the
// modules load, so it is chosen before importing them.
import { beforeAll, describe, expect, test } from 'vitest'

let i18n: typeof import('./i18n.ts')
let format: typeof import('./prototype/format.ts')
beforeAll(async () => {
  localStorage.setItem('mz_lang', 'sr')
  i18n = await import('./i18n.ts')
  format = await import('./prototype/format.ts')
})

describe('Serbian', () => {
  test('the language came from the saved choice; the page says Latin script', () => {
    expect(i18n.lang).toBe('sr')
    expect(i18n.decimalComma).toBe(true)
    expect(document.documentElement.lang).toBe('sr-Latn')
    expect(i18n.LANGS.map(l => l.label)).toContain('Srpski')
  })
  test('t translates by the English text, fills placeholders, keeps English when missing', () => {
    expect(i18n.t('Sign in')).toBe('Prijavi se')
    expect(i18n.t('Order {code} updated', { code: 'ORD-1' })).toBe('Porudžbina ORD-1 ažurirana')
    expect(i18n.t('Some brand-new text')).toBe('Some brand-new text')
    expect(i18n.tn(3, '1 line', '{n} lines')).toBe('3 stavki')
  })
  test('tMsg translates activity entries the server stores in English', () => {
    expect(i18n.tMsg('Order ORD-30157 placed by Market Liria — €246.90')).toBe('Porudžbinu ORD-30157 poslao/la je Market Liria — €246.90')
    expect(i18n.tMsg('Catalog import: 1 new product, 4 updated')).toBe('Uvoz kataloga: 1 novih proizvoda, 4 ažurirano')
  })
  test('money: 1.234,50 €', () => {
    expect(format.eur(1234.5)).toBe('1.234,50 €')
    expect(format.km(12.34)).toBe('12,3 km')
  })
  test('dates and delivery days', () => {
    expect(format.fmtDate('2026-10-06')).toBe('6 okt 2026')
    const now = new Date(2026, 9, 8)
    expect(format.dayLabel('2026-10-09', now)).toBe('Sutra')
    expect(format.dayLabel('2026-10-12', now)).toBe('pon 12 okt')
    expect(format.weekdayNames([1, 4])).toBe('pon, čet') // Serbian writes weekdays in lower case
    expect(format.delta(100, 100).label).toBe('bez promene')
  })
})
