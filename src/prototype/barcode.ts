// barcode.ts — reading product barcodes, three ways:
//   - a hardware scanner (USB, Bluetooth, the scanners built into warehouse
//     phones): it "types" the code very fast and presses Enter (useScannerWedge)
//   - the camera: the browser's own BarcodeDetector where it exists (Chrome,
//     Android), else the zxing WebAssembly reader, loaded only then and served
//     from this app so it also works offline (startCameraScan)
//   - typing the code by hand (the scan dialog's input)
// and matching a code to a product by barcode or SKU (findByCode).

import * as React from 'react'

/** EAN-13 / EAN-8 / UPC-A check digit is right. */
export function validEan(code: string): boolean {
  if (!/^(\d{8}|\d{12}|\d{13})$/.test(code)) return false
  const digits = code.split('').map(Number)
  const check = digits.pop()!
  const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0)
  return (10 - (sum % 10)) % 10 === check
}

/** The product a scanned or typed code means: its barcode (a UPC-A also
 *  matches the same code stored as EAN-13 with a leading 0), else its SKU. */
export function findByCode<P extends { sku: string; barcode?: string | null }>(products: P[], raw: string): P | null {
  const code = raw.trim()
  if (!code) return null
  const digits = code.replace(/^0+/, '')
  const byBarcode = products.find((p) => p.barcode && (p.barcode === code || (/^\d+$/.test(code) && p.barcode.replace(/^0+/, '') === digits)))
  return byBarcode || products.find((p) => p.sku.toLowerCase() === code.toLowerCase()) || null
}

/** Keystrokes → codes. A scanner types a whole code within ~50 ms per key and
 *  ends with Enter; a person types slower, so their keys are ignored. */
export function wedgeReader(maxGapMs = 50, minLength = 4) {
  let buf = ''
  let last = 0
  return (key: string, at: number): string | null => {
    if (at - last > maxGapMs) buf = ''
    last = at
    if (key === 'Enter') { const code = buf; buf = ''; return code.length >= minLength ? code : null }
    if (key.length === 1) buf += key
    return null
  }
}

/** Calls onScan for codes from a hardware scanner while `enabled`, unless the
 *  person is typing in a field (the field gets the code then). */
export function useScannerWedge(onScan: (code: string) => void, enabled = true) {
  const cb = React.useRef(onScan)
  React.useEffect(() => { cb.current = onScan })
  React.useEffect(() => {
    if (!enabled) return
    const read = wedgeReader()
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      const code = read(e.key, e.timeStamp || performance.now())
      if (code) { e.preventDefault(); cb.current(code) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [enabled])
}

type Detector = { detect: (source: CanvasImageSource) => Promise<{ rawValue: string }[]> }
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code']

/** The browser's BarcodeDetector, or the zxing WebAssembly one. */
async function detector(): Promise<Detector> {
  const Native = (globalThis as { BarcodeDetector?: { new (o: { formats: string[] }): Detector; getSupportedFormats?: () => Promise<string[]> } }).BarcodeDetector
  if (Native) {
    const supported = await Native.getSupportedFormats?.().catch(() => []) ?? []
    if (supported.includes('ean_13')) return new Native({ formats: FORMATS.filter((f) => supported.includes(f)) })
  }
  const [{ BarcodeDetector, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('barcode-detector/ponyfill'),
    import('zxing-wasm/reader/zxing_reader.wasm?url'),
  ])
  prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) } })
  return new BarcodeDetector({ formats: FORMATS as never }) as unknown as Detector
}

export const cameraAvailable = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia

/** Shows the back camera in `video` and calls onCode for each new code (the
 *  same code again only after 1.5 s). Returns a stop function. */
export async function startCameraScan(video: HTMLVideoElement, onCode: (code: string) => void): Promise<() => void> {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } }, audio: false })
  video.srcObject = stream
  video.setAttribute('playsinline', '')
  await video.play().catch(() => {})
  const det = await detector()
  let stopped = false
  let lastCode = ''
  let lastAt = 0
  const tick = async () => {
    if (stopped) return
    try {
      if (video.readyState >= 2) {
        const [hit] = await det.detect(video)
        const now = Date.now()
        if (hit?.rawValue && (hit.rawValue !== lastCode || now - lastAt > 1500)) { lastCode = hit.rawValue; lastAt = now; onCode(hit.rawValue) }
      }
    } catch { /* a frame that couldn't be read */ }
    if (!stopped) setTimeout(tick, 200)
  }
  tick()
  return () => { stopped = true; stream.getTracks().forEach((track) => track.stop()); video.srcObject = null }
}
