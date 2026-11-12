// invoice-print.ts — prints a clean invoice, credit note or account statement
// (kartela); the print dialog's "Save as PDF" turns it into a PDF. Browser and desktop app: from a hidden frame (no
// pop-up, no inline script, so it passes pop-up blockers and the server's
// CSP). Phone app: the web view can't print, so the native MagazinPrint
// plugin hands the same HTML to Android's print service / the iOS print sheet.
// Also saves CSV and JSON files (downloadCsv, downloadJson): a download, or the
// share sheet in the phone app.

import { registerPlugin } from '@capacitor/core'
import api from '../api.ts'
import { isNative } from '../platform.ts'
import { eur, fmtDate, groupIban } from './format.ts'
import { t } from '../i18n.ts'
import { taxIdLabel } from './country.ts'
import type { PayTo, Statement, SubscriptionInvoice } from '../api.ts'

const NativePrint = registerPlugin<{ printHtml(o: { html: string; name: string }): Promise<void> }>('MagazinPrint')
// Phone app: files go to the system share sheet (the web view ignores downloads).
const NativeFiles = registerPlugin<{ share(o: { name: string; mime: string; text: string }): Promise<void> }>('MagazinFiles')

const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
const money = eur
// fmtDate returns text it can't read as a date unchanged, so it is escaped too.
const day = (d: unknown) => esc(fmtDate(d as string))

// Invoice status as printed.
const STATUS: Record<string, string> = { open: 'Open', paid: 'Paid', void: 'Void', draft: 'Draft' }

const STYLE = `
    body{font:14px/1.5 "Geist",system-ui,sans-serif;color:#0F1424;max-width:760px;margin:40px auto;padding:0 24px}
    header{display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:32px}
    h1{font-size:28px;margin:0;letter-spacing:-.02em}h3{margin:28px 0 8px;font-size:14px}
    .muted{color:#667085}.badge{display:inline-block;padding:2px 10px;border-radius:99px;background:#EEF2FF;color:#2347C9;font-weight:600;font-size:12px;text-transform:uppercase}
    table{width:100%;border-collapse:collapse}th,td{padding:10px 8px;border-bottom:1px solid #E6E8EF;text-align:left;vertical-align:top}
    th{font-size:12px;color:#667085;font-weight:600}.n{text-align:right;white-space:nowrap}td small{display:block;color:#98A2B3;font-size:11.5px}
    .tot{margin-left:auto;width:300px;margin-top:12px}.tot td{border:0;padding:3px 8px;color:#475467}.tot .sum td{border-top:1px solid #E6E8EF;padding-top:8px}.tot .grand td{font-weight:700;font-size:16px;color:#0F1424;border-top:2px solid #0F1424;padding-top:10px}.tot .due td{font-weight:600;color:#0F1424}
      .void{padding:10px 12px;border-radius:8px;background:#FEF3F2;color:#B42318;font-weight:600}
    @media print{body{margin:0}button{display:none}}
  `

export async function printInvoice(invoiceId: string, supplier: string) {
  const data = await api.invoice(invoiceId)
  return printHtml(invoiceHtml(data, supplier), `${t('Invoice')} ${data.invoice.code}`)
}

/** The printable tax invoice (VAT law Art. 45): pure, so its legal content is testable. */
export function invoiceHtml({ invoice: inv, lines, payments, supplier: co = {}, customer }: any, supplier = ''): string {
  const from = co.name || supplier
  const party = (...rows: (string | null | undefined)[]) => rows.filter(Boolean).map(r => `<div class="muted">${esc(r)}</div>`).join('')
  // The parties frozen when the invoice was issued (VAT law Art. 45: name,
  // address, fiscal number (NUI) and VAT number of both); older invoices use today's.
  const to = customer || { name: inv.business_name, address: [inv.business_address, inv.business_city].filter(Boolean).join(', '), nui: inv.business_vat_id, vatNumber: null }
  const toAddress = customer ? [customer.address, customer.city].filter(Boolean).join(', ') : to.address
  const exempt = lines.some((l: { vat_rate: number }) => Number(l.vat_rate) === 0)
  // Prices are stored with VAT. A VAT invoice shows the net unit price, and the
  // taxable base and VAT for each rate (Kosovo: 18% / 8% / 0%).
  type Line = { description: string; sku: string; qty: number; unit_price: number; vat_rate: number; line_total: number; discount_pct?: number }
  const net = (gross: number, rate: number) => gross / (1 + rate / 100)
  const rows = lines.map((l: Line) =>
    `<tr><td>${esc(l.description)}<small>${esc(l.sku)}${Number(l.discount_pct) > 0 ? ` · ${esc(t('volume discount {pct}%', { pct: l.discount_pct! }))}` : ''}</small></td><td class="n">${esc(l.qty)}</td><td class="n">${money(net(l.unit_price, l.vat_rate))}</td><td class="n">${esc(l.vat_rate)}%</td><td class="n">${money(l.line_total)}</td></tr>`).join('')
  const byRate = new Map<number, number>()
  lines.forEach((l: Line) => byRate.set(l.vat_rate, (byRate.get(l.vat_rate) || 0) + Number(l.line_total)))
  const single = byRate.size === 1 ? [...byRate.keys()][0] : null
  const rateRows = single !== null ? '' : [...byRate].sort((a, b) => b[0] - a[0]).map(([rate, gross]) => {
    const base = net(gross, rate)
    return `<tr><td>${esc(t('Taxable at {rate}%', { rate }))}</td><td class="n">${money(base)}</td></tr><tr><td>${esc(t('VAT {rate}%', { rate }))}</td><td class="n">${money(gross - base)}</td></tr>`
  }).join('')
  const pays = payments.length ? `<h3>${t('Payments')}</h3><table><tbody>${payments.map((p: { received_on: string; method: string; reference?: string; amount: number; undone_on?: string | null }) =>
    `<tr><td>${day(p.received_on)} · ${esc(methodName(p.method))}${p.reference ? ` · ${esc(p.reference)}` : ''}${p.undone_on ? ` · ${esc(t('undone {date}', { date: day(p.undone_on) }))}` : ''}</td><td class="n">${p.undone_on ? `<s>${money(p.amount)}</s>` : money(p.amount)}</td></tr>`).join('')}</tbody></table>` : ''
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(inv.code)}</title><style>${STYLE}</style></head><body>
    <header><div><div style="font-weight:700;font-size:16px">${esc(from)}</div>
      ${party(co.vat_id && `${taxIdLabel()} ${co.vat_id}`, co.vat_number && `${t('VAT no.')} ${co.vat_number}`, co.address, [co.phone, co.email].filter(Boolean).join(' · '))}
      <h1 style="margin-top:20px">${t('Invoice')} ${esc(inv.code)}</h1><div class="muted">${t('Order {code}', { code: esc(inv.order_code || '—') })}</div></div>
    <div style="text-align:right"><span class="badge">${esc(t(STATUS[inv.status] || inv.status))}</span><div style="margin-top:8px">${t('Issued')} ${day(inv.issue_date)}</div>${inv.supply_date ? `<div>${t('Date of supply')} ${day(inv.supply_date)}</div>` : ''}<div>${t('Due')} ${day(inv.due_date)}</div></div></header>
    ${inv.credit_note ? `<p class="void">${esc(t('Cancelled by credit note {code} on {date}: {reason}', { code: inv.credit_note.code, date: fmtDate(inv.credit_note.issue_date), reason: inv.credit_note.reason }))}</p>` : ''}
    <div class="muted">${t('Bill to')}</div><div style="font-weight:600;font-size:16px">${esc(to.name)}</div>
    <div style="margin-bottom:24px">${party(to.nui && `${taxIdLabel()} ${to.nui}`, to.vatNumber && `${t('VAT no.')} ${to.vatNumber}`, toAddress)}</div>
    <table><thead><tr><th>${t('Item')}</th><th class="n">${t('Qty')}</th><th class="n">${t('Unit price excl. VAT')}</th><th class="n">${t('VAT')}</th><th class="n">${t('Total incl. VAT')}</th></tr></thead><tbody>${rows}</tbody></table>
    <table class="tot"><tbody>${rateRows}
    <tr${rateRows ? ' class="sum"' : ''}><td>${t('Subtotal excl. VAT')}</td><td class="n">${money(inv.subtotal)}</td></tr><tr><td>${single !== null ? esc(t('VAT {rate}%', { rate: single })) : t('VAT total')}</td><td class="n">${money(inv.vat_total)}</td></tr>
    <tr class="grand"><td>${t('Total')}</td><td class="n">${money(inv.total)}</td></tr>
    ${Number(inv.amount_credited) > 0 ? `<tr><td>${t('Returned goods credited')} (${(inv.returns || []).map((c: { code: string }) => esc(c.code)).join(', ')})</td><td class="n">−${money(inv.amount_credited)}</td></tr>` : ''}
    ${Number(inv.amount_paid) > 0 ? `<tr><td>${t('Paid')}</td><td class="n">${money(inv.amount_paid)}</td></tr>` : ''}<tr class="due"><td>${t('Balance due')}</td><td class="n">${money(inv.balance)}</td></tr></tbody></table>
    ${pays}
    ${co.iban && Number(inv.balance) > 0 ? `<p style="margin-top:28px">${t('Please pay by bank transfer to IBAN {iban}, quoting {code}.', { iban: `<b>${esc(groupIban(co.iban))}</b>`, code: `<b>${esc(inv.code)}</b>` })}</p>` : ''}
    ${exempt ? `<p class="muted" style="margin-top:20px;font-size:12px">${esc(co.exempt_note || t('Lines at 0% VAT are exempt under Law No. 05/L-037 on Value Added Tax.'))}</p>` : ''}
    ${co.invoice_note ? `<p class="muted" style="margin-top:28px;font-size:12px;white-space:pre-line">${esc(co.invoice_note)}</p>` : ''}
  </body></html>`
  return html
}

/** A credit note: it repeats the invoice's frozen parties and lines, and cancels its amount. */
export async function printCreditNote(creditNoteId: string) {
  const data = await api.creditNote(creditNoteId)
  return printHtml(creditNoteHtml(data), `${t('Credit note')} ${data.creditNote.code}`)
}

export function creditNoteHtml({ creditNote: cn, lines, seller: co, buyer: to }: any): string {
  const party = (...rows: (string | null | undefined)[]) => rows.filter(Boolean).map(r => `<div class="muted">${esc(r)}</div>`).join('')
  const rows = lines.map((l: { description: string; sku: string; qty: number; line_total: number; vat_rate: number }) =>
    `<tr><td>${esc(l.description)}<small>${esc(l.sku)}</small></td><td class="n">${esc(l.qty)}</td><td class="n">${esc(l.vat_rate)}%</td><td class="n">−${money(l.line_total)}</td></tr>`).join('')
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(cn.code)}</title><style>${STYLE}</style></head><body>
    <header><div><div style="font-weight:700;font-size:16px">${esc(co.name)}</div>
      ${party(co.nui && `${taxIdLabel()} ${co.nui}`, co.vatNumber && `${t('VAT no.')} ${co.vatNumber}`, co.address)}
      <h1 style="margin-top:20px">${t('Credit note')} ${esc(cn.code)}</h1>
      <div class="muted">${esc(t('Cancels invoice {code} of {date}', { code: cn.invoice_code, date: fmtDate(cn.invoice_date) }))}</div></div>
    <div style="text-align:right"><div>${t('Issued')} ${day(cn.issue_date)}</div></div></header>
    <div class="muted">${t('Customer')}</div><div style="font-weight:600;font-size:16px">${esc(to.name)}</div>
    <div style="margin-bottom:24px">${party(to.nui && `${taxIdLabel()} ${to.nui}`, to.vatNumber && `${t('VAT no.')} ${to.vatNumber}`, [to.address, to.city].filter(Boolean).join(', '))}</div>
    <p><b>${t('Reason')}:</b> ${esc(cn.reason)}</p>
    <table><thead><tr><th>${t('Item')}</th><th class="n">${t('Qty')}</th><th class="n">${t('VAT')}</th><th class="n">${t('Total incl. VAT')}</th></tr></thead><tbody>${rows}</tbody></table>
    <table class="tot"><tbody>
      <tr><td>${t('Subtotal excl. VAT')}</td><td class="n">−${money(cn.subtotal)}</td></tr><tr><td>${t('VAT total')}</td><td class="n">−${money(cn.vat_total)}</td></tr>
      <tr class="grand"><td>${t('Total credited')}</td><td class="n">−${money(cn.total)}</td></tr></tbody></table>
  </body></html>`
  return html
}

// How a payment's method is named; 'credit' is the shop's credit, not money received.
const METHOD: Record<string, string> = { transfer: 'Bank transfer', cash: 'Cash', card: 'Card', cheque: 'Cheque', direct_debit: 'Direct debit', other: 'Other', credit: 'Shop credit' }
export const methodName = (m: string | null | undefined) => (m ? t(METHOD[m] || m) : '')
/** "Invoice", "Credit note for INV-…", "Payment · Cash · INV-…", "Paid from shop credit · INV-… · €20.00", "Shop credit paid back · Cash". */
export function statementText(l: Statement['lines'][number]) {
  if (l.kind === 'invoice') return t('Invoice')
  if (l.kind === 'credit_note') return t('Credit note for {code}', { code: l.ref ?? '' })
  if (l.kind === 'credit_applied') return [t('Paid from shop credit'), l.ref ?? '', eur(l.amount ?? 0)].filter(Boolean).join(' · ')
  if (l.kind === 'refund') return [t('Shop credit paid back'), methodName(l.method), l.ref ?? ''].filter(Boolean).join(' · ')
  if (l.kind === 'correction') return [t('Cash entered by mistake, taken back'), l.ref ?? ''].filter(Boolean).join(' · ')
  if (l.kind === 'payment_undone') return l.method === 'credit'
    ? [t('Payment from shop credit undone'), l.ref ?? '', eur(l.amount ?? 0)].filter(Boolean).join(' · ')
    : [t('Payment undone'), methodName(l.method), l.ref ?? ''].filter(Boolean).join(' · ')
  return [t('Payment'), methodName(l.method), l.ref ?? ''].filter(Boolean).join(' · ')
}
/** A running balance: below zero it is what we owe the shop, said in words. */
export const balanceText = (n: number) => (n < -0.004 ? t('{amount} in credit', { amount: eur(-n) }) : eur(n))
/** The closing balance as a sentence when the shop is in credit: "In credit: €20.00". */
export const closingText = (n: number) => (n < -0.004 ? t('In credit: {amount}', { amount: eur(-n) }) : eur(n))

/** The kartela as a printable page. */
export function statementHtml(s: Statement, supplier: string): string {
  const rows = s.lines.map((l) => `<tr><td>${day(l.date)}</td><td>${esc(l.code)}</td><td>${esc(statementText(l))}</td><td class="n">${l.debit ? money(l.debit) : ''}</td><td class="n">${l.credit ? money(l.credit) : ''}</td><td class="n">${esc(balanceText(l.balance))}</td></tr>`).join('')
  const a = s.aging
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(t('Account statement'))} · ${esc(s.business.name)}</title><style>${STYLE}</style></head><body>
    <header><div><div style="font-weight:700;font-size:16px">${esc(supplier)}</div>
      <h1 style="margin-top:20px">${t('Account statement')}</h1><div class="muted">${day(s.from)} – ${day(s.to)}</div></div>
    <div style="text-align:right"><div style="font-weight:600;font-size:16px">${esc(s.business.name)}</div>
      <div class="muted">${esc([s.business.address, s.business.city].filter(Boolean).join(', '))}</div>
      ${s.business.nui ? `<div class="muted">${taxIdLabel()} ${esc(s.business.nui)}</div>` : ''}</div></header>
    <table><thead><tr><th>${t('Date')}</th><th>${t('Document')}</th><th>${t('Description')}</th><th class="n">${t('Debit')}</th><th class="n">${t('Credit')}</th><th class="n">${t('Balance')}</th></tr></thead>
    <tbody><tr><td colspan="5"><b>${t('Opening balance')}</b></td><td class="n"><b>${esc(balanceText(s.opening))}</b></td></tr>${rows}
    <tr><td colspan="3"><b>${t('Closing balance')}</b></td><td class="n">${money(s.totals.debit)}</td><td class="n">${money(s.totals.credit)}</td><td class="n"><b>${esc(closingText(s.closing))}</b></td></tr></tbody></table>
    ${s.closing < -0.004 ? `<p><b>${esc(t('{supplier} owes {shop} {amount}: it is used on the next invoice or paid back.', { supplier, shop: s.business.name, amount: eur(-s.closing) }))}</b></p>` : ''}
    <h3>${t('Unpaid on {date}', { date: day(s.asOf) })}</h3>
    <table class="tot" style="width:100%"><tbody><tr><td>${t('Not yet due')}</td><td>${t('1–30 days')}</td><td>${t('31–60 days')}</td><td>${t('61–90 days')}</td><td>${t('90+ days')}</td></tr>
    <tr><td>${money(a.notDue)}</td><td>${money(a.d1_30)}</td><td>${money(a.d31_60)}</td><td>${money(a.d61_90)}</td><td>${money(a.d90)}</td></tr></tbody></table>
  </body></html>`
}

/** The kartela as spreadsheet rows (downloadCsv). */
export function statementCsv(s: Statement): (string | number)[][] {
  return [
    [t('Date'), t('Document'), t('Description'), t('Debit'), t('Credit'), t('Balance')],
    [s.from, '', t('Opening balance'), '', '', s.opening.toFixed(2)],
    ...s.lines.map((l) => [l.date, l.code, statementText(l), l.debit ? l.debit.toFixed(2) : '', l.credit ? l.credit.toFixed(2) : '', l.balance.toFixed(2)]),
    [s.to, '', s.closing < -0.004 ? `${t('Closing balance')} · ${closingText(s.closing)}` : t('Closing balance'), s.totals.debit.toFixed(2), s.totals.credit.toFixed(2), s.closing.toFixed(2)],
  ]
}

export async function printHtml(html: string, name: string) {
  if (isNative()) return NativePrint.printHtml({ html, name })
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'
  document.body.appendChild(frame)
  const doc = frame.contentDocument!
  doc.open(); doc.write(html); doc.close()
  await new Promise(r => setTimeout(r, 250))      // layout + web font
  // "Save as PDF" names the file after the page title.
  const title = document.title
  document.title = name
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
  saveText(filename, 'text/csv;charset=utf-8', '\uFEFF' + csv)
}

/** Download data as a JSON file (the workspace export, screens/settings.tsx). */
export function downloadJson(filename: string, data: unknown) {
  saveText(filename, 'application/json', JSON.stringify(data, null, 1))
}

// Browser and desktop: a download. Phone app: the share sheet (save to Files or Drive, email it).
function saveText(filename: string, mime: string, text: string) {
  if (isNative()) { NativeFiles.share({ name: filename, mime: mime.split(';')[0], text }).catch(() => {}); return }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type: mime }))
  a.download = filename; a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

/** Magazin's own monthly invoice to a distributor (backend/src/billing.ts), with the bank details to pay it. */
export function subscriptionInvoiceHtml(inv: SubscriptionInvoice, payTo: PayTo): string {
  const rate = Number(inv.vat_rate) || 0
  const net = rate ? inv.amount / (1 + rate / 100) : inv.amount
  const b = inv.buyer
  const party = (...rows: (string | null | undefined)[]) => rows.filter(Boolean).map(r => `<div class="muted">${esc(r)}</div>`).join('')
  return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(inv.number)}</title><style>${STYLE}</style></head><body>
  <header>
    <div><h1>${esc(t('Invoice'))}</h1><div class="muted">${esc(inv.number)}</div></div>
    <div style="text-align:right"><b>${esc(payTo.name || 'Magazin')}</b>${party(payTo.address, payTo.nui && `${taxIdLabel()}: ${payTo.nui}`, payTo.email)}</div>
  </header>
  ${inv.status === 'void' ? `<p class="void">${esc(t('Void'))}${inv.void_reason ? ` · ${esc(inv.void_reason)}` : ''}</p>` : ''}
  <table><tr>
    <td style="border:0;padding-left:0"><h3>${esc(t('Bill to'))}</h3><b>${esc(b.name)}</b>${party(b.address, b.nui && `${taxIdLabel()}: ${b.nui}`, b.email)}</td>
    <td style="border:0" class="n"><h3>&nbsp;</h3>
      <div>${esc(t('Issued'))}: ${day(inv.issued_on)}</div>
      <div>${esc(t('Due'))}: <b>${day(inv.due_on)}</b></div>
      <div><span class="badge">${esc(t(STATUS[inv.status] || inv.status))}</span></div>
    </td>
  </tr></table>
  <h3>${esc(t('Items'))}</h3>
  <table>
    <tr><th>${esc(t('Description'))}</th><th class="n">${esc(t('Period'))}</th><th class="n">${esc(t('Total'))}</th></tr>
    <tr><td>${esc(t('Magazin subscription, one month'))}</td><td class="n">${day(inv.period_from)} – ${day(inv.period_to)}</td><td class="n">${money(inv.amount)}</td></tr>
  </table>
  <table class="tot">
    ${rate ? `<tr><td>${esc(t('Taxable amount'))}</td><td class="n">${money(net)}</td></tr><tr><td>${esc(t('VAT {rate}%', { rate }))}</td><td class="n">${money(inv.amount - net)}</td></tr>` : ''}
    <tr class="grand"><td>${esc(t('Total'))}</td><td class="n">${money(inv.amount)}</td></tr>
  </table>
  <h3>${esc(t('Payment'))}</h3>
  <div>${esc(t('Bank transfer by {date}. Write {code} in the description.', { date: fmtDate(inv.due_on), code: inv.number }))}</div>
  ${payTo.iban ? `<div class="muted">IBAN ${esc(groupIban(payTo.iban))}${payTo.bank ? ` · ${esc(payTo.bank)}` : ''}</div>` : ''}
  ${inv.paid_on ? `<p><b>${esc(t('Paid {date}', { date: fmtDate(inv.paid_on) }))}</b></p>` : ''}
</body></html>`
}

export function printSubscriptionInvoice(inv: SubscriptionInvoice, payTo: PayTo) {
  return printHtml(subscriptionInvoiceHtml(inv, payTo), `${t('Invoice')} ${inv.number}`)
}
