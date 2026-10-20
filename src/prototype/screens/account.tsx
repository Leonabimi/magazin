// screens/account.tsx — password management: change your own password,
// (owner) issue a temporary password for a staff or client login, and delete
// your own account (an App Store / Google Play requirement).

import * as React from 'react'
import api from '../../api.ts'
import { FormField, LegalLinks, Modal } from './shared.tsx'
import { Icon } from '../ui.tsx'
import { mzApp, toast } from '../runtime.ts'
import { t } from '../../i18n.ts'

export function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const [deleting, setDeleting] = React.useState(false);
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
      toast(t("Password changed"), { kind: "ok" });
      onClose();
    } catch (ex) { setErr(ex?.status === 0 ? t("Can't reach the server — try again when you're online.") : t(ex.message || "Could not change the password")); }
    finally { setBusy(false); }
  };
  if (deleting) return <DeleteAccountModal onClose={onClose} />;
  return (
    <Modal title={t("Change password")} sub={t("Use at least 8 characters")} onClose={onClose}>
      <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
        <FormField label={t("Current password")}><input type="password" autoComplete="current-password" required value={current} onChange={e => setCurrent(e.target.value)} /></FormField>
        <FormField label={t("New password")}><input type="password" autoComplete="new-password" required minLength={8} value={next} onChange={e => setNext(e.target.value)} /></FormField>
        <FormField label={t("Repeat new password")}><input type="password" autoComplete="new-password" required minLength={8} value={again} onChange={e => setAgain(e.target.value)} /></FormField>
        {mismatch && <div className="fmeta" style={{ color: "var(--danger)" }}>{t("The new passwords don't match.")}</div>}
        {err && <div className="hint-box" style={{ borderColor: "var(--danger)" }}><Icon name="alert" size={14} /><div style={{ fontSize: 13 }}>{err}</div></div>}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, alignItems: "center" }}>
          <button type="button" className="login-link danger-link" style={{ marginRight: "auto" }} onClick={() => setDeleting(true)}>{t("Delete my account…")}</button>
          <button type="button" className="btn" onClick={onClose}>{t("Cancel")}</button>
          <button type="submit" className="btn-accent btn" disabled={busy || mismatch || next.length < 8 || !current}><Icon name="check" size={13} />{busy ? t("Saving…") : t("Change password")}</button>
        </div>
        <div className="fmeta" style={{ marginBottom: 0 }}><LegalLinks /></div>
      </form>
    </Modal>
  );
}

/**
 * "Delete my account". The owner deletes the whole workspace (and must type its
 * name); anyone else closes their own login. Signs out on success.
 */
export function DeleteAccountModal({ onClose }: { onClose: () => void }) {
  const u = mzApp.current?.user;
  const owner = u?.type === "owner";
  const workspace = String(u?.company || "");
  const [password, setPassword] = React.useState("");
  const [confirm, setConfirm] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const named = !owner || confirm.trim().toLowerCase() === workspace.trim().toLowerCase();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password || !named) return;
    setBusy(true); setErr(null);
    try {
      await api.deleteAccount(password, owner ? confirm : undefined);
      onClose();
      window.dispatchEvent(new CustomEvent("mz:session-ended", { detail: { message: owner ? t("{name} was deleted", { name: workspace }) : t("Your account was deleted"), kind: "ok" } }));
    } catch (ex) { setErr(ex?.status === 0 ? t("Can't reach the server — try again when you're online.") : t(ex.message || "Could not delete the account")); setBusy(false); }
  };
  return (
    <Modal title={owner ? t("Delete workspace and account") : t("Delete my account")} sub={t("This can't be undone")} onClose={onClose}>
      <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
        <div className="hint-box" style={{ borderColor: "var(--danger)" }}>
          <Icon name="alert" size={14} />
          <div style={{ fontSize: 13, lineHeight: 1.5 }}>
            {owner
              ? t("Everything in {name} is deleted: products, businesses, orders, invoices, and the staff and client logins that belong only to it — plus your own login. Export what you need first (Invoices → Export).", { name: workspace })
              : t("Your login is closed and your name, email and phone are removed. Orders and invoices you handled stay with {name} as business records, without your name.", { name: workspace || t("your supplier") })}
          </div>
        </div>
        {owner && <FormField label={t("Type “{name}” to confirm", { name: workspace })}><input autoComplete="off" value={confirm} onChange={e => setConfirm(e.target.value)} required /></FormField>}
        <FormField label={t("Your password")}><input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></FormField>
        {err && <div className="hint-box" style={{ borderColor: "var(--danger)" }}><Icon name="alert" size={14} /><div style={{ fontSize: 13 }}>{err}</div></div>}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="btn" onClick={onClose}>{t("Cancel")}</button>
          <button type="submit" className="btn btn-danger" disabled={busy || !password || !named}><Icon name="trash" size={13} />{busy ? t("Deleting…") : owner ? t("Delete everything") : t("Delete my account")}</button>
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
    catch (ex) { toast(t(ex.message || "Could not reset the password"), { kind: "danger" }); setStage("idle"); }
  };
  return (<>
    {stage === "confirm" ? (
      <span className="reset-confirm" onClick={e => e.stopPropagation()}>
        <span>{t("Reset {name}’s password?", { name: name.split(" ")[0] })}</span>
        <button type="button" className="btn btn-sm" onClick={() => setStage("idle")}>{t("No")}</button>
        <button type="button" className="btn btn-sm btn-danger" onClick={run}>{t("Reset")}</button>
      </span>
    ) : (
      <button type="button" className={`btn ${small ? "btn-sm" : ""}`} disabled={stage === "busy"} onClick={e => { e.stopPropagation(); setStage("confirm"); }}>
        <Icon name="lock" size={11} />{stage === "busy" ? t("Resetting…") : t("Reset password")}
      </button>
    )}
    {result && <TempPasswordModal name={name} email={result.email} password={result.tempPassword} onClose={() => setResult(null)}
      intro={t("Their old password no longer works. Share this one privately — it's shown only once — and ask them to change it after signing in.")} />}
  </>);
}

/** "Send invite again" for a login that hasn't set its password yet (a new 7-day link). */
export function ResendInviteButton({ memberId, email }: { memberId: string; email: string }) {
  const [busy, setBusy] = React.useState(false);
  const run = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setBusy(true);
    try { await api.resendInvite(memberId); toast(t("Invite sent again to {email}", { email }), { kind: "ok" }); }
    catch (ex) { toast(t(ex.message || "Could not send the invite"), { kind: "danger" }); }
    finally { setBusy(false); }
  };
  return (
    <button type="button" className="btn btn-sm" disabled={busy} onClick={run}>
      <Icon name="msg" size={11} />{busy ? t("Sending…") : t("Send invite again")}
    </button>
  );
}

/** Shows a freshly issued password once, with a copy button. */
export function TempPasswordModal({ name, email, password, intro, onClose }: { name: string; email: string; password: string; intro: string; onClose: () => void }) {
  const copy = () => { navigator.clipboard?.writeText(password).then(() => toast(t("Copied"), { kind: "ok" })).catch(() => {}); };
  return (
    <Modal title={t("Temporary password")} sub={`${name} · ${email}`} onClose={onClose}>
      <div className="hint-box" style={{ marginBottom: 12 }}>
        <Icon name="alert" size={14} />
        <div style={{ fontSize: 13 }}>{intro}</div>
      </div>
      <div className="temp-pass mono">{password}</div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
        <button type="button" className="btn" onClick={copy}><Icon name="copy" size={12} />{t("Copy")}</button>
        <button type="button" className="btn-accent btn" onClick={onClose}>{t("Done")}</button>
      </div>
    </Modal>
  );
}
