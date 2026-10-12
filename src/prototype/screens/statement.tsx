// screens/statement.tsx — a shop's account statement, the kartela
// (backend/src/statement.ts): opening balance, every invoice, credit note and
// payment with the running balance, the closing balance and what is unpaid by
// age; print / PDF, CSV and email. Staff open it from Businesses (and Finance's
// receivables), a shop from its Account. A balance below zero is the shop's
// credit (money we owe it), said in words; shop credit used on an invoice is a
// line for the record that leaves the balance as it was.

import * as React from 'react'
import api from '../../api.ts'
import type { Statement } from '../../api.ts'
import { FormField, Modal } from './shared.tsx'
import { Icon } from '../ui.tsx'
import { eur, fmtDate } from '../format.ts'
import { toast } from '../runtime.ts'
import { balanceText, closingText, downloadCsv, printHtml, statementCsv, statementHtml, statementText } from '../invoice-print.ts'
import { t } from '../../i18n.ts'

// A local date (not UTC), as the server's statement reads it.
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function StatementDialog({ biz, supplier, email, onClose }: {
  biz: { id: string; name: string }
  /** The supplier's name, printed at the top. */
  supplier: string
  /** The shop's email, for "Email"; staff only. */
  email?: string | null
  onClose: () => void
}) {
  const now = new Date()
  const [from, setFrom] = React.useState(`${now.getFullYear()}-01-01`)
  const [to, setTo] = React.useState(iso(now))
  const [s, setS] = React.useState<Statement | null>(null)
  const [err, setErr] = React.useState('')
  React.useEffect(() => {
    let live = true
    if (!from || !to || from > to) return
    api.statement(biz.id, from, to).then((r) => { if (live) { setS(r); setErr('') } }).catch((ex) => { if (live) setErr(t(ex?.message || 'Could not load')) })
    return () => { live = false }
  }, [biz.id, from, to])

  const file = `kartela-${biz.name.replace(/[^\p{L}\p{N}]+/gu, '-')}-${from}-${to}`
  const print = () => s && printHtml(statementHtml(s, supplier), file).catch((ex) => toast(t(ex?.message || 'Could not print'), { kind: 'danger' }))
  const mail = s && email
    ? `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(t("Account statement {from} – {to}", { from: fmtDate(from), to: fmtDate(to) }))}&body=${encodeURIComponent(s.closing < -0.004 ? t("In credit on {date}: {amount}", { date: fmtDate(to), amount: eur(-s.closing) }) : t("Balance on {date}: {amount}", { date: fmtDate(to), amount: eur(s.closing) }))}`
    : null
  const a = s?.aging

  return (
    <Modal onClose={onClose} title={t("Account statement · {name}", { name: biz.name })} sub={t("Every invoice, credit note and payment, with the balance after each.")}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div className="od-grid-2" style={{ alignItems: 'end' }}>
          <FormField label={t("From")}><input type="date" value={from} max={to} onChange={(e) => { setS(null); setFrom(e.target.value) }} /></FormField>
          <FormField label={t("To")}><input type="date" value={to} min={from} onChange={(e) => { setS(null); setTo(e.target.value) }} /></FormField>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button className="btn" disabled={!s} onClick={print}><Icon name="download" size={13} />{t("Print / PDF")}</button>
          <button className="btn" disabled={!s} onClick={() => s && downloadCsv(`${file}.csv`, statementCsv(s))}><Icon name="download" size={13} />{t("Export CSV")}</button>
          {mail && <a className="btn" href={mail}><Icon name="msg" size={13} />{t("Email")}</a>}
        </div>
        {err && <div className="fmeta" role="alert">{err}</div>}
        {!s && !err && <div className="fmeta">{t("Loading…")}</div>}
        {s && (<>
          <div className="od-kv">
            <div><div className="lbl">{t("Opening balance")}</div><div className="val tnum">{balanceText(s.opening)}</div></div>
            <div><div className="lbl">{t("Debit")}</div><div className="val tnum">{eur(s.totals.debit)}</div></div>
            <div><div className="lbl">{t("Credit")}</div><div className="val tnum">{eur(s.totals.credit)}</div></div>
            <div><div className="lbl">{t("Closing balance")}</div><div className={`val tnum${s.closing < -0.004 ? ' is-credit' : ''}`}><b>{closingText(s.closing)}</b></div></div>
          </div>
          {s.closing < -0.004 && <div className="hint-box"><Icon name="invoice" size={14} /><div>{t("{name} is in credit: it is used on the next invoice or paid back.", { name: biz.name })}</div></div>}
          <div className="stmt-cards only-phone">
            {s.lines.length === 0 && <div className="fmeta">{t("Nothing in this period.")}</div>}
            {s.lines.map((l, i) => (
              <div key={i} className="stmt-card">
                <div className="stmt-card-main">
                  <b>{statementText(l)}</b>
                  <small>{fmtDate(l.date, { year: false })}{l.code ? <> · <span className="mono">{l.code}</span></> : null}</small>
                </div>
                <div className="stmt-card-amt tnum">
                  {l.kind === 'credit_applied'
                    ? <span className="is-info">{eur(l.amount ?? 0)}</span>
                    : <span className={l.debit ? '' : 'is-credit'}>{l.debit ? `+${eur(l.debit)}` : `−${eur(l.credit)}`}</span>}
                  <small>{balanceText(l.balance)}</small>
                </div>
              </div>
            ))}
          </div>
          <div className="tbl-scroll only-wide"><table className="emp-table stmt-table">
            <thead><tr><th>{t("Date")}</th><th>{t("Document")}</th><th>{t("Description")}</th><th className="num">{t("Debit")}</th><th className="num">{t("Credit")}</th><th className="num">{t("Balance")}</th></tr></thead>
            <tbody>
              {s.lines.length === 0 && <tr><td colSpan={6} className="fmeta">{t("Nothing in this period.")}</td></tr>}
              {s.lines.map((l, i) => (
                <tr key={i}>
                  <td>{fmtDate(l.date)}</td>
                  <td className="mono">{l.code || '—'}</td>
                  <td>{statementText(l)}</td>
                  <td className="num">{l.debit ? eur(l.debit) : ''}</td>
                  <td className="num">{l.credit ? eur(l.credit) : ''}</td>
                  <td className="num"><b>{balanceText(l.balance)}</b></td>
                </tr>
              ))}
            </tbody>
          </table></div>
          {a && (
            <div className="od-section">
              <h3>{t("Unpaid on {date}", { date: fmtDate(s.asOf) })}</h3>
              <div className="od-kv">
                <div><div className="lbl">{t("Not yet due")}</div><div className="val tnum">{eur(a.notDue)}</div></div>
                <div><div className="lbl">{t("1–30 days")}</div><div className="val tnum">{eur(a.d1_30)}</div></div>
                <div><div className="lbl">{t("31–60 days")}</div><div className="val tnum">{eur(a.d31_60)}</div></div>
                <div><div className="lbl">{t("61–90 days")}</div><div className="val tnum">{eur(a.d61_90)}</div></div>
                <div><div className="lbl">{t("90+ days")}</div><div className="val tnum">{eur(a.d90)}</div></div>
              </div>
            </div>
          )}
        </>)}
      </div>
    </Modal>
  )
}
