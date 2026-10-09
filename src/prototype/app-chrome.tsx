// app-chrome.tsx — device-level UI that sits around every portal: the offline
// banner and the "install the app" button.

import * as React from 'react'
import { Icon } from './ui.tsx'
import { installKind, onInstallChange, promptInstall } from '../pwa.ts'
import { haptic } from '../native.ts'
import { mzApp } from './runtime.ts'
import { onOutboxChange, queued } from './outbox.ts'
import { t, tn } from '../i18n.ts'

/** A thin banner while the device has no connection or deliveries wait to sync. */
export function OfflineBanner() {
  const [online, setOnline] = React.useState(() => navigator.onLine !== false);
  const [waiting, setWaiting] = React.useState(() => queued().length);
  React.useEffect(() => {
    const up = () => setOnline(true), down = () => setOnline(false);
    window.addEventListener('online', up); window.addEventListener('offline', down);
    const off = onOutboxChange(() => setWaiting(queued().length));
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); off(); };
  }, []);
  if (online && !waiting) return null;
  const pending = waiting ? tn(waiting, '1 delivery waiting to sync', '{n} deliveries waiting to sync') : '';
  return (
    <div className="offline-banner" role="status">
      <Icon name={online ? "reorder" : "wifiOff"} size={13} />
      {online ? `${t('Syncing')} — ${pending}` : `${t('Offline')} — ${pending || t('showing the last synced data')}`}
    </div>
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
  componentDidCatch(error: Error, info: React.ErrorInfo) { console.error('Magazin crashed:', error, info.componentStack); }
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
