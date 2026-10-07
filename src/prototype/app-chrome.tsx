// app-chrome.tsx — device-level UI that sits around every portal: the offline
// banner and the "install the app" button.

import * as React from 'react'
import { Icon } from './ui.tsx'
import { installKind, onInstallChange, promptInstall } from '../pwa.ts'

/** A thin banner while the device has no connection. */
export function OfflineBanner() {
  const [online, setOnline] = React.useState(() => navigator.onLine !== false);
  React.useEffect(() => {
    const up = () => setOnline(true), down = () => setOnline(false);
    window.addEventListener('online', up); window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);
  if (online) return null;
  return (
    <div className="offline-banner" role="status">
      <Icon name="wifiOff" size={13} />
      Offline — showing the last synced data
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
        <span>Install the app</span>
        {!compact && <small>works offline · opens full-screen</small>}
      </button>
      {iosHelp && (
        <div className="install-ios">
          Tap <b>Share</b> <span className="install-ios-ic">⎋</span> in Safari, then <b>Add to Home Screen</b>.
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
          <h2>Something went wrong</h2>
          <p>This screen hit an error. Your data is safe on the server — reloading usually fixes it.</p>
          <details><summary>Technical details</summary><pre>{String(this.state.error?.message || this.state.error)}</pre></details>
          <div className="crash-actions">
            <button className="btn" onClick={() => this.setState({ error: null })}>Try again</button>
            <button className="btn-accent btn" onClick={() => location.reload()}>Reload app</button>
          </div>
        </div>
      </div>
    );
  }
}
