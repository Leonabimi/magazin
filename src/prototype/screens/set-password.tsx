// screens/set-password.tsx — what a link from an email opens (?link=…): set a
// new password ("Forgot password?") or your first one (an invite), then sign in.

import * as React from 'react'
import api from '../../api.ts'
import { Icon } from '../ui.tsx'
import { BrandMark } from './shared.tsx'
import { sessionUser } from '../session.ts'
import type { SessionUser } from '../session.ts'
import { t } from '../../i18n.ts'
import { LangSwitch } from './lang-switch.tsx'

type Info = Awaited<ReturnType<typeof api.linkInfo>>

export function SetPasswordScreen({ token, onDone, onCancel }: { token: string; onDone: (u: SessionUser) => void; onCancel: () => void }) {
  const [info, setInfo] = React.useState<Info | null>(null);
  const [bad, setBad] = React.useState(false);
  const [pw, setPw] = React.useState("");
  const [pw2, setPw2] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState("");

  React.useEffect(() => {
    let alive = true;
    api.linkInfo(token).then(i => { if (alive) setInfo(i); }).catch(() => { if (alive) setBad(true); });
    return () => { alive = false; };
  }, [token]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pw.length < 8) { setErr(t("At least 8 characters")); return; }
    if (pw !== pw2) { setErr(t("The two passwords are not the same.")); return; }
    setBusy(true); setErr("");
    try {
      await api.useLink(token, pw);
      onDone(await sessionUser());
    } catch (ex) {
      if (ex?.code === "LINK_INVALID") setBad(true);
      else setErr(ex?.code === "TOO_MANY_ATTEMPTS" ? t("Too many attempts. Try again in a few minutes.") : t("Could not save the password. Try again."));
    } finally { setBusy(false); }
  };

  const invite = info?.purpose === "invite";
  return (
    <div className="login-shell setpw-shell">
      <div className="login-right">
        <LangSwitch className="login-lang-m" />
        <div className="login-card">
          <div style={{ padding: "26px 26px 26px" }}>
            <div className="login-brand" style={{ marginBottom: 18 }}>
              <BrandMark size={32} />
              <div style={{ fontWeight: 650, fontSize: 17 }}>Magazin</div>
            </div>
            {bad ? (
              <>
                <h2 className="login-title">{t("This link no longer works")}</h2>
                <p className="login-sub">{t("Links from emails work once, for a short time. Ask for a new one: \"Forgot password?\" on the sign-in screen, or ask whoever invited you to send the invite again.")}</p>
                <button type="button" className="btn-accent btn btn-lg login-cta" onClick={onCancel}>{t("Go to sign in")}<Icon name="chevron" size={14} /></button>
              </>
            ) : !info ? (
              <p className="login-sub" role="status">{t("Checking the link…")}</p>
            ) : (
              <>
                <h2 className="login-title">{invite ? t("Welcome, {name}", { name: info.name }) : t("Set a new password")}</h2>
                <p className="login-sub">
                  {invite
                    ? t("You were added to {workspace}. Choose a password for {email}; you'll use it to sign in.", { workspace: info.workspace || "Magazin", email: info.email })
                    : t("Choose a new password for {email}. You'll be signed out on your other devices.", { email: info.email })}
                </p>
                <form onSubmit={submit} className="login-form">
                  <input type="email" autoComplete="username" value={info.email} readOnly hidden />
                  <label className="login-field">
                    <span className="login-lbl">{t("New password")}</span>
                    <div className="login-inp"><Icon name="lock" size={13} />
                      <input type="password" autoComplete="new-password" minLength={8} placeholder={t("At least 8 characters")} value={pw} onChange={e => setPw(e.target.value)} required autoFocus />
                    </div>
                  </label>
                  <label className="login-field">
                    <span className="login-lbl">{t("Repeat the password")}</span>
                    <div className="login-inp"><Icon name="lock" size={13} />
                      <input type="password" autoComplete="new-password" minLength={8} value={pw2} onChange={e => setPw2(e.target.value)} required />
                    </div>
                  </label>
                  {err && (
                    <div className="hint-box" style={{ borderColor: "var(--danger, #c0392b)" }}>
                      <Icon name="alert" size={14} /><div style={{ fontSize: 12.5 }}>{err}</div>
                    </div>
                  )}
                  <button type="submit" className="btn-accent btn btn-lg login-cta" disabled={busy}>
                    {busy ? t("Saving…") : invite ? t("Save and sign in") : t("Save new password")}
                    <Icon name="chevron" size={14} />
                  </button>
                </form>
                <button type="button" className="login-link" style={{ marginTop: 14 }} onClick={onCancel}>{t("Go to sign in")}</button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
