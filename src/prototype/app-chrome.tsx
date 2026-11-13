// app-chrome.tsx — device-level UI that sits around every portal: the offline
// banner (with the deliveries the server refused, outbox.ts), the "install
// the app" button, and the subscription and workspace-deletion banners.

import * as React from 'react'
import api from '../api.ts'
import { Icon } from './ui.tsx'
import { installKind, onInstallChange, promptInstall } from '../pwa.ts'
import { haptic } from '../native.ts'
import { current, mzApp, toast } from './runtime.ts'
import { dismissUnsent, onOutboxChange, queued, unsent, whyUnsent } from './outbox.ts'
import type { UnsentDelivery } from './outbox.ts'
import { reasonLabel } from './returns.ts'
import { Modal } from './screens/shared.tsx'
import { DownloadDataButton } from './screens/account.tsx'
import { eur, fmtDate, hm } from './format.ts'
import { reportError } from './error-report.ts'
import { t, tn } from '../i18n.ts'

/**
 * A thin banner while the device has no connection or deliveries wait to sync.
 * Deliveries the server refused turn it into a button: it opens their list.
 */
export function OfflineBanner() {
  const [online, setOnline] = React.useState(() => navigator.onLine !== false);
  const [waiting, setWaiting] = React.useState(() => queued().length);
  const [refused, setRefused] = React.useState(() => unsent().length);
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    const up = () => setOnline(true), down = () => setOnline(false);
    window.addEventListener('online', up); window.addEventListener('offline', down);
    // The last one marked done closes the list, so the next refusal shows the button again.
    const off = onOutboxChange(() => { const n = unsent().length; setWaiting(queued().length); setRefused(n); if (!n) setOpen(false); });
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); off(); };
  }, []);
  const pending = waiting ? tn(waiting, '1 delivery waiting to sync', '{n} deliveries waiting to sync') : '';
  const status = online && !waiting ? '' : online ? `${t('Syncing')} — ${pending}` : `${t('Offline')} — ${pending || t('showing the last synced data')}`;
  if (!refused) return status ? (
    <div className="offline-banner" role="status">
      <Icon name={online ? "reorder" : "wifiOff"} size={13} />{status}
    </div>
  ) : null;
  // The dialog sits under the banner's layer, so the banner steps aside while it is open.
  if (open) return <UnsentDeliveries onClose={() => setOpen(false)} />;
  return (
    <button type="button" className="offline-banner is-danger" aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Icon name="alert" size={13} />
      {tn(refused, "1 delivery couldn't be sent", "{n} deliveries couldn't be sent")}{status ? ` · ${status}` : ''}
    </button>
  );
}

/** Product names for a refused delivery's returns and empties: kept with it, else today's lists. */
function nameOf(u: UnsentDelivery, key: string): string {
  const order = current.ORDERS.find(o => (o as { apiId?: string }).apiId === u.apiId) as { lines?: { sku: string; name: string }[] } | undefined;
  return u.names?.[key] || order?.lines?.find(l => l.sku === key)?.name
    || (current.PRODUCTS.find(p => (p as { id?: string }).id === key) as { name?: string } | undefined)?.name || '';
}
const count = (v: unknown) => Math.round(Number(v) || 0);

/** Deliveries the server refused: what each held, why, and Done once handed over. */
function UnsentDeliveries({ onClose }: { onClose: () => void }) {
  const [items, setItems] = React.useState(unsent);
  React.useEffect(() => onOutboxChange(() => setItems(unsent())), []);
  return (
    <Modal onClose={onClose} title={t("Deliveries that couldn't be sent")} sub={t("The server refused these, so nothing in them was recorded. Hand over what each one holds, then mark it done.")}>
      <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        {items.map(u => {
          const shop = u.shop || (current.ORDERS.find(o => (o as { apiId?: string }).apiId === u.apiId) as { client?: { name?: string } } | undefined)?.client?.name;
          const returns = Object.entries(u.returns || {}).filter(([, r]) => count(r?.qty) > 0)
            .map(([sku, r]) => `${count(r.qty)} × ${nameOf(u, sku) || sku} (${t(reasonLabel(r.reason))})`);
          const empties = Object.entries(u.empties || {}).filter(([, n]) => count(n) > 0)
            .map(([id, n]) => nameOf(u, id) ? `${count(n)} × ${nameOf(u, id)}` : String(count(n)));
          return (
            <div key={`${u.apiId}|${u.at}`} className="od-section">
              <div style={{ fontWeight: 600, marginBottom: 4 }}><span className="mono">{u.code}</span>{shop ? ` · ${shop}` : ''}</div>
              <div className="fmeta">{whyUnsent(u)}</div>
              <div className="od-kv">
                {Number(u.cash) > 0 && <div><div className="lbl">{t("Cash")}</div><div className="val tnum">{eur(u.cash)}</div></div>}
                {returns.length > 0 && <div><div className="lbl">{t("Returns")}</div><div className="val">{returns.join(", ")}</div></div>}
                {empties.length > 0 && <div><div className="lbl">{t("Empties")}</div><div className="val">{empties.join(", ")}</div></div>}
                <div><div className="lbl">{t("Recorded")}</div><div className="val">{fmtDate(u.at)} · {hm(u.at)}</div></div>
              </div>
              <div className="modal-foot" style={{ marginTop: 10 }}>
                <button type="button" className="btn" onClick={() => dismissUnsent(u)}><Icon name="check" size={13} />{t("Done")}</button>
              </div>
            </div>
          );
        })}
      </div>
    </Modal>
  );
}

/** "Install app" — the browser's own prompt, or Add-to-Home-Screen steps on iPhone. */
export function InstallButton({ compact = false }: { compact?: boolean }) {
  const [kind, setKind] = React.useState(installKind);
  const [iosHelp, setIosHelp] = React.useState(false);
  React.useEffect(() => onInstallChange(() => setKind(installKind())), []);
  if (!kind) return null;
  return (
    <div className="install-wrap">
      <button type="button" className={`install-btn ${compact ? "compact" : ""}`}
        onClick={() => kind === 'prompt' ? promptInstall() : setIosHelp(v => !v)}>
        <Icon name="download2" size={13} />
        <span>{t("Install the app")}</span>
        {!compact && <small>{t("works offline · opens full-screen")}</small>}
      </button>
      {iosHelp && (
        <div className="install-ios">
          {t("In Safari, tap")} <b>{t("Share")}</b> <span className="install-ios-ic">⎋</span>{t(", then")} <b>{t("Add to Home Screen")}</b>.
        </div>
      )}
    </div>
  );
}

/** Last line of defence: a screen that throws shows this instead of a blank app. */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null };
  static getDerivedStateFromError(error: Error) { return { error }; }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Magazin crashed:', error, info.componentStack);
    // The operator hears about it (error-report.ts → POST /errors); the stack says which screen.
    reportError(Object.assign(new Error(error?.message || String(error)), { stack: `${error?.stack || ''}\n\nComponents:${info.componentStack || ''}` }));
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="crash">
        <div className="crash-card">
          <div className="crash-ic"><Icon name="alert" size={22} /></div>
          <h2>{t("Something went wrong")}</h2>
          <p>{t("This screen hit an error. Your data is safe on the server — reloading usually fixes it.")}</p>
          <details><summary>{t("Technical details")}</summary><pre>{String(this.state.error?.message || this.state.error)}</pre></details>
          <div className="crash-actions">
            <button className="btn" onClick={() => this.setState({ error: null })}>{t("Try again")}</button>
            <button className="btn-accent btn" onClick={() => location.reload()}>{t("Reload app")}</button>
          </div>
        </div>
      </div>
    );
  }
}

/** Pull down at the top of a screen to reload the live data (touch devices). */
export function PullToRefresh() {
  const [pull, setPull] = React.useState(0);
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    const TRIGGER = 70;
    let startY = 0, active = false, dist = 0;
    const scrollerOf = (el: Element | null): Element => {
      for (let a = el; a && a !== document.body; a = a.parentElement) {
        const s = getComputedStyle(a);
        if (/(auto|scroll)/.test(s.overflowY) && a.scrollHeight > a.clientHeight) return a;
      }
      return document.scrollingElement || document.documentElement;
    };
    const blocked = () => !mzApp.current?.live || !!document.querySelector('.modal-bg, .od-drawer, .nav-scrim, .cmd-back, .drw-back, .leaflet-dragging');
    const onStart = (e: TouchEvent) => {
      active = false; dist = 0;
      if (e.touches.length !== 1 || blocked()) return;
      const target = e.target as Element;
      if (target.closest('.leaflet-container, input, textarea, select')) return;
      if (scrollerOf(target).scrollTop > 0) return;
      startY = e.touches[0].clientY; active = true;
    };
    const onMove = (e: TouchEvent) => {
      if (!active) return;
      dist = e.touches[0].clientY - startY;
      if (dist <= 0) { setPull(0); return; }
      setPull(Math.min(110, dist * 0.55));
    };
    const onEnd = async () => {
      if (!active) return;
      active = false;
      const go = dist * 0.55 >= TRIGGER;
      setPull(0);
      if (!go) return;
      haptic('tap');
      setBusy(true);
      try { await mzApp.current?.reload?.(); } finally { setBusy(false); }
    };
    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: true });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
    return () => {
      window.removeEventListener('touchstart', onStart);
      window.removeEventListener('touchmove', onMove);
      window.removeEventListener('touchend', onEnd);
      window.removeEventListener('touchcancel', onEnd);
    };
  }, []);
  if (!pull && !busy) return null;
  const ready = pull >= 70;
  return (
    <div className="ptr" style={{ transform: `translate(-50%, ${busy ? 64 : pull}px)` }} aria-hidden={!busy} role={busy ? "status" : undefined}>
      <span className={`ptr-ic${busy ? " spin" : ""}`} style={busy ? undefined : { transform: `rotate(${pull * 3}deg)`, opacity: Math.min(1, pull / 70) }}>
        <Icon name="reorder" size={16} />
      </span>
      {busy ? <span className="ptr-lbl">{t("Refreshing…")}</span> : ready ? <span className="ptr-lbl">{t("Release to refresh")}</span> : null}
    </div>
  );
}

/**
 * The Magazin subscription (backend/src/billing.ts → GET /me `billing`): the
 * Owner sees a reminder a week before the invoice is due, and a warning once it
 * is late; everyone sees when the workspace is read-only for an unpaid invoice.
 */
export function SubscriptionBanner({ billing, owner, onOpen }: {
  billing: { state: string; dueOn: string | null; lockOn: string | null; invoice?: { number: string; amount: number; dueOn: string } } | null | undefined
  owner: boolean
  onOpen?: () => void
}) {
  if (!billing) return null;
  const { state, invoice } = billing;
  if (state === "locked") {
    return (
      <div className="sub-banner danger" role="alert">
        <Icon name="lock" size={14} />
        <span>{owner
          ? t("Read-only: the Magazin invoice {code} is unpaid. You can see and download everything; orders and changes start again as soon as the payment is recorded.", { code: invoice?.number || "" })
          : t("Read-only: your company's Magazin subscription is unpaid. You can still see everything. Ask the owner.")}</span>
        {owner && onOpen && <button type="button" className="btn btn-sm" onClick={onOpen}>{t("How to pay")}</button>}
      </div>
    );
  }
  if (!owner || !invoice || (state !== "due_soon" && state !== "overdue")) return null;
  return (
    <div className={`sub-banner ${state === "overdue" ? "warn" : ""}`} role="status">
      <Icon name="invoice" size={14} />
      <span>{state === "overdue"
        ? t("The Magazin invoice {code} ({amount}) was due on {date}. Unpaid on {lock}, the workspace becomes read-only.", { code: invoice.number, amount: eur(invoice.amount), date: fmtDate(invoice.dueOn), lock: fmtDate(billing.lockOn) })
        : t("Your Magazin invoice {code} ({amount}) is due on {date}.", { code: invoice.number, amount: eur(invoice.amount), date: fmtDate(invoice.dueOn) })}</span>
      {onOpen && <button type="button" className="btn btn-sm" onClick={onOpen}>{t("View")}</button>}
    </div>
  );
}

/**
 * The Owner asked for the workspace to be deleted (screens/account.tsx →
 * DeleteAccountModal; GET /me `deletion`): until the day it goes, the date, the
 * data download, and a way to keep it.
 */
export function DeletionBanner({ deletion }: { deletion: { on: string } | null | undefined }) {
  const [busy, setBusy] = React.useState(false);
  if (!deletion) return null;
  const keep = async () => {
    setBusy(true);
    try {
      await api.cancelDeletion();
      window.dispatchEvent(new CustomEvent("mz:deletion", { detail: null }));
      toast(t("Deletion cancelled: the workspace stays."), { kind: "ok" });
    } catch (ex) {
      const e = ex as { status?: number; message?: string };
      toast(e?.status === 0 ? t("Can't reach the server — try again when you're online.") : t(e?.message || "Could not cancel the deletion"), { kind: "danger" });
    } finally { setBusy(false); }
  };
  return (
    <div className="sub-banner danger" role="alert">
      <Icon name="trash" size={14} />
      <span>{t("This workspace and everything in it will be deleted on {date}. Download its data before then, or keep it.", { date: fmtDate(deletion.on) })}</span>
      <DownloadDataButton small />
      <button type="button" className="btn btn-sm" disabled={busy} onClick={keep}>{busy ? t("Saving…") : t("Keep the workspace")}</button>
    </div>
  );
}
