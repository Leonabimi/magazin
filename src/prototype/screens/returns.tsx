// screens/returns.tsx — goods shops gave back at delivery (backend/src/returns.ts).
// "To check": the warehouse counts what came back on the truck; refused or wrong
// goods then go back into stock (inv.receive: owner, manager, warehouse).
// "Report": a month's returns by reason, product, shop and driver, and what was lost.

import * as React from 'react'
import api from '../../api.ts'
import { EmptyState, PageHead } from './shared.tsx'
import { Icon, Pill } from '../ui.tsx'
import { eur, eur0, fmtDate, hm } from '../format.ts'
import { mzApp, toast } from '../runtime.ts'
import { reasonLabel, summarize } from '../returns.ts'
import type { ReturnRecord } from '../returns.ts'
import { t, tn } from '../../i18n.ts'

/** "YYYY-MM" for this month and the 12 before it, newest first. */
const months = (now = new Date()) => Array.from({ length: 13 }, (_, i) => {
  const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
})
const monthLabel = (m: string) => fmtDate(`${m}-01`).replace(/^1\s+/, '')
const when = (at: string) => `${fmtDate(at.slice(0, 10))} ${hm(at.replace(' ', 'T') + 'Z')}`

function ReasonPill({ r }: { r: ReturnRecord }) {
  return <Pill kind={r.restock ? 'accent' : 'danger'}>{t(reasonLabel(r.reason))}</Pill>
}

/** `embedded` drops the page header (the staff portal has its own). */
export function ReturnsScreen({ canCheck, embedded = false }: { canCheck: boolean; embedded?: boolean }) {
  const [tab, setTab] = React.useState<'check' | 'report'>(canCheck ? 'check' : 'report')
  const head = embedded ? null : <PageHead title={t("Returns")} sub={t("Goods shops gave back at delivery: checked by the warehouse, credited on the invoice")} />
  return (<>
    {head}
    <div className={embedded ? '' : 'page-body'} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="seg seg-pill" style={{ width: 'fit-content' }}>
        {canCheck && <button aria-pressed={tab === 'check'} onClick={() => setTab('check')}>{t("To check")}</button>}
        <button aria-pressed={tab === 'report'} onClick={() => setTab('report')}>{t("Report")}</button>
      </div>
      {tab === 'check' ? <ToCheck /> : <Report />}
    </div>
  </>)
}

function ToCheck() {
  const [rows, setRows] = React.useState<ReturnRecord[] | null>(null)
  const [counts, setCounts] = React.useState<Record<string, string>>({})
  const [busy, setBusy] = React.useState('')
  const load = React.useCallback(() => api.returns({ open: true }).then(setRows).catch(() => setRows([])), [])
  React.useEffect(() => { load() }, [load])

  const check = async (r: ReturnRecord) => {
    const raw = counts[r.id]
    const qty = raw == null || raw === '' ? r.qty : Math.round(Number(raw))
    setBusy(r.id)
    try {
      await api.receiveReturn(r.id, qty)
      toast(r.restock && qty > 0 ? t("{n} × {name} back in stock", { n: qty, name: r.name }) : t("Return checked: {name}", { name: r.name }), { kind: 'ok' })
      await load(); mzApp.current?.reload?.()
    } catch (ex) { toast(t(ex?.message || 'Save failed'), { kind: 'danger' }) }
    setBusy('')
  }

  if (!rows) return <div className="fmeta">{t("Loading…")}</div>
  if (!rows.length) return <EmptyState icon="check" title={t("Nothing to check")} body={t("When a driver brings goods back from a delivery, they wait here until you count them.")} />
  return (
    <div className="ret-list">
      <div className="fmeta">{t("Count what came back on the truck. Refused or wrong goods go back into stock; damaged or expired ones are written off.")}</div>
      {rows.map((r) => {
        const v = counts[r.id] ?? ''
        const n = v === '' ? r.qty : Number(v)
        const bad = !Number.isInteger(n) || n < 0 || n > r.qty
        return (
          <div key={r.id} className="ret-row">
            <div className="ret-main">
              <b>{r.qty} × {r.name}</b>
              <small>{r.order_code} · {r.business_name} · {r.recorded_by_name || '—'} · {when(r.recorded_at)}</small>
            </div>
            <ReasonPill r={r} />
            <div className="ret-actions">
              <input type="number" inputMode="numeric" min="0" max={r.qty} step="1" value={v} placeholder={String(r.qty)} aria-invalid={bad || undefined}
                onChange={(e) => setCounts((c) => ({ ...c, [r.id]: e.target.value }))} aria-label={t("Counted: {name}", { name: r.name })} />
              <button className="btn-accent btn btn-sm" disabled={bad || busy === r.id} onClick={() => check(r)}>
                <Icon name="check" size={11} />{r.restock ? t("Back to stock") : t("Write off")}
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

/** One ranking in the report: name, units, value. */
function Top({ title, items }: { title: string; items: { key: string; qty: number; value: number }[] }) {
  return (
    <div className="od-section">
      <h3>{title}</h3>
      {items.length ? items.map((g) => (
        <div key={g.key} className="ret-top"><span>{g.key}</span><span className="tnum">{g.qty} · <b>{eur(g.value)}</b></span></div>
      )) : <div className="fmeta">—</div>}
    </div>
  )
}

function Report() {
  const list = months()
  const [month, setMonth] = React.useState(list[0])
  const [rows, setRows] = React.useState<ReturnRecord[] | null>(null)
  React.useEffect(() => {
    let live = true
    api.returns({ month }).then((r) => { if (live) setRows(r) }).catch(() => { if (live) setRows([]) })
    return () => { live = false }
  }, [month])
  const s = rows ? summarize(rows) : null

  return (<>
    <label className="fselect" style={{ width: 'fit-content' }}><span>{t("Month")}</span>
      <select value={month} onChange={(e) => { setRows(null); setMonth(e.target.value) }}>{list.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</select>
    </label>
    {!s && <div className="fmeta">{t("Loading…")}</div>}
    {s && rows && (<>
      <div className="kpi-grid">
        <div className="kpi"><div className="kpi-lbl">{t("Returned")}</div><div className="kpi-val tnum">{eur0(s.value)}</div><div className="kpi-foot">{tn(s.qty, "1 item", "{n} items")}</div><div className="kpi-ic"><Icon name="return" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">{t("Lost")}</div><div className={`kpi-val tnum${s.lost > 0 ? ' is-bad' : ''}`}>{eur0(s.lost)}</div><div className="kpi-foot">{t("damaged or expired")}</div><div className="kpi-ic"><Icon name="alert" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">{t("Missing")}</div><div className={`kpi-val tnum${s.missing > 0 ? ' is-bad' : ''}`}>{s.missing}</div><div className="kpi-foot">{t("recorded but not on the truck")}</div><div className="kpi-ic"><Icon name="truck" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">{t("To check")}</div><div className="kpi-val tnum">{s.waiting}</div><div className="kpi-foot">{t("waiting for the warehouse")}</div><div className="kpi-ic"><Icon name="clock" size={20} /></div></div>
      </div>
      {rows.length === 0 ? (
        <EmptyState icon="return" title={t("No returns in {month}", { month: monthLabel(month) })} body={t("Drivers record what shops give back on the delivery's Proof tab.")} />
      ) : (<>
        <div className="ret-grid">
          <div className="od-section">
            <h3>{t("By reason")}</h3>
            {s.byReason.map((g) => <div key={g.id} className="ret-top"><span>{t(g.label)}</span><span className="tnum">{g.qty} · <b>{eur(g.value)}</b></span></div>)}
          </div>
          <Top title={t("Products")} items={s.byProduct} />
          <Top title={t("Shops")} items={s.byShop} />
          <Top title={t("Drivers")} items={s.byDriver} />
        </div>
        <div className="tbl-scroll"><table className="emp-table">
          <thead><tr><th>{t("Date")}</th><th>{t("Order")}</th><th>{t("Customer")}</th><th>{t("Product")}</th><th className="num">{t("Qty")}</th><th>{t("Reason")}</th><th className="num">{t("Value")}</th><th>{t("Credit note")}</th><th>{t("Checked")}</th></tr></thead>
          <tbody>{rows.map((r) => (
            <tr key={r.id}>
              <td>{fmtDate(r.recorded_at.slice(0, 10))}</td>
              <td className="mono">{r.order_code}</td>
              <td>{r.business_name}</td>
              <td>{r.name}</td>
              <td className="num">{r.qty}</td>
              <td><ReasonPill r={r} /></td>
              <td className="num">{eur(r.value)}</td>
              <td className="mono">{r.credit_note_code || '—'}</td>
              <td>{r.received_at ? (r.received_qty === r.qty ? t("Yes") : t("{n} missing", { n: r.qty - (r.received_qty ?? 0) })) : <Pill kind="warn">{t("Waiting")}</Pill>}</td>
            </tr>
          ))}</tbody>
        </table></div>
      </>)}
    </>)}
  </>)
}
