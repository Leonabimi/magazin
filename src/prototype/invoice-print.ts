// invoice-print.ts — prints a clean invoice; the print dialog's "Save as PDF"
// turns it into a PDF. Browser and desktop app: from a hidden frame (no
// pop-up, no inline script, so it passes pop-up blockers and the server's
// CSP). Phone app: the web view can't print, so the native MagazinPrint
// plugin hands the same HTML to Android's print service / the iOS print sheet.

import { registerPlugin } from '@capacitor/core'
import api from '../api.ts'
import { isNative } from '../platform.ts'
import { eur, fmtDate, groupIban } from './format.ts'
import { t } from '../i18n.ts'
import { taxIdLabel } from './country.ts'

const NativePrint = registerPlugin<{ printHtml(o: { html: string; name: string }): Promise<void> }>('MagazinPrint')
// Phone app: files go to the system share sheet (the web view ignores downloads).
const NativeFiles = registerPlugin<{ share(o: { name: string; mime: string; text: string }): Promise<void> }>('MagazinFiles')

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
const money = eur
const day = (d: unknown) => fmtDate(d as string)

// Invoice status as printed.
const STATUS: Record<string, string> = { open: 'Open', paid: 'Paid', void: 'Void', draft: 'Draft' }

export async function printInvoice(invoiceId: string, supplier: string) {
  const { invoice: inv, lines, payments, supplier: co = {} } = await api.invoice(invoiceId)
  const from = co.name || supplier
  const party = (...rows: (string | null | undefined)[]) => rows.filter(Boolean).map(r => `<div class="muted">${esc(r)}</div>`).join('')
  // Prices are stored with VAT. A VAT invoice shows the net unit price, and the
  // taxable base and VAT for each rate (Kosovo: 18% / 8% / 0%).
  type Line = { description: string; sku: string; qty: number; unit_price: number; vat_rate: number; line_total: number; discount_pct?: number }
  const net = (gross: number, rate: number) => gross / (1 + rate / 100)
  const rows = lines.map((l: Line) =>
    `<tr><td>${esc(l.description)}<small>${esc(l.sku)}${Number(l.discount_pct) > 0 ? ` · ${esc(t('volume discount {pct}%', { pct: l.discount_pct! }))}` : ''}</small></td><td class="n">${l.qty}</td><td class="n">${money(net(l.unit_price, l.vat_rate))}</td><td class="n">${l.vat_rate}%</td><td class="n">${money(l.line_total)}</td></tr>`).join('')
  const byRate = new Map<number, number>()
  lines.forEach((l: Line) => byRate.set(l.vat_rate, (byRate.get(l.vat_rate) || 0) + Number(l.line_total)))
  const single = byRate.size === 1 ? [...byRate.keys()][0] : null
  const rateRows = single !== null ? '' : [...byRate].sort((a, b) => b[0] - a[0]).map(([rate, gross]) => {
    const base = net(gross, rate)
    return `<tr><td>${t('Taxable at {rate}%', { rate })}</td><td class="n">${money(base)}</td></tr><tr><td>${t('VAT {rate}%', { rate })}</td><td class="n">${money(gross - base)}</td></tr>`
  }).join('')
  const pays = payments.length ? `<h3>${t('Payments')}</h3><table><tbody>${payments.map((p: { received_on: string; method: string; reference?: string; amount: number }) =>
    `<tr><td>${day(p.received_on)} · ${esc(p.method)}${p.reference ? ` · ${esc(p.reference)}` : ''}</td><td class="n">${money(p.amount)}</td></tr>`).join('')}</tbody></table>` : ''
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(inv.code)}</title><style>
    body{font:14px/1.5 "Geist",system-ui,sans-serif;color:#0F1424;max-width:760px;margin:40px auto;padding:0 24px}
    header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:32px}
    h1{font-size:28px;margin:0;letter-spacing:-.02em}h3{margin:28px 0 8px;font-size:14px}
    .muted{color:#667085}.badge{display:inline-block;padding:2px 10px;border-radius:99px;background:#EEF2FF;color:#2347C9;font-weight:600;font-size:12px;text-transform:uppercase}
    table{width:100%;border-collapse:collapse}th,td{padding:10px 8px;border-bottom:1px solid #E6E8EF;text-align:left;vertical-align:top}
    th{font-size:12px;color:#667085;font-weight:600}.n{text-align:right;white-space:nowrap}td small{display:block;color:#98A2B3;font-size:11.5px}
    .tot{margin-left:auto;width:300px;margin-top:12px}.tot td{border:0;padding:3px 8px;color:#475467}.tot .sum td{border-top:1px solid #E6E8EF;padding-top:8px}.tot .grand td{font-weight:700;font-size:16px;color:#0F1424;border-top:2px solid #0F1424;padding-top:10px}.tot .due td{font-weight:600;color:#0F1424}
    @media print{body{margin:0}button{display:none}}
  </style></head><body>
    <header><div><div style="font-weight:700;font-size:16px">${esc(from)}</div>
      ${party(co.vat_id && `${taxIdLabel()} ${co.vat_id}`, co.address, [co.phone, co.email].filter(Boolean).join(' · '))}
      <h1 style="margin-top:20px">${t('Invoice')} ${esc(inv.code)}</h1><div class="muted">${t('Order {code}', { code: esc(inv.order_code || '—') })}</div></div>
    <div style="text-align:right"><span class="badge">${esc(t(STATUS[inv.status] || inv.status))}</span><div style="margin-top:8px">${t('Issued')} ${day(inv.issue_date)}</div><div>${t('Due')} ${day(inv.due_date)}</div></div></header>
    <div class="muted">${t('Bill to')}</div><div style="font-weight:600;font-size:16px">${esc(inv.business_name)}</div>
    <div style="margin-bottom:24px">${party(inv.business_vat_id && `${taxIdLabel()} ${inv.business_vat_id}`, [inv.business_address, inv.business_city].filter(Boolean).join(', '))}</div>
    <table><thead><tr><th>${t('Item')}</th><th class="n">${t('Qty')}</th><th class="n">${t('Unit price excl. VAT')}</th><th class="n">${t('VAT')}</th><th class="n">${t('Total incl. VAT')}</th></tr></thead><tbody>${rows}</tbody></table>
    <table class="tot"><tbody>${rateRows}
    <tr${rateRows ? ' class="sum"' : ''}><td>${t('Subtotal excl. VAT')}</td><td class="n">${money(inv.subtotal)}</td></tr><tr><td>${single !== null ? t('VAT {rate}%', { rate: single }) : t('VAT total')}</td><td class="n">${money(inv.vat_total)}</td></tr>
    <tr class="grand"><td>${t('Total')}</td><td class="n">${money(inv.total)}</td></tr>
    ${Number(inv.amount_paid) > 0 ? `<tr><td>${t('Paid')}</td><td class="n">${money(inv.amount_paid)}</td></tr>` : ''}<tr class="due"><td>${t('Balance due')}</td><td class="n">${money(inv.balance)}</td></tr></tbody></table>
    ${pays}
    ${co.iban && Number(inv.balance) > 0 ? `<p style="margin-top:28px">${t('Please pay by bank transfer to IBAN {iban}, quoting {code}.', { iban: `<b>${esc(groupIban(co.iban))}</b>`, code: `<b>${esc(inv.code)}</b>` })}</p>` : ''}
    ${co.invoice_note ? `<p class="muted" style="margin-top:28px;font-size:12px;white-space:pre-line">${esc(co.invoice_note)}</p>` : ''}
  </body></html>`
  if (isNative()) return NativePrint.printHtml({ html, name: `${t('Invoice')} ${inv.code}` })
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  document.body.appendChild(frame)
  const doc = frame.contentDocument!
  doc.open(); doc.write(html); doc.close()
  await new Promise(r => setTimeout(r, 250))      // layout + web font
  // "Save as PDF" names the file after the page title.
  const title = document.title
  document.title = `${t('Invoice')} ${inv.code}`
  const done = () => { document.title = title; frame.remove() }
  frame.contentWindow!.addEventListener('afterprint', done, { once: true })
  setTimeout(() => { if (frame.isConnected) done() }, 120_000)
  frame.contentWindow!.focus()
  frame.contentWindow!.print()
}

/**
 * Download rows as a CSV file. Starts with a UTF-8 BOM so Excel shows accents
 * (Distribució) correctly, and text that would run as a spreadsheet formula
 * (=, +, @, or - not followed by a number) is prefixed with an apostrophe.
 */
export function downloadCsv(filename: string, rows: (string | number | null | undefined)[][]) {
  const csv = rows.map(r => r.map(v => {
    let s = String(v ?? '')
    if (typeof v === 'string' && (/^[=+@\t\r]/.test(s) || /^-(?!\d)/.test(s))) s = `'${s}`
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }).join(',')).join('\r\n')
  if (isNative()) { NativeFiles.share({ name: filename, mime: 'text/csv', text: '\uFEFF' + csv }).catch(() => {}); return }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }))
  a.download = filename; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
