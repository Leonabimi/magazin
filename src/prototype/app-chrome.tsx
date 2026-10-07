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
