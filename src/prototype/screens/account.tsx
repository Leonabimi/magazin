// screens/account.tsx — password management: change your own password,
// sign out on every device, (owner) issue a temporary password for a staff or
// client login, delete your own account (an App Store / Google Play
// requirement; the Owner's workspace goes 30 days later), and download all of
// the workspace's data.

import * as React from 'react'
import api from '../../api.ts'
import { FormField, LegalLinks, Modal } from './shared.tsx'
import { Icon } from '../ui.tsx'
import { mzApp, toast } from '../runtime.ts'
import { fmtDate, localDay } from '../format.ts'
import { timeZone } from '../country.ts'
import { t } from '../../i18n.ts'

const offlineOr = (ex: { status?: number; message?: string } | null | undefined, fallback: string) =>
  ex?.status === 0 ? t("Can't reach the server — try again when you're online.") : t(ex?.message || fallback);

export function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const [deleting, setDeleting] = React.useState(false);
  const [current, setCurrent] = React.useState("");
  const [next, setNext] = React.useState("");
  const [again, setAgain] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  // "Sign out on all devices": asked once more, then every session of this person ends.
  const [everywhere, setEverywhere] = React.useState(false);
  const [ending, setEnding] = React.useState(false);
  const mismatch = again.length > 0 && next !== again;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (next !== again) return;
    setBusy(true); setErr(null);
    try {
      await api.changePassword(current, next);
      toast(t("Password changed"), { kind: "ok" });
      onClose();
    } catch (ex) { setErr(offlineOr(ex, "Could not change the password")); }
    finally { setBusy(false); }
  };
  const signOutEverywhere = async () => {
    setEnding(true); setErr(null);
    try {
      await api.logoutEverywhere();
      onClose();
      window.dispatchEvent(new CustomEvent("mz:session-ended", { detail: { message: t("Signed out on every device"), kind: "ok" } }));
    } catch (ex) { setErr(offlineOr(ex, "Could not sign out")); setEnding(false); }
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
        {everywhere ? (
          <div className="hint-box">
            <Icon name="lock" size={14} />
            <div style={{ fontSize: 13, lineHeight: 1.5, display: "grid", gap: 8 }}>
              <span>{t("Every phone and computer signed in as you has to sign in again, this one too. Use it when a phone is lost, or after signing in on someone else's computer.")}</span>
              <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" className="btn btn-sm" onClick={() => setEverywhere(false)}>{t("Not now")}</button>
                <button type="button" className="btn btn-sm btn-danger" disabled={ending} onClick={signOutEverywhere}><Icon name="return" size={12} />{ending ? t("Signing out…") : t("Sign out everywhere")}</button>
              </span>
            </div>
          </div>
        ) : (
          <div className="fmeta" style={{ marginBottom: 0, alignItems: "center" }}>
            <span>{t("Lost a phone?")}</span>
            <button type="button" className="login-link" onClick={() => setEverywhere(true)}>{t("Sign out on all devices")}</button>
          </div>
        )}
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
 * "Delete my account". The owner asks for the whole workspace to be deleted (and
 * must type its name): it goes 30 days later, until then it works as before, its
 * data can be downloaded, and the deletion can be cancelled (app-chrome.tsx →
 * DeletionBanner). Anyone else closes their own login at once and is signed out.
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
      const r = await api.deleteAccount(password, owner ? confirm : undefined);
      onClose();
      if (owner) {
        window.dispatchEvent(new CustomEvent("mz:deletion", { detail: { on: r.on } }));
        toast(t("{name} will be deleted on {date}. Until then you can download its data or cancel.", { name: workspace, date: fmtDate(r.on) }), { kind: "warn", ttl: 9000 });
      } else {
        window.dispatchEvent(new CustomEvent("mz:session-ended", { detail: { message: t("Your account was deleted"), kind: "ok" } }));
      }
    } catch (ex) { setErr(offlineOr(ex, "Could not delete the account")); setBusy(false); }
  };
  return (
    <Modal title={owner ? t("Delete workspace and account") : t("Delete my account")} sub={owner ? t("Deleted 30 days from now — you can cancel until then") : t("This can't be undone")} onClose={onClose}>
      <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
        <div className="hint-box" style={{ borderColor: "var(--danger)" }}>
          <Icon name="alert" size={14} />
          <div style={{ fontSize: 13, lineHeight: 1.5 }}>
            {owner
              ? t("In 30 days everything in {name} is deleted: products, businesses, orders, invoices, and the staff and client logins that belong only to it — plus your own login. Until then it works as now. Download all its data first.", { name: workspace })
              : t("Your login is closed and your name, email and phone are removed. Orders and invoices you handled stay with {name} as business records, without your name.", { name: workspace || t("your supplier") })}
          </div>
        </div>
        {owner && <div><DownloadDataButton small /></div>}
        {owner && <FormField label={t("Type “{name}” to confirm", { name: workspace })}><input autoComplete="off" value={confirm} onChange={e => setConfirm(e.target.value)} required /></FormField>}
        <FormField label={t("Your password")}><input type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)} /></FormField>
        {err && <div className="hint-box" style={{ borderColor: "var(--danger)" }}><Icon name="alert" size={14} /><div style={{ fontSize: 13 }}>{err}</div></div>}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="btn" onClick={onClose}>{t("Cancel")}</button>
          <button type="submit" className="btn btn-danger" disabled={busy || !password || !named}><Icon name="trash" size={13} />{busy ? t("Deleting…") : owner ? t("Delete in 30 days") : t("Delete my account")}</button>
        </div>
      </form>
    </Modal>
  );
}

/** "Download all data": everything in the workspace as one file (GET /workspace/export), to keep or to take elsewhere. Owner only. */
export function DownloadDataButton({ small = false }: { small?: boolean }) {
  const [busy, setBusy] = React.useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const data = await api.exportWorkspace();
      const { downloadJson } = await import('../invoice-print.ts');
      downloadJson(`magazin-export-${localDay(new Date(), timeZone())}.json`, data);
    } catch (ex) { toast(offlineOr(ex, "Could not download the data"), { kind: "danger" }); }
    finally { setBusy(false); }
  };
  return (
    <button type="button" className={`btn${small ? " btn-sm" : ""}`} disabled={busy} onClick={run}>
      <Icon name="download" size={small ? 12 : 13} />{busy ? t("Preparing the file…") : t("Download all data")}
    </button>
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
