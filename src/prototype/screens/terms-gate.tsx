// screens/terms-gate.tsx — the Owner accepts the Terms of Service and Privacy
// Policy once for the company, and again when they change (backend/src/legal.ts).

import * as React from 'react'
import api from '../../api.ts'
import { Icon } from '../ui.tsx'
import { LegalLinks } from './shared.tsx'
import { t } from '../../i18n.ts'

/** Shown over the Owner's workspace until they accept the current version. It can't be closed. */
export function TermsGate({ version, company, onAccepted }: { version: string; company: string; onAccepted: (terms: { version: string; accepted: boolean; acceptedAt: string | null }) => void }) {
  const [ok, setOk] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");
  const accept = async () => {
    setBusy(true); setErr("");
    try { onAccepted(await api.acceptTerms(version)); }
    catch (ex) { setErr(t(ex?.message || "Could not save. Try again.")); }
    finally { setBusy(false); }
  };
  return (
    <div className="modal-bg" role="dialog" aria-modal="true" aria-labelledby="terms-title">
      <div className="modal terms-modal">
        <div className="modal-hd">
          <div>
            <h2 id="terms-title">{t("Terms of service and privacy")}</h2>
            <div className="sub">{company}</div>
          </div>
        </div>
        <div className="modal-body">
          <p>{t("Before you continue, read how Magazin works for your company and how it looks after your data, your shops' and your staff's. You accept them once for the company; we ask again only if they change.")}</p>
          <p><LegalLinks /></p>
          <label className="terms-check">
            <input type="checkbox" checked={ok} onChange={e => setOk(e.target.checked)} />
            <span>{t("I have read and accept the Terms of service and the Privacy policy for {company}.", { company })}</span>
          </label>
          {err && <div className="hint-box" style={{ borderColor: "var(--danger)" }}><Icon name="alert" size={14} /><div>{err}</div></div>}
          <div className="modal-foot">
            <button type="button" className="btn-accent btn" disabled={!ok || busy} onClick={accept}>
              <Icon name="check" size={13} />{busy ? t("Saving…") : t("Accept and continue")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
