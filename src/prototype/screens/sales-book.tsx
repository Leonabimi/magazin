// screens/sales-book.tsx — the VAT books for a month: the VAT to pay (sales
// VAT − purchase VAT) on top, then the sales book (every invoice and credit
// note, backend/src/sales-book.ts) and the purchase book (supplier invoices
// typed in here, backend/src/purchase-book.ts), each with its totals per rate
// and a CSV for the monthly declaration in ATK's EDI or for the accountant.
// Needs fin.vat (owner, finance).

import * as React from 'react'
import api from '../../api.ts'
import type { PurchaseBook, SalesBook } from '../../api.ts'
import { DecimalInput, FormField, Modal } from './shared.tsx'
import { eur, fmtDate } from '../format.ts'
import { downloadCsv } from '../invoice-print.ts'
import { purchaseBookCsv, salesBookCsv } from '../sales-book.ts'
import { toast } from '../runtime.ts'
import { t } from '../../i18n.ts'

/** "YYYY-MM" for this month and the 12 before it, newest first. */
const months = (now = new Date()) => Array.from({ length: 13 }, (_, i) => {
  const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
})

function RateTotals({ rates, totals }: { rates: number[]; totals: SalesBook['totals'] | PurchaseBook['totals'] }) {
  return (
    <div className="od-kv">
      {rates.map(r => (
        <div key={r}><div className="lbl">{t("VAT {rate}%", { rate: r })}</div><div className="val tnum">{eur(totals.rates[String(r)]?.vat ?? 0)} <small>{t("on {amount}", { amount: eur(totals.rates[String(r)]?.net ?? 0) })}</small></div></div>
      ))}
      <div><div className="lbl">{t("Total excl. VAT")}</div><div className="val tnum">{eur(totals.net)}</div></div>
      <div><div className="lbl">{t("Total VAT")}</div><div className="val tnum"><b>{eur(totals.vat)}</b></div></div>
    </div>
  )
}

function AddPurchase({ rates, month, onAdded }: { rates: number[]; month: string; onAdded: () => void }) {
  const today = new Date().toISOString().slice(0, 10)
  const blank = { supplier: '', supplierNui: '', supplierVat: '', number: '', date: today.startsWith(month) ? today : `${month}-01`, nets: {} as Record<string, string> }
  const [f, setF] = React.useState(blank)
  const [busy, setBusy] = React.useState(false)
  const set = (k: string, v: string) => setF(s => ({ ...s, [k]: v }))
  const ok = f.supplier.trim() && f.number.trim() && rates.some(r => Number(f.nets[r]) > 0)
  const save = async () => {
    setBusy(true)
    try {
      await api.addPurchase({ supplier: f.supplier, supplierNui: f.supplierNui, supplierVat: f.supplierVat, number: f.number, date: f.date,
        rates: Object.fromEntries(rates.filter(r => Number(f.nets[r]) > 0).map(r => [String(r), { net: Number(f.nets[r]) }])) })
      toast(t("Purchase invoice added"), { kind: 'ok' })
      setF(blank); onAdded()
    } catch (ex) { toast(t(ex?.message || 'Save failed'), { kind: 'danger' }) }
    setBusy(false)
  }
  return (
    <div className="od-section">
      <h3>{t("Add a supplier invoice")}</h3>
      <div className="od-grid-2">
        <FormField label={t("Supplier")}><input value={f.supplier} onChange={e => set('supplier', e.target.value)} placeholder="Birra Peja SH.A." /></FormField>
        <FormField label={t("Invoice number")}><input value={f.number} onChange={e => set('number', e.target.value)} /></FormField>
        <FormField label="NUI"><input value={f.supplierNui} onChange={e => set('supplierNui', e.target.value)} inputMode="numeric" /></FormField>
        <FormField label={t("VAT number")}><input value={f.supplierVat} onChange={e => set('supplierVat', e.target.value)} inputMode="numeric" /></FormField>
        <FormField label={t("Date")}><input type="date" value={f.date} onChange={e => set('date', e.target.value)} /></FormField>
        {rates.map(r => (
          <FormField key={r} label={t("Taxable {rate}%", { rate: r })}>
            <DecimalInput value={f.nets[r] ?? ''} onChange={v => setF(s => ({ ...s, nets: { ...s.nets, [r]: v } }))} placeholder="0" />
          </FormField>
        ))}
      </div>
      <div className="fmeta">{t("The VAT is worked out from each taxable amount.")}</div>
      <button className="btn-accent btn" style={{ alignSelf: 'flex-start', marginTop: 8 }} disabled={!ok || busy} onClick={save}>{t("Add to the purchase book")}</button>
    </div>
  )
}

export function SalesBookDialog({ onClose }: { onClose: () => void }) {
  const list = months()
  const [month, setMonth] = React.useState(list[1])   // last month: what gets declared
  const [tab, setTab] = React.useState<'sales' | 'purchases'>('sales')
  const [book, setBook] = React.useState<SalesBook | null>(null)
  const [buys, setBuys] = React.useState<PurchaseBook | null>(null)
  const [error, setError] = React.useState('')
  const [n, setN] = React.useState(0)
  React.useEffect(() => {
    let live = true
    Promise.all([api.salesBook(month), api.purchaseBook(month)])
      .then(([s, p]) => { if (live) { setBook(s); setBuys(p) } })
      .catch(ex => { if (live) setError(t(ex?.message || 'error')) })
    return () => { live = false }
  }, [month, n])
  const reload = () => setN(x => x + 1)
  const label = (m: string) => fmtDate(`${m}-01`).replace(/^1\s+/, '')
  const payable = book && buys ? Math.round((book.totals.vat - buys.totals.vat) * 100) / 100 : null
  const remove = async (id: string) => {
    try { await api.deletePurchase(id); reload() } catch (ex) { toast(t(ex?.message || 'Delete failed'), { kind: 'danger' }) }
  }

  return (
    <Modal onClose={onClose} title={t("VAT books")} sub={t("The sales and purchase books of a month and the VAT to pay: what the monthly VAT declaration needs.")}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <label className="fselect"><span>{t("Month")}</span>
            <select value={month} onChange={e => { setMonth(e.target.value); setBook(null); setBuys(null); setError('') }}>{list.map(m => <option key={m} value={m}>{label(m)}</option>)}</select>
          </label>
          <div className="fseg" role="group" aria-label={t("Book")}>
            <button type="button" aria-pressed={tab === 'sales'} onClick={() => setTab('sales')}>{t("Sales")}</button>
            <button type="button" aria-pressed={tab === 'purchases'} onClick={() => setTab('purchases')}>{t("Purchases")}</button>
          </div>
        </div>
        {error && <div className="fmeta" role="alert">{error}</div>}
        {(!book || !buys) && !error && <div className="fmeta">{t("Loading…")}</div>}
        {payable != null && (
          <div className="od-kv">
            <div><div className="lbl">{t("VAT on sales")}</div><div className="val tnum">{eur(book!.totals.vat)}</div></div>
            <div><div className="lbl">{t("VAT on purchases")}</div><div className="val tnum">{eur(buys!.totals.vat)}</div></div>
            <div><div className="lbl">{payable >= 0 ? t("VAT to pay") : t("VAT to reclaim")}</div><div className="val tnum"><b>{eur(Math.abs(payable))}</b></div></div>
          </div>
        )}
        {tab === 'sales' && book && <>
          <div className="fmeta">{t("{n} invoices and {c} credit notes, {from} – {to}", { n: book.totals.invoices, c: book.totals.creditNotes, from: fmtDate(book.from), to: fmtDate(book.to) })}</div>
          <RateTotals rates={book.rates} totals={book.totals} />
          <div className="fmeta">{t("Credit notes count negative. ATK's EDI has its own import format: copy these columns into it, or give the file to your accountant.")}</div>
        </>}
        {tab === 'purchases' && buys && <>
          <div className="fmeta">{t("{n} supplier invoices, {from} – {to}", { n: buys.totals.invoices, from: fmtDate(buys.from), to: fmtDate(buys.to) })}</div>
          {buys.rows.length > 0 && <>
            <RateTotals rates={buys.rates} totals={buys.totals} />
            <div className="od-section">
              {buys.rows.map(r => (
                <div key={r.id} className="fmeta" style={{ display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
                  <span>{fmtDate(r.date)} · <b>{r.supplier}</b> · {r.number}</span>
                  <span className="tnum">{eur(r.total)} <button type="button" className="linkbtn" onClick={() => remove(r.id)} aria-label={t("Remove {name}", { name: r.number })}>{t("Remove")}</button></span>
                </div>
              ))}
            </div>
          </>}
          <AddPurchase rates={buys.rates} month={month} onAdded={reload} />
        </>}
      </div>
      <div className="modal-foot">
        <button className="btn" onClick={onClose}>{t("Close")}</button>
        {tab === 'sales'
          ? <button className="btn-accent btn" disabled={!book || !book.rows.length} onClick={() => book && downloadCsv(`sales-book-${month}.csv`, salesBookCsv(book))}>{t("Download CSV")}</button>
          : <button className="btn-accent btn" disabled={!buys || !buys.rows.length} onClick={() => buys && downloadCsv(`purchase-book-${month}.csv`, purchaseBookCsv(buys))}>{t("Download CSV")}</button>}
      </div>
    </Modal>
  )
}
