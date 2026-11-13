// @vitest-environment jsdom
// i18n.sq.test.ts — the app in Albanian: translations, counts, the activity
// feed, Kosovo-style money and dates, and switching language. The language is fixed when the
// modules load, so it is chosen before importing them.
import { beforeAll, describe, expect, test, vi } from 'vitest'

let i18n: typeof import('./i18n.ts')
let format: typeof import('./prototype/format.ts')
beforeAll(async () => {
  localStorage.setItem('mz_lang', 'sq')
  i18n = await import('./i18n.ts')
  format = await import('./prototype/format.ts')
})

describe('switching language', () => {
  test('the same language does nothing; another is saved and the app reloads in it', () => {
    const reload = vi.fn()
    Object.defineProperty(window, 'location', { value: { ...window.location, reload }, configurable: true })
    i18n.setLang('sq')
    expect(reload).not.toHaveBeenCalled()
    i18n.setLang('en')
    expect(localStorage.getItem('mz_lang')).toBe('en')
    expect(reload).toHaveBeenCalledTimes(1)
    localStorage.setItem('mz_lang', 'sq')
  })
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
  test('every activity message the server writes has an Albanian pattern', async () => {
    const { readFileSync, readdirSync } = await import('node:fs')
    const { join } = await import('node:path')
    const { SQ_ACTIVITY } = await import('./i18n-sq.ts')
    const dir = join(process.cwd(), 'backend/src')   // jsdom: import.meta.url is not a file URL
    // A placeholder becomes the first option of a ternary, a role name, or a number.
    const fill = (expr: string) => expr.match(/\?\s*'([^']*)'/)?.[1] ?? (expr === 'roleKey' ? 'driver' : '12')
    const samples: string[] = []
    for (const f of readdirSync(dir, { recursive: true }).map(String).filter(f => f.endsWith('.ts'))) {
      const lines = readFileSync(join(dir, f), 'utf8').split('\n')
      lines.forEach((line, i) => {
        if (!line.includes('logActivity(')) return
        for (const l of lines.slice(i, i + 6)) {
          if (!/message:|^\s*[?:]/.test(l)) continue
          for (const [, tpl] of l.matchAll(/`([A-Z][^`]*)`|message: '([^']*)'/g).map(m => [m[0], m[1] ?? m[2]])) samples.push(tpl.replace(/\$\{([^}]*)\}/g, (_, e: string) => fill(e)))
        }
      })
    }
    expect(samples.length).toBeGreaterThan(30)
    expect(samples.filter(m => !SQ_ACTIVITY.some(([re]) => re.test(m)))).toEqual([])
  })
  test('tMsg writes amounts the Albanian way, like eur()', () => {
    expect(i18n.tMsg('Order ORD-30157 placed by Market Liria — €246.90')).toBe('Porosia ORD-30157 u bë nga Market Liria — 246,90\u00a0€')
    expect(i18n.tMsg('Payment €1234.50 recorded for INV-2026-00054 (Market Liria)')).toBe(`Pagesa ${format.eur(1234.5)} u regjistrua për INV-2026-00054 (Market Liria)`)
  })
  test('the server acting on its own is named in Albanian; people keep their names', () => {
    expect(i18n.tActor('Standing order')).toBe('Porosi e përhershme')
    expect(i18n.tActor(null)).toBe('Sistemi')
    expect(i18n.tActor('Blerta Gashi')).toBe('Blerta Gashi')
  })
  test('order channels are shown in Albanian', () => {
    expect(i18n.tChannel('Manual')).toBe('Personalisht')
    expect(i18n.tChannel('Portal')).toBe('Portali')
  })
  test('money: 1.234,50 € — not every web view ships Albanian locale data', () => {
    expect(format.eur(1234.5)).toBe('1.234,50\u00a0€')   // non-breaking: € never wraps alone
    expect(format.eur0(-1234.5)).toBe('−1.234\u00a0€')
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
