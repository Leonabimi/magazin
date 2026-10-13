// screens/shop-credit.tsx — a shop's credit: money we owe it (backend/src/shop-credit.ts),
// from goods it returned after paying, a paid invoice cancelled, or cash above
// what was due. ShopCreditDialog (Owner → Businesses, Finance → Receivables):
// what it has, its history and, with fin.payment, "Use on an invoice",
// "Refund", and "Correct" on cash a driver entered by mistake (more than they
// took). ShopsInCredit (Finance → Receivables): the shops we owe.
// ShopCreditPanel (the shop's Account): its own credit and history.

import * as React from 'react'
import api from '../../api.ts'
import type { ShopCredit, ShopCreditMovement } from '../../api.ts'
import { DecimalInput, FormField, Modal } from './shared.tsx'
import { Icon } from '../ui.tsx'
import { eur, fmtDate } from '../format.ts'
import { mzApp, toast } from '../runtime.ts'
import { methodName } from '../invoice-print.ts'
import { t } from '../../i18n.ts'

/** The owner, or staff with fin.payment, may use the credit or pay it back. */
function canMoveCredit() {
  const u = mzApp.current?.user
  return u?.type === 'owner' || (Array.isArray(u?.permissions) && (u.permissions as string[]).includes('fin.payment'))
}

/** What one movement was, in words. */
function movementText(m: ShopCreditMovement) {
  const parts = m.kind === 'return' ? [t('Goods returned after they were paid'), m.credit_note_code, m.invoice_code]
    : m.kind === 'cancel' ? [t('Paid invoice cancelled'), m.invoice_code]
    : m.kind === 'overpaid' ? [t('Cash above what was due'), m.order_code]
    : m.kind === 'applied' ? [t('Used on an invoice'), m.invoice_code]
    : m.kind === 'correction' ? [t('Cash entered by mistake, taken back'), m.order_code]
    : m.kind === 'unapplied' ? [t('Given back: payment undone'), m.invoice_code]
    : [t('Paid back'), methodName(m.method), m.reference]
  return parts.filter(Boolean).join(' · ')
}

/** onCorrect (Finance): a "Correct" button on door cash that a correction can still take back. */
export function CreditHistory({ movements, onCorrect }: { movements: ShopCreditMovement[]; onCorrect?: (m: ShopCreditMovement) => void }) {
  if (!movements.length) return <div className="fmeta">{t("No shop credit yet.")}</div>
  return (
    <div className="sp-list">
      {movements.map((m) => (
        <div key={m.id} className="sp-row">
          <div className="sp-main"><b>{movementText(m)}</b><small>{fmtDate(m.on)}{m.by_name ? ` · ${m.by_name}` : ''}{m.note ? ` · ${m.note}` : ''}</small></div>
          <b className={`tnum sc-amt${m.amount > 0 ? ' is-in' : ''}`}>{m.amount > 0 ? `+${eur(m.amount)}` : `−${eur(-m.amount)}`}</b>
          {onCorrect && m.kind === 'overpaid' && (m.correctable ?? 0) > 0.004 && (
            <button type="button" className="btn btn-sm" onClick={() => onCorrect(m)}>{t("Correct")}</button>
          )}
        </div>
      ))}
    </div>
  )
}

/** Staff: one shop's credit, its history, and (fin.payment) use it or pay it back. */
export function ShopCreditDialog({ biz, onClose, onChanged }: { biz: { id: string; name: string }; onClose: () => void; onChanged?: () => void }) {
  const [data, setData] = React.useState<ShopCredit | null>(null)
  const [err, setErr] = React.useState('')
  const [mode, setMode] = React.useState<'' | 'use' | 'refund'>('')
  const [correcting, setCorrecting] = React.useState<ShopCreditMovement | null>(null)
  const load = React.useCallback(() => api.shopCredit(biz.id).then((d) => { setData(d); setErr('') }).catch((ex) => setErr(t(ex?.message || 'Could not load'))), [biz.id])
  React.useEffect(() => { load() }, [load])
  const can = canMoveCredit()
  const done = async () => { setMode(''); setCorrecting(null); await load(); onChanged?.(); mzApp.current?.reload?.() }

  return (
    <Modal onClose={onClose} title={t("Shop credit · {name}", { name: biz.name })} sub={t("Money you owe this shop: goods it returned after paying, a paid invoice cancelled, or cash above what was due.")}>
      {err && <div className="fmeta" role="alert">{err}</div>}
      {!data && !err && <div className="fmeta">{t("Loading…")}</div>}
      {data && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div className="sc-total"><span>{t("Available")}</span><b className="tnum">{eur(data.available)}</b></div>
          {can && data.available > 0.004 && (
            <div className="fseg" role="group" aria-label={t("Use the credit")}>
              <button type="button" aria-pressed={mode === 'use'} onClick={() => setMode(mode === 'use' ? '' : 'use')}><Icon name="invoice" size={12} />{t("Use on an invoice")}</button>
              <button type="button" aria-pressed={mode === 'refund'} onClick={() => setMode(mode === 'refund' ? '' : 'refund')}><Icon name="return" size={12} />{t("Refund")}</button>
            </div>
          )}
          {mode === 'use' && data && <UseCredit biz={biz} available={data.available} onDone={done} />}
          {mode === 'refund' && data && <RefundCredit biz={biz} available={data.available} onDone={done} />}
          {correcting && <CorrectCredit key={correcting.id} biz={biz} movement={correcting} available={data.available} onDone={done} onCancel={() => setCorrecting(null)} />}
          <div className="od-section"><h3>{t("History")}</h3><CreditHistory movements={data.movements} onCorrect={can && data.available > 0.004 ? (m) => { setMode(''); setCorrecting(m) } : undefined} /></div>
        </div>
      )}
    </Modal>
  )
}

interface OpenInvoice { id: string; code: string; due: number }

function UseCredit({ biz, available, onDone }: { biz: { id: string; name: string }; available: number; onDone: () => Promise<void> }) {
  const [invoices, setInvoices] = React.useState<OpenInvoice[] | null>(null)
  const [invId, setInvId] = React.useState('')
  const [amount, setAmount] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  React.useEffect(() => {
    let alive = true
    api.invoices().then((rows: { id: string; code: string; business_id: string; status: string; balance: number }[]) => {
      if (!alive) return
      const open = rows.filter((i) => i.business_id === biz.id && i.status === 'open' && Number(i.balance) > 0.004).map((i) => ({ id: i.id, code: i.code, due: Number(i.balance) }))
      setInvoices(open)
      if (open[0]) { setInvId(open[0].id); setAmount(Math.min(available, open[0].due).toFixed(2)) }
    }).catch(() => { if (alive) setInvoices([]) })
    return () => { alive = false }
  }, [biz.id, available])
  const inv = invoices?.find((i) => i.id === invId)
  const max = inv ? Math.min(available, inv.due) : 0
  const amt = Number(amount)
  const ok = !!inv && amt > 0 && amt <= max + 0.001
  const submit = async () => {
    if (!inv) return
    setBusy(true)
    try {
      await api.payInvoice(inv.id, amt, 'credit')
      toast(t("{amount} of shop credit used on {code}", { amount: eur(amt), code: inv.code }), { kind: 'ok' })
      await onDone()
    } catch (ex) { toast(t(ex?.message || 'Payment failed'), { kind: 'danger' }) }
    setBusy(false)
  }
  if (!invoices) return <div className="fmeta">{t("Loading invoices…")}</div>
  if (!invoices.length) return <div className="fmeta">{t("{name} has no unpaid invoice to use it on.", { name: biz.name })}</div>
  return (
    <div className="sc-form">
      <div className="od-grid-2">
        <FormField label={t("Invoice")}>
          <select value={invId} onChange={(e) => { setInvId(e.target.value); const n = invoices.find((i) => i.id === e.target.value); if (n) setAmount(Math.min(available, n.due).toFixed(2)) }}>
            {invoices.map((i) => <option key={i.id} value={i.id}>{i.code} · {t("due {amount}", { amount: eur(i.due) })}</option>)}
          </select>
        </FormField>
        <FormField label={t("Amount (€)")}><DecimalInput value={amount} onChange={setAmount} aria-label={t("Credit to use")} /></FormField>
      </div>
      <div className="modal-foot">
        <span className="sc-hint">{t("Up to {amount}", { amount: eur(max) })}</span>
        <button className="btn-accent btn" disabled={!ok || busy} onClick={submit}><Icon name="check" size={13} />{t("Use credit")}</button>
      </div>
    </div>
  )
}

function RefundCredit({ biz, available, onDone }: { biz: { id: string; name: string }; available: number; onDone: () => Promise<void> }) {
  const [amount, setAmount] = React.useState(available.toFixed(2))
  const [method, setMethod] = React.useState<'cash' | 'transfer'>('transfer')
  const [reference, setReference] = React.useState('')
  const [note, setNote] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const amt = Number(amount)
  const ok = amt > 0 && amt <= available + 0.001
  const submit = async () => {
    setBusy(true)
    try {
      await api.refundCredit(biz.id, { amount: amt, method, reference, note })
      toast(t("{amount} paid back to {name}", { amount: eur(amt), name: biz.name }), { kind: 'ok' })
      await onDone()
    } catch (ex) { toast(t(ex?.message || 'Could not save'), { kind: 'danger' }) }
    setBusy(false)
  }
  return (
    <div className="sc-form">
      <div className="od-grid-2">
        <FormField label={t("Amount (€)")}><DecimalInput value={amount} onChange={setAmount} aria-label={t("Amount to pay back")} /></FormField>
        <FormField label={t("Method")}>
          <select value={method} onChange={(e) => setMethod(e.target.value === 'cash' ? 'cash' : 'transfer')}>
            <option value="transfer">{t("Bank transfer")}</option>
            <option value="cash">{t("Cash")}</option>
          </select>
        </FormField>
      </div>
      <div className="od-grid-2">
        <FormField label={t("Reference (optional)")}><input value={reference} onChange={(e) => setReference(e.target.value)} placeholder={t("Bank ref, cheque no…")} /></FormField>
        <FormField label={t("Note (optional)")}><input value={note} onChange={(e) => setNote(e.target.value)} /></FormField>
      </div>
      <div className="modal-foot">
        <span className="sc-hint">{t("Up to {amount}", { amount: eur(available) })}</span>
        <button className="btn-accent btn" disabled={!ok || busy} onClick={submit}><Icon name="check" size={13} />{t("Pay back")}</button>
      </div>
    </div>
  )
}

/**
 * The driver typed more cash than they took: take back up to what is left of
 * that door cash (and what the shop still has), with the reason. The driver's
 * cash for that day drops with it.
 */
function CorrectCredit({ biz, movement, available, onDone, onCancel }: { biz: { id: string; name: string }; movement: ShopCreditMovement; available: number; onDone: () => Promise<void>; onCancel: () => void }) {
  const max = Math.min(movement.correctable ?? 0, available)
  const [amount, setAmount] = React.useState(max.toFixed(2))
  const [note, setNote] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const amt = Number(amount)
  const ok = amt > 0 && amt <= max + 0.001 && note.trim().length >= 3
  const submit = async () => {
    setBusy(true)
    try {
      await api.correctCredit(biz.id, { creditId: movement.id, amount: amt, note: note.trim() })
      toast(t("{amount} taken back from {name}'s credit", { amount: eur(amt), name: biz.name }), { kind: 'ok' })
      await onDone()
    } catch (ex) { toast(t(ex?.message || 'Could not save'), { kind: 'danger' }) }
    setBusy(false)
  }
  return (
    <div className="sc-form" role="group" aria-label={t("Correct cash entered by mistake")}>
      <div className="fmeta">{t("Cash on {order} was entered as more than the driver took. What you take back leaves the shop's credit and the driver's cash for that day.", { order: movement.order_code ?? '—' })}</div>
      <div className="od-grid-2">
        <FormField label={t("Amount (€)")}><DecimalInput value={amount} onChange={setAmount} aria-label={t("Amount to take back")} /></FormField>
        <FormField label={t("Reason")}><input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("e.g. typed 100,00 as 1000")} aria-label={t("Reason")} /></FormField>
      </div>
      <div className="modal-foot">
        <span className="sc-hint">{t("Up to {amount}", { amount: eur(max) })}</span>
        <button type="button" className="btn" onClick={onCancel}>{t("Cancel")}</button>
        <button className="btn-accent btn" disabled={!ok || busy} onClick={submit}><Icon name="check" size={13} />{t("Take back")}</button>
      </div>
    </div>
  )
}

/** Finance → Receivables: the shops we owe money to. */
export function ShopsInCredit({ businesses, onOpen }: { businesses: { id: string; name: string; city?: string; credit?: number }[]; onOpen: (b: { id: string; name: string }) => void }) {
  const owed = businesses.filter((b) => Number(b.credit) > 0.004).sort((a, b) => Number(b.credit) - Number(a.credit))
  if (!owed.length) return null
  return (
    <div className="od-section sc-shops">
      <h3>{t("Shops in credit")}</h3>
      <div className="fmeta">{t("Money you owe these shops: use it on their next invoice or pay it back.")}</div>
      <div className="sp-list">
        {owed.map((b) => (
          <div key={b.id} className="sp-row">
            <div className="sp-main"><b>{b.name}</b>{b.city ? <small>{b.city}</small> : null}</div>
            <b className="tnum">{eur(Number(b.credit))}</b>
            <button type="button" className="btn btn-sm" onClick={() => onOpen(b)}>{t("Open")}</button>
          </div>
        ))}
      </div>
    </div>
  )
}

/** The shop's Account: what its supplier owes it, and how that came about. */
export function ShopCreditPanel({ businessId }: { businessId: string }) {
  const [data, setData] = React.useState<ShopCredit | null>(null)
  React.useEffect(() => {
    let alive = true
    api.shopCredit(businessId).then((d) => { if (alive) setData(d) }).catch(() => {})
    return () => { alive = false }
  }, [businessId])
  if (!data || (!data.movements.length && data.available <= 0.004)) return null
  return (
    <div className="od-section">
      <h3>{t("Your credit")}</h3>
      <div className="sc-total"><span>{t("Your supplier owes you")}</span><b className="tnum">{eur(data.available)}</b></div>
      <div className="fmeta">{t("It is used on your next invoice, or paid back to you.")}</div>
      <CreditHistory movements={data.movements} />
    </div>
  )
}
