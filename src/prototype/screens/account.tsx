// screens/account.tsx — password management: change your own password, and
// (owner) issue a temporary password for a staff or client login.

import * as React from 'react'
import api from '../../api.ts'
import { FormField, Modal } from './shared.tsx'
import { Icon } from '../ui.tsx'
import { toast } from '../runtime.ts'

export function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const [current, setCurrent] = React.useState("");
  const [next, setNext] = React.useState("");
  const [again, setAgain] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const mismatch = again.length > 0 && next !== again;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== again) return;
    setBusy(true); setErr(null);
    try {
      await api.changePassword(current, next);
      toast("Password changed", { kind: "ok" });
      onClose();
    } catch (ex) { setErr(ex?.status === 0 ? "Can't reach the server — try again when you're online." : ex.message || "Could not change the password"); }
    finally { setBusy(false); }
  };
  return (
    <Modal title="Change password" sub="Use at least 8 characters" onClose={onClose}>
      <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
        <FormField label="Current password"><input type="password" autoComplete="current-password" required value={current} onChange={e => setCurrent(e.target.value)} /></FormField>
        <FormField label="New password"><input type="password" autoComplete="new-password" required minLength={8} value={next} onChange={e => setNext(e.target.value)} /></FormField>
        <FormField label="Repeat new password"><input type="password" autoComplete="new-password" required minLength={8} value={again} onChange={e => setAgain(e.target.value)} /></FormField>
        {mismatch && <div className="fmeta" style={{ color: "var(--danger)" }}>The new passwords don't match.</div>}
        {err && <div className="hint-box" style={{ borderColor: "var(--danger)" }}><Icon name="alert" size={14} /><div style={{ fontSize: 13 }}>{err}</div></div>}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn-accent btn" disabled={busy || mismatch || next.length < 8 || !current}><Icon name="check" size={13} />{busy ? "Saving…" : "Change password"}</button>
        </div>
      </form>
    </Modal>
  );
}

/** "Reset password" for a member: confirm, then show the temporary password once. */
export function ResetPasswordButton({ memberId, name, small = true }: { memberId: string; name: string; small?: boolean }) {
  const [stage, setStage] = React.useState<"idle" | "confirm" | "busy">("idle");
  const [result, setResult] = React.useState<{ email: string; tempPassword: string } | null>(null);
  const run = async () => {
    setStage("busy");
    try { setResult(await api.resetPassword(memberId)); setStage("idle"); }
    catch (ex) { toast(ex.message || "Could not reset the password", { kind: "danger" }); setStage("idle"); }
  };
  return (<>
    {stage === "confirm" ? (
      <span className="reset-confirm" onClick={e => e.stopPropagation()}>
        <span>Reset {name.split(" ")[0]}'s password?</span>
        <button type="button" className="btn btn-sm" onClick={() => setStage("idle")}>No</button>
        <button type="button" className="btn btn-sm btn-danger" onClick={run}>Reset</button>
      </span>
    ) : (
      <button type="button" className={`btn ${small ? "btn-sm" : ""}`} disabled={stage === "busy"} onClick={e => { e.stopPropagation(); setStage("confirm"); }}>
        <Icon name="lock" size={11} />{stage === "busy" ? "Resetting…" : "Reset password"}
      </button>
    )}
    {result && <TempPasswordModal name={name} email={result.email} password={result.tempPassword} onClose={() => setResult(null)}
      intro="Their old password no longer works. Share this one privately — it's shown only once — and ask them to change it after signing in." />}
  </>);
}

/** Shows a freshly issued password once, with a copy button. */
export function TempPasswordModal({ name, email, password, intro, onClose }: { name: string; email: string; password: string; intro: string; onClose: () => void }) {
  const copy = () => { navigator.clipboard?.writeText(password).then(() => toast("Copied", { kind: "ok" })).catch(() => {}); };
  return (
    <Modal title="Temporary password" sub={`${name} · ${email}`} onClose={onClose}>
      <div className="hint-box" style={{ marginBottom: 12 }}>
        <Icon name="alert" size={14} />
        <div style={{ fontSize: 13 }}>{intro}</div>
      </div>
      <div className="temp-pass mono">{password}</div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
        <button type="button" className="btn" onClick={copy}><Icon name="copy" size={12} />Copy</button>
        <button type="button" className="btn-accent btn" onClick={onClose}>Done</button>
      </div>
    </Modal>
  );
}
