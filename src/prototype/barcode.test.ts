// barcode.test.ts — check digits, matching a code to a product, and telling a
// hardware scanner's keystrokes from a person typing.
import { describe, expect, test } from 'vitest'
import { findByCode, validEan, wedgeReader } from './barcode.ts'

describe('validEan', () => {
  test('EAN-13, EAN-8 and UPC-A check digits', () => {
    expect(validEan('4006381333931')).toBe(true)   // EAN-13
    expect(validEan('4006381333932')).toBe(false)
    expect(validEan('96385074')).toBe(true)        // EAN-8
    expect(validEan('036000291452')).toBe(true)    // UPC-A
    expect(validEan('2010000079195')).toBe(true)   // the Kosovo demo's in-store codes
    expect(validEan('abc')).toBe(false)
  })
})

describe('findByCode', () => {
  const products = [
    { sku: 'BIR-001', name: 'Peja', barcode: '2010000079195' },
    { sku: 'UPC-1', name: 'Imported', barcode: '0036000291452' },
    { sku: 'NO-CODE', name: 'Loose', barcode: null },
  ]
  test('by barcode, by SKU (any case), and UPC-A against a stored EAN-13 with a leading 0', () => {
    expect(findByCode(products, ' 2010000079195 ')?.sku).toBe('BIR-001')
    expect(findByCode(products, 'bir-001')?.sku).toBe('BIR-001')
    expect(findByCode(products, '036000291452')?.sku).toBe('UPC-1')
    expect(findByCode(products, '999')).toBeNull()
    expect(findByCode(products, '')).toBeNull()
  })
})

describe('wedgeReader', () => {
  const type = (read: ReturnType<typeof wedgeReader>, text: string, start: number, gap: number) => {
    let out: string | null = null
    ;[...text, 'Enter'].forEach((k, i) => { const r = read(k, start + i * gap); if (r) out = r })
    return out
  }
  test('a scanner (fast keys + Enter) gives the code', () => {
    expect(type(wedgeReader(), '2010000079195', 1000, 8)).toBe('2010000079195')
  })
  test('a person typing (slow keys) gives nothing; too short gives nothing', () => {
    expect(type(wedgeReader(), '2010000079195', 1000, 180)).toBeNull()
    expect(type(wedgeReader(), '12', 1000, 5)).toBeNull()
  })
  test('a pause starts a new code', () => {
    const read = wedgeReader()
    type(read, '99999', 0, 5)        // leftover without Enter is dropped
    expect(type(read, 'BIR-001', 10_000, 5)).toBe('BIR-001')
  })
})
