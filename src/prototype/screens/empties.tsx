// screens/empties.tsx — returnable crates and kegs a shop holds
// (backend/src/empties.ts; balances load with useEmpties in ../empties.ts).
// EmptiesList shows them (the shop's Account, read-only); EmptiesDialog lets
// the owner, a manager or the warehouse enter a count and see the history.

import * as React from 'react'
import api from '../../api.ts'
import type { Business, EmptiesBalance, EmptiesMovement } from '../../api.ts'
import { FormField, Modal } from './shared.tsx'
import { eur, fmtDate } from '../format.ts'
import { toast } from '../runtime.ts'
import { emptiesTotal, useEmpties } from '../empties.ts'
import { t } from '../../i18n.ts'

export function EmptiesList({ balances }: { balances: EmptiesBalance[] }) {
  if (!balances.length) return <div className="fmeta">{t("No empties to give back.")}</div>
  const total = emptiesTotal(balances)
  return (
    <div className="od-kv">
      {balances.map((b) => (
        <div key={b.product_id}><div className="lbl">{b.name}</div><div className="val tnum">{b.qty}{b.value ? <small> · {eur(b.value)}</small> : null}</div></div>
      ))}
      <div><div className="lbl">{t("Total")}</div><div className="val tnum"><b>{total.qty}</b>{total.value ? <small> · {eur(total.value)}</small> : null}</div></div>
    </div>
  )
}

const KIND: Record<EmptiesMovement['kind'], string> = { delivered: 'Delivered full', returned: 'Given back', adjusted: 'Counted' }

export function EmptiesDialog({ biz, returnable, onClose, onChanged }: {
  biz: Pick<Business, 'id' | 'name'>
  /** The catalog's returnable products, so a count can start a balance. */
  returnable: { id: string; name: string }[]
  onClose: () => void
  onChanged?: () => void
}) {
  const { balances, reload } = useEmpties(biz.id)
  const [history, setHistory] = React.useState<EmptiesMovement[]>([])
  const [product, setProduct] = React.useState('')
  const [count, setCount] = React.useState('')
  const [note, setNote] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  React.useEffect(() => { api.emptiesHistory(biz.id).then(setHistory).catch(() => setHistory([])) }, [biz.id, balances])
  const options = [...new Map([...balances.map((b) => [b.product_id, b.name] as const), ...returnable.map((p) => [p.id, p.name] as const)])]
  const pick = product || options[0]?.[0] || ''
  const held = balances.find((b) => b.product_id === pick)?.qty ?? 0

  const save = async () => {
    setBusy(true)
    try {
      await api.countEmpties(biz.id, pick, Math.round(Number(count)), note)
      toast(t("Empties updated for {name}", { name: biz.name }), { kind: 'ok' })
      setCount(''); setNote(''); reload(); onChanged?.()
    } catch (ex) { toast(t(ex?.message || 'Save failed'), { kind: 'danger' }) }
    setBusy(false)
  }

  return (
    <Modal onClose={onClose} title={t("Empties · {name}", { name: biz.name })} sub={t("Crates and kegs this shop holds. Deliveries add to it; the driver counts what comes back.")}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <EmptiesList balances={balances} />
        {options.length > 0
          ? <div className="od-grid-2" style={{ alignItems: 'end' }}>
              <FormField label={t("Product")}>
                <select value={pick} onChange={(e) => setProduct(e.target.value)}>{options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
              </FormField>
              <FormField label={t("Counted now (holds {n})", { n: held })}>
                <input type="number" inputMode="numeric" min="0" step="1" value={count} onChange={(e) => setCount(e.target.value)} placeholder={String(held)} />
              </FormField>
              <FormField label={t("Note")}><input value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("Optional — e.g. counted in the shop")} /></FormField>
              <button className="btn-accent btn" disabled={busy || count === '' || Number(count) < 0 || Math.round(Number(count)) === held} onClick={save}>{t("Save count")}</button>
            </div>
          : <div className="fmeta">{t("Mark products as returnable (crate or keg) in the catalog to track their empties.")}</div>}
        {history.length > 0 && (
          <div className="od-section"><h3>{t("History")}</h3>
            {history.slice(0, 30).map((m) => (
              <div key={m.id} className="fmeta" style={{ display: 'flex', gap: 8, justifyContent: 'space-between' }}>
                <span>{fmtDate(m.at.slice(0, 10))} · {t(KIND[m.kind])} · {m.name}{m.order_code ? ` · ${m.order_code}` : ''}{m.note ? ` · ${m.note}` : ''}</span>
                <b className="tnum">{m.qty > 0 ? `+${m.qty}` : m.qty}</b>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  )
}
