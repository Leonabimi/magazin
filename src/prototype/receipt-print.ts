// receipt-print.ts — the fiscal receipt on paper (58–80 mm thermal printers),
// laid out like the examples in ATK's technical requirements (Annex B): seller,
// unit/POS and operator, "qty X unit price" over each item with its VAT
// letter, total, payments, VAT per letter, total excluding VAT, numbers, date,
// the QR code and NUIKF, "e-receipt", and TEST / OFFLINE / CANCELLATION when
// they apply. The QR is drawn by zxing's writer, loaded only when printing.

import type { FiscalReceipt } from '../api.ts'
import { printHtml } from './invoice-print.ts'
import { t } from '../i18n.ts'

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
const n2 = (n: number) => n.toFixed(2)
const n4 = (n: number) => n.toFixed(4)

/** "2026-10-09T09:41:07" → "09-10-2026 09:41" (ATK's examples). */
const when = (iso: string) => `${iso.slice(8, 10)}-${iso.slice(5, 7)}-${iso.slice(0, 4)} ${iso.slice(11, 16)}`

/** The receipt as HTML; `qrSvg` is the drawn QR (or empty while it isn't fiscalized). */
export function receiptHtml(fr: FiscalReceipt, qrSvg = ''): string {
  const r = fr.receipt
  const offline = fr.status !== 'fiscalized'
  const rows = r.items.map(i => `<div class="it"><div>${esc(i.qty)} X ${n4(i.unitPrice)}</div><div class="row"><span>${esc(i.name)}</span><span>${n2(i.value)} ${esc(i.vatLetter)}</span></div>${i.discountPct ? `<div class="sub">${esc(t('Discount'))} −${esc(i.discountPct)}%</div>` : ''}</div>`).join('')
  const pay = r.payments.map(p => `<div class="row"><span>${p.method === 'cash' ? t('CASH') : t('TO PAY LATER')}</span><span>${n2(p.amount)}</span></div>`).join('')
  const vat = r.vat.map(v => `<div class="row"><span>${t('VAT')} ${esc(v.letter)} ${esc(v.rate)}%</span><span>${n2(v.amount)}</span></div>`).join('')
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(fr.code)}</title><style>
    @page{size:80mm auto;margin:4mm}body{font:12px/1.35 ui-monospace,Menlo,Consolas,monospace;color:#000;width:72mm;margin:0 auto}
    .c{text-align:center}.row{display:flex;justify-content:space-between;gap:8px}.it{margin:4px 0}.sub{color:#444}
    hr{border:0;border-top:1px dashed #000;margin:6px 0}.big{font-weight:700;font-size:14px}.mark{font-weight:700;text-align:center;border:1px solid #000;padding:2px;margin:4px 0}
    .qr svg{width:38mm;height:38mm;display:block;margin:4px auto;background:#fff}
  </style></head><body>
    ${r.test ? `<div class="mark">${t('TEST — NOT A VALID FISCAL RECEIPT')}</div>` : ''}
    ${offline ? '<div class="mark">OFFLINE</div>' : ''}
    ${r.type === 'cancellation' ? `<div class="mark">${t('CANCELLATION RECEIPT')}</div>` : ''}
    <div class="c"><b>${esc(r.seller.name)}</b><div>${esc(r.seller.address)}</div><div>NUI ${esc(r.seller.nui)}</div>${r.seller.vatNumber ? `<div>${t('VAT no.')} ${esc(r.seller.vatNumber)}</div>` : ''}</div>
    <hr><div>${t('Unit')} ${esc(r.seller.unit || '—')} · POS ${esc(r.seller.pos || '—')}</div><div>${t('Operator')}: ${esc(r.operator.name)}</div><hr>
    ${rows}<hr>
    <div class="row big"><span>${t('TOTAL IN EURO')}</span><span>${n2(r.total)}</span></div>
    ${pay}<hr>${vat}
    <div class="row"><span>${t('TOTAL EXCLUDING VAT')}</span><span>${n2(r.totalExclVat)}</span></div><hr>
    ${r.references ? `<div>${esc(t('Cancels receipt {code} of {date}: {reason}', { code: `FR-${String(r.references.number).padStart(8, '0')}`, date: when(r.references.issuedAt), reason: r.references.reason }))}</div><hr>` : ''}
    <div class="row"><span>${esc(fr.code)}</span><span>${t('ITEMS')} ${r.items.length}</span></div>
    <div>${esc(when(r.issuedAt))}</div><div>EFS: ${esc(r.efs)}</div>
    <div class="c big" style="margin-top:6px">${t('FISCAL RECEIPT NO.')} ${esc(r.dailyNo)}</div>
    ${qrSvg ? `<div class="c qr">${qrSvg}</div>` : ''}
    ${fr.nuikf ? `<div class="c">NUIKF ${esc(fr.nuikf)}</div>` : ''}
    <div class="c">e-receipt · RKS</div>
  </body></html>`
}

/** The QR as SVG, drawn by zxing's writer (WebAssembly, loaded on first use). */
async function qrSvg(text: string): Promise<string> {
  const [{ writeBarcode, prepareZXingModule }, { default: wasmUrl }] = await Promise.all([
    import('zxing-wasm/writer'),
    import('zxing-wasm/writer/zxing_writer.wasm?url'),
  ])
  prepareZXingModule({ overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) } })
  const out = await writeBarcode(text, { format: 'QRCode', ecLevel: 'M' })
  if (out.error) throw new Error(out.error)
  // zint writes width/height in modules and no viewBox: add one (with a
  // 4-module quiet zone, which scanners need) so CSS can size it.
  const m = /<svg[^>]*width="(\d+)"[^>]*height="(\d+)"/.exec(out.svg)
  const [w, h] = m ? [Number(m[1]), Number(m[2])] : [0, 0]
  return out.svg.replace(/^[\s\S]*?<svg/, '<svg').replace(/<svg[^>]*?>/, `<svg viewBox="-4 -4 ${w + 8} ${h + 8}" xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges">`)
}

/** The full printable receipt, QR included. */
export async function receiptDocument(fr: FiscalReceipt) {
  const svg = fr.qr ? await qrSvg(fr.qr).catch(() => '') : ''
  return receiptHtml(fr, svg)
}

export async function printReceipt(fr: FiscalReceipt) {
  return printHtml(await receiptDocument(fr), fr.code)
}
