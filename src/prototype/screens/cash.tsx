// screens/cash.tsx — the cash drivers take at the door (backend/src/cash.ts).
// MyCash (Driver → My cash): today's cash payments, the total, Hand over.
// DriverCash (Finance → Driver cash; Owner → Invoices → Driver cash): each
// driver's day, what was expected, the count, the difference; a month's view.

import * as React from 'react'
import api from '../../api.ts'
import type { CashDay, CashPayment } from '../../api.ts'
import { DecimalInput, EmptyState } from './shared.tsx'
import { Icon, Pill } from '../ui.tsx'
import { eur, fmtDate, hm } from '../format.ts'
import { mzApp, toast } from '../runtime.ts'
import { t, tn } from '../../i18n.ts'

// Today on this device's clock (the shop's day), not UTC: cash taken at 00:30 belongs to today.
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const at = (s: string) => hm(s.replace(' ', 'T') + 'Z')

function Status({ d }: { d: CashDay }) {
  if (d.confirmedAt) return d.difference && d.difference < 0
    ? <Pill kind="danger" dot>{t("{amount} short", { amount: eur(-d.difference) })}</Pill>
    : <Pill kind="ok" dot>{t("Counted")}</Pill>
  return d.declaredAt ? <Pill kind="warn" dot>{t("Handed over")}</Pill> : <Pill dot>{t("With the driver")}</Pill>
}

export function MyCash() {
  const [day, setDay] = React.useState(todayIso())
  const [data, setData] = React.useState<{ payments: CashPayment[]; total: number; handover: CashDay | null } | null>(null)
  const [busy, setBusy] = React.useState(false)
  const load = React.useCallback(() => api.myCash(day).then(setData).catch(() => setData({ payments: [], total: 0, handover: null })), [day])
  React.useEffect(() => { load() }, [load])

  const handOver = async () => {
    setBusy(true)
    try { await api.handOverCash(day); toast(t("Cash handed over: {amount}", { amount: eur(data?.total ?? 0) }), { kind: 'ok' }); await load() }
    catch (ex) { toast(t(ex?.message || 'Could not save'), { kind: 'danger' }) }
    setBusy(false)
  }

  const h = data?.handover
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <label className="fselect" style={{ width: 'fit-content' }}><span>{t("Day")}</span>
        <input type="date" value={day} max={todayIso()} onChange={(e) => { setData(null); setDay(e.target.value || todayIso()) }} />
      </label>
      {!data && <div className="fmeta">{t("Loading…")}</div>}
      {data && data.payments.length === 0 && <EmptyState icon="invoice" title={t("No cash this day")} body={t("Cash you take at the door, entered on a stop's Proof tab, adds up here.")} />}
      {data && data.payments.length > 0 && (<>
        <div className="sp-list">
          {data.payments.map((p) => (
            <div key={p.id} className="sp-row">
              <div className="sp-main"><b>{p.business_name}</b><small>{p.order_code || '—'} · {at(p.at)}</small></div>
              <b className="tnum">{eur(p.amount)}</b>
            </div>
          ))}
          <div className="sp-row cash-total"><div className="sp-main"><b>{t("Total to hand over")}</b><small>{tn(data.payments.length, "1 payment", "{n} payments")}</small></div><b className="tnum">{eur(data.total)}</b></div>
        </div>
        {h?.confirmedAt
          ? <div className="hint-box"><Icon name="check" size={14} /><div>{t("Counted by {name}: {amount}", { name: h.confirmedBy || '—', amount: eur(h.counted ?? 0) })}{h.difference && h.difference < 0 ? ` · ${t("{amount} short", { amount: eur(-h.difference) })}` : ''}</div></div>
          : <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
              <button className="btn-accent btn" disabled={busy} onClick={handOver}><Icon name="check" size={13} />{h?.declaredAt ? t("Hand over again") : t("Hand over")}</button>
              {h?.declaredAt && <span className="fmeta">{t("Handed over {amount} at {time}", { amount: eur(h.declared ?? 0), time: at(h.declaredAt) })}</span>}
            </div>}
      </>)}
    </div>
  )
}

const months = (now = new Date()) => Array.from({ length: 13 }, (_, i) => {
  const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
})

/** `canConfirm`: Finance and the owner (fin.payment) count; a manager only looks. */
export function DriverCash({ canConfirm }: { canConfirm: boolean }) {
  const [view, setView] = React.useState<'day' | 'month'>('day')
  const [day, setDay] = React.useState(todayIso())
  const [month, setMonth] = React.useState(months()[0])
  const [rows, setRows] = React.useState<CashDay[] | null>(null)
  const [counts, setCounts] = React.useState<Record<string, string>>({})
  const [notes, setNotes] = React.useState<Record<string, string>>({})
  const [busy, setBusy] = React.useState('')
  const load = React.useCallback(() => api.driverCash(view === 'day' ? { day } : { month }).then(setRows).catch(() => setRows([])), [view, day, month])
  React.useEffect(() => { load() }, [load])
  const key = (d: CashDay) => `${d.driverId}|${d.day}`

  const confirm = async (d: CashDay) => {
    const counted = Number(counts[key(d)] ?? d.total)
    setBusy(key(d))
    try {
      await api.confirmCash(d.driverId, d.day, counted, notes[key(d)])
      toast(t("Cash from {name} counted", { name: d.driverName }), { kind: counted < d.total ? 'warn' : 'ok' })
      await load(); mzApp.current?.reload?.()
    } catch (ex) { toast(t(ex?.message || 'Could not save'), { kind: 'danger' }) }
    setBusy('')
  }

  const short = (rows || []).reduce((s, d) => s + (d.difference && d.difference < 0 ? -d.difference : 0), 0)
  const expected = (rows || []).reduce((s, d) => s + d.total, 0)
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <div className="fseg" role="group" aria-label={t("Period")}>
          <button type="button" aria-pressed={view === 'day'} onClick={() => { setRows(null); setView('day') }}>{t("Day")}</button>
          <button type="button" aria-pressed={view === 'month'} onClick={() => { setRows(null); setView('month') }}>{t("Month")}</button>
        </div>
        {view === 'day'
          ? <label className="fselect"><span>{t("Day")}</span><input type="date" value={day} max={todayIso()} onChange={(e) => { setRows(null); setDay(e.target.value || todayIso()) }} /></label>
          : <label className="fselect"><span>{t("Month")}</span><select value={month} onChange={(e) => { setRows(null); setMonth(e.target.value) }}>{months().map((m) => <option key={m} value={m}>{fmtDate(`${m}-01`).replace(/^1\s+/, '')}</option>)}</select></label>}
      </div>
      {!rows && <div className="fmeta">{t("Loading…")}</div>}
      {rows && rows.length === 0 && <EmptyState icon="truck" title={t("No cash from drivers")} body={t("Cash taken at the door shows here per driver and day, to count when they hand it over.")} />}
      {rows && rows.length > 0 && (<>
        <div className="fmeta">{t("Taken at the door: {amount}", { amount: eur(expected) })}{short > 0 ? ` · ${t("short: {amount}", { amount: eur(short) })}` : ''}</div>
        <div className="sp-list">
          {rows.map((d) => {
            const k = key(d)
            const open = !d.confirmedAt
            const v = counts[k] ?? ''
            return (
              <div key={k} className="sp-row cash-row">
                <div className="sp-main">
                  <b>{d.driverName}</b>
                  <small>{fmtDate(d.day)} · {t("expected {amount}", { amount: eur(open ? d.total : d.expected ?? d.total) })}
                    {d.declaredAt ? ` · ${t("handed over {amount}", { amount: eur(d.declared ?? 0) })}` : ''}
                    {d.confirmedAt ? ` · ${t("counted {amount} by {name}", { amount: eur(d.counted ?? 0), name: d.confirmedBy || '—' })}` : ''}
                    {d.late > 0 ? ` · ${t("{amount} taken after the count", { amount: eur(d.late) })}` : ''}
                    {d.note ? ` · ${d.note}` : ''}</small>
                </div>
                <Status d={d} />
                {open && canConfirm && (
                  <div className="ret-actions">
                    <DecimalInput value={v} onChange={(x) => setCounts((c) => ({ ...c, [k]: x }))} placeholder={String(d.total).replace('.', ',')} aria-label={t("Counted: {name}", { name: d.driverName })} />
                    <input value={notes[k] ?? ''} onChange={(e) => setNotes((n) => ({ ...n, [k]: e.target.value }))} placeholder={t("Note")} aria-label={t("Note: {name}", { name: d.driverName })} className="cash-note" />
                    <button className="btn-accent btn btn-sm" disabled={busy === k || (v !== '' && !(Number(v) >= 0))} onClick={() => confirm(d)}><Icon name="check" size={11} />{t("Confirm")}</button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </>)}
    </div>
  )
}
