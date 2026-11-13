// barcode.test.ts — check digits, matching a code to a product, telling a
// hardware scanner's keystrokes from a person typing, and the camera scanner
// with the browser's own detector.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cameraAvailable, findByCode, startCameraScan, validEan, wedgeReader } from './barcode.ts'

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

describe('the camera', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
  test('the browser’s own detector when it reads EAN-13; each new code once, the same again only after 1.5 s; stop ends it', async () => {
    vi.useFakeTimers()
    const frames: ({ rawValue: string }[] | 'unreadable')[] = [
      [{ rawValue: '4006381333931' }], [{ rawValue: '4006381333931' }], 'unreadable', [], [{ rawValue: '96385074' }],
    ]
    let n = 0
    const read = vi.fn(async () => { const f = frames[Math.min(n++, frames.length - 1)]; if (f === 'unreadable') throw new Error('frame'); return f })
    const made: unknown[] = []
    vi.stubGlobal('BarcodeDetector', class { static getSupportedFormats = async () => ['qr_code', 'ean_13', 'aztec']; detect = read; constructor(o: unknown) { made.push(o) } })
    const stopTrack = vi.fn()
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: vi.fn(async () => ({ getTracks: () => [{ stop: stopTrack }] })) } })
    expect(cameraAvailable()).toBe(true)
    const video = { srcObject: null as unknown, readyState: 4, setAttribute: vi.fn(), play: vi.fn(async () => { throw new Error('autoplay blocked') }) }
    const codes: string[] = []
    const stop = await startCameraScan(video as unknown as HTMLVideoElement, (c) => codes.push(c))
    expect(made).toEqual([{ formats: ['ean_13', 'qr_code'] }])     // only what it can read, in our order
    expect(video.setAttribute).toHaveBeenCalledWith('playsinline', '')
    for (let k = 0; k < 6; k++) await vi.advanceTimersByTimeAsync(200)
    expect(codes).toEqual(['4006381333931', '96385074'])
    stop()
    expect(stopTrack).toHaveBeenCalled()
    expect(video.srcObject).toBeNull()
    const reads = read.mock.calls.length
    await vi.advanceTimersByTimeAsync(1000)
    expect(read.mock.calls.length).toBe(reads)
  })
})
