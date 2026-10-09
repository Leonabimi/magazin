// screens/scanner.tsx — the scan dialog every barcode flow shares: the
// camera (where there is one), and a code field that also catches hardware
// scanners and typing. It stays open for the next scan; the caller decides
// what a code does (barcode.ts finds the product):
//   - ReceiveStockDialog: scan, enter the quantity, add it to stock (inv.receive)
//   - order detail → Pick list: each scan ticks off one unit
//   - shop catalog: each scan adds one to the cart

import * as React from 'react'
import api from '../../api.ts'
import type { Product } from '../../api.ts'
import { Modal, FormField } from './shared.tsx'
import { Icon } from '../ui.tsx'
import { cameraAvailable, findByCode, startCameraScan } from '../barcode.ts'
import { haptic } from '../../native.ts'
import { mzApp, toast } from '../runtime.ts'
import { t } from '../../i18n.ts'

export function ScanDialog({ title, sub, onCode, onClose, children }: {
  title: string; sub?: string; onCode: (code: string) => void; onClose: () => void; children?: React.ReactNode
}) {
  const video = React.useRef<HTMLVideoElement>(null)
  const [camera, setCamera] = React.useState<"off" | "starting" | "on" | "denied">(cameraAvailable() ? "starting" : "off")
  const [typed, setTyped] = React.useState("")
  const handle = React.useRef(onCode)
  React.useEffect(() => { handle.current = onCode })

  React.useEffect(() => {
    if (!cameraAvailable() || !video.current) return
    let stop: (() => void) | null = null
    let alive = true
    startCameraScan(video.current, code => { haptic("tap"); handle.current(code) })
      .then(s => { if (alive) { stop = s; setCamera("on") } else s() })
      .catch(() => { if (alive) setCamera("denied") })
    return () => { alive = false; stop?.() }
  }, [])

  const submit = (e: React.FormEvent) => { e.preventDefault(); if (typed.trim()) { handle.current(typed.trim()); setTyped("") } }

  return (
    <Modal title={title} sub={sub} onClose={onClose}>
      <div className="scan">
        {camera !== "off" && (
          <div className={`scan-cam ${camera}`}>
            <video ref={video} muted playsInline aria-label={t("Camera")} />
            <div className="scan-frame" aria-hidden="true" />
            {camera === "starting" && <div className="scan-msg">{t("Starting the camera…")}</div>}
            {camera === "denied" && <div className="scan-msg">{t("No camera access — type the code or use a scanner.")}</div>}
          </div>
        )}
        <form onSubmit={submit} className="scan-type">
          <FormField label={t("Barcode or SKU")}>
            <input autoFocus value={typed} onChange={e => setTyped(e.target.value)} inputMode="text" autoComplete="off" placeholder={t("Scan, or type and press Enter")} />
          </FormField>
          <button type="submit" className="btn" disabled={!typed.trim()}><Icon name="check" size={13} />{t("Use code")}</button>
        </form>
        {children}
      </div>
    </Modal>
  )
}

/** Goods arriving: scan each product, enter how many came in, add to stock. */
export function ReceiveStockDialog({ products, onClose }: { products: Product[]; onClose: () => void }) {
  const [current, setCurrent] = React.useState<Product | null>(null)
  const [qty, setQty] = React.useState("")
  const [unknown, setUnknown] = React.useState<string | null>(null)
  const [done, setDone] = React.useState<{ name: string; qty: number }[]>([])
  const [busy, setBusy] = React.useState(false)
  const qtyRef = React.useRef<HTMLInputElement>(null)

  const onCode = (code: string) => {
    const p = findByCode(products, code)
    if (!p) { setUnknown(code); setCurrent(null); haptic("warn"); return }
    setUnknown(null); setCurrent(p); setQty(String(p.reorderQty || p.unitsPerCase || 1))
    setTimeout(() => qtyRef.current?.select(), 30)
  }
  const receive = async (e: React.FormEvent) => {
    e.preventDefault()
    const n = Math.round(Number(qty))
    if (!current || !(n > 0) || busy) return
    setBusy(true)
    try {
      await api.receiveStock(current.id, n, t("Scanned in"))
      setDone(d => [{ name: current.name, qty: n }, ...d].slice(0, 8))
      setCurrent(null); setQty("")
      mzApp.current?.reload?.()
    } catch (ex) { toast(t(ex?.message || "Could not save"), { kind: "danger" }) }
    finally { setBusy(false) }
  }

  return (
    <ScanDialog title={t("Receive stock")} sub={t("Scan each product that arrived, then enter how many")} onCode={onCode} onClose={onClose}>
      {unknown && <div className="hint-box"><Icon name="alert" size={14} /><div style={{ fontSize: 13 }}>{t("No product has the code {code}. Add it to the product first (Barcode field).", { code: unknown })}</div></div>}
      {current && (
        <form className="scan-hit" onSubmit={receive}>
          <div><b>{current.name}</b><small>{current.sku} · {t("{n} on hand", { n: current.stock })}</small></div>
          <input ref={qtyRef} type="number" inputMode="numeric" min={1} value={qty} onChange={e => setQty(e.target.value)} aria-label={t("Quantity")} />
          <button type="submit" className="btn-accent btn" disabled={busy || !(Number(qty) > 0)}><Icon name="plus" size={13} />{t("Add to stock")}</button>
        </form>
      )}
      {done.length > 0 && (
        <ul className="scan-log" aria-label={t("Received")}>
          {done.map((d, i) => <li key={i}><Icon name="check" size={11} />{t("{qty} × {name} added", { qty: d.qty, name: d.name })}</li>)}
        </ul>
      )}
    </ScanDialog>
  )
}
