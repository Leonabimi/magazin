// screens/sales-book.tsx — the sales book (libri i shitjeve) for a month:
// the totals per VAT rate on screen, and every invoice and credit note as a
// CSV for the monthly VAT declaration in ATK's EDI or for the accountant
// (backend/src/sales-book.ts). Needs fin.vat (owner, finance).

import * as React from 'react'
import api from '../../api.ts'
import type { SalesBook } from '../../api.ts'
import { Modal } from './shared.tsx'
import { eur, fmtDate } from '../format.ts'
import { downloadCsv } from '../invoice-print.ts'
import { salesBookCsv } from '../sales-book.ts'
import { t } from '../../i18n.ts'

/** "YYYY-MM" for this month and the 12 before it, newest first. */
const months = (now = new Date()) => Array.from({ length: 13 }, (_, i) => {
  const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
})

export function SalesBookDialog({ onClose }: { onClose: () => void }) {
  const list = months()
  const [month, setMonth] = React.useState(list[1])   // last month: what gets declared
  const [book, setBook] = React.useState<SalesBook | null>(null)
  const [error, setError] = React.useState('')
  React.useEffect(() => {
    let live = true
    api.salesBook(month).then(b => { if (live) setBook(b) }).catch(ex => { if (live) setError(t(ex?.message || 'error')) })
    return () => { live = false }
  }, [month])
  const label = (m: string) => fmtDate(`${m}-01`).replace(/^1\s+/, '')

  return (
    <Modal onClose={onClose} title={t("Sales book")} sub={t("Every invoice and credit note of the month, with the taxable amount and VAT per rate: what the monthly VAT declaration needs.")}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <label className="fselect" style={{ alignSelf: 'flex-start' }}><span>{t("Month")}</span>
          <select value={month} onChange={e => { setMonth(e.target.value); setBook(null); setError('') }}>{list.map(m => <option key={m} value={m}>{label(m)}</option>)}</select>
        </label>
        {error && <div className="fmeta" role="alert">{error}</div>}
        {!book && !error && <div className="fmeta">{t("Loading…")}</div>}
        {book && <>
          <div className="fmeta">{t("{n} invoices and {c} credit notes, {from} – {to}", { n: book.totals.invoices, c: book.totals.creditNotes, from: fmtDate(book.from), to: fmtDate(book.to) })}</div>
          <div className="od-kv">
            {book.rates.map(r => (
              <div key={r}><div className="lbl">{t("VAT {rate}%", { rate: r })}</div><div className="val tnum">{eur(book.totals.rates[String(r)]?.vat ?? 0)} <small>{t("on {amount}", { amount: eur(book.totals.rates[String(r)]?.net ?? 0) })}</small></div></div>
            ))}
            <div><div className="lbl">{t("Total excl. VAT")}</div><div className="val tnum">{eur(book.totals.net)}</div></div>
            <div><div className="lbl">{t("Total VAT")}</div><div className="val tnum"><b>{eur(book.totals.vat)}</b></div></div>
          </div>
          <div className="fmeta">{t("Credit notes count negative. ATK's EDI has its own import format: copy these columns into it, or give the file to your accountant.")}</div>
        </>}
      </div>
      <div className="modal-foot">
        <button className="btn" onClick={onClose}>{t("Close")}</button>
        <button className="btn-accent btn" disabled={!book || !book.rows.length} onClick={() => book && downloadCsv(`sales-book-${month}.csv`, salesBookCsv(book))}>{t("Download CSV")}</button>
      </div>
    </Modal>
  )
}
