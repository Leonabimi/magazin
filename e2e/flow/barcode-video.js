// flow/barcode-video.js — a short video of one EAN-13 barcode, for Chromium's
// fake camera (--use-file-for-fake-video-capture): the app's camera scanner
// (src/prototype/barcode.ts) then reads it as it would a real box.
import { writeFileSync } from 'node:fs'

const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011']
const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111']
const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100']
const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL']

/** The 95 modules (1 = bar) of an EAN-13 code. */
export function ean13Modules(code) {
  if (!/^\d{13}$/.test(code)) throw new Error('EAN-13 needs 13 digits: ' + code)
  const d = code.split('').map(Number)
  const left = d.slice(1, 7).map((n, i) => (PARITY[d[0]][i] === 'L' ? L : G)[n]).join('')
  const right = d.slice(7).map((n) => R[n]).join('')
  return '101' + left + '01010' + right + '101'
}

/** Writes a YUV4MPEG2 video (grey frames, black bars on white) to `file`. */
export function writeBarcodeVideo(file, code, { width = 640, height = 480, frames = 10, module = 4 } = {}) {
  const bars = ean13Modules(code)
  const quiet = 12
  const total = (bars.length + 2 * quiet) * module
  const x0 = Math.floor((width - total) / 2)
  const top = Math.floor(height * 0.2)
  const bottom = Math.floor(height * 0.8)
  const y = Buffer.alloc(width * height, 255)
  for (let row = top; row < bottom; row++) {
    for (let m = 0; m < bars.length; m++) {
      if (bars[m] !== '1') continue
      const from = x0 + (quiet + m) * module
      y.fill(16, row * width + from, row * width + from + module)
    }
  }
  const chroma = Buffer.alloc((width / 2) * (height / 2), 128)
  const header = Buffer.from(`YUV4MPEG2 W${width} H${height} F10:1 Ip A1:1 C420jpeg\n`)
  const frame = Buffer.concat([Buffer.from('FRAME\n'), y, chroma, chroma])
  writeFileSync(file, Buffer.concat([header, ...Array(frames).fill(frame)]))
  return file
}
