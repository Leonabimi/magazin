// screens/login.tsx

import * as React from 'react'
import api, { normalizeServer } from '../../api.ts'
import { serverAddressProblem } from '../../server-policy.ts'
import { Icon } from '../ui.tsx'
import { BrandMark, LegalLinks } from './shared.tsx'
import { DEMO_ACCOUNTS, DEMO_MODE, DEMO_PASSWORD, sessionUser } from '../session.ts'
import { isApp, nativePlatform } from '../../platform.ts'
import { InstallButton } from '../app-chrome.tsx'
import { t } from '../../i18n.ts'
import { LangSwitch } from './lang-switch.tsx'

function LoginScreen({ onLogin, onDemo, businesses = [], employees = [] }) {
  const [portal, setPortal] = React.useState("owner"); // owner | client | staff
  const [email, setEmail] = React.useState(DEMO_MODE ? DEMO_ACCOUNTS.owner[0].email : "");
  const [password, setPassword] = React.useState(DEMO_MODE ? DEMO_PASSWORD : "");
  const [mode, setMode] = React.useState("signin");
  // Production servers create owners themselves (SIGNUP closed): no "Create workspace" tab.
  const [signupOpen, setSignupOpen] = React.useState(true);
  // A server that sends email answers "Forgot password?" with a link (mail.ts).
  const [mailOn, setMailOn] = React.useState(false);
  const checkSignup = React.useCallback(() => {
    api.mailOn().then(setMailOn);
    return api.signupOpen().then(v => { setSignupOpen(v); if (!v) setMode("signin"); });
  }, []);
  React.useEffect(() => { checkSignup(); }, [checkSignup]);
  const [name, setName] = React.useState("");
  const [company, setCompany] = React.useState("");
  const [terms, setTerms] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState(null);
  const [offline, setOffline] = React.useState(false);
  const [forgot, setForgot] = React.useState(false);
  // The phone and desktop apps have no same-origin server, so they ask where the API lives.
  const [serverOpen, setServerOpen] = React.useState(() => isApp() && api.base.startsWith("/"));

  // Picking a door pre-fills that door's demo account.
  const choosePortal = (p) => {
    setPortal(p); setErr(null); setForgot(false);
    if (!DEMO_MODE) return;
    setEmail(DEMO_ACCOUNTS[p][0].email); setPassword(DEMO_PASSWORD);
  };

  // Build the prototype user object from a live /auth/login + /me response.
  async function liveUser(email, password) {
    if (portal === "owner" && mode === "signup") {
      const r = await api.signup(email, password, name || "Owner", company || "My Distribution Co.", terms);
      return { type: "owner", live: true, email, name: r.user.name, company: r.workspace.name, role: "owner", permissions: [], terms: r.terms };
    }
    await api.login(email, password, portal);
    return sessionUser();
  }

  const submit = (e) => { e.preventDefault(); signIn(email, password); };
  const pickDemo = (a) => { setEmail(a.email); setPassword(DEMO_PASSWORD); signIn(a.email, DEMO_PASSWORD); };

  const signIn = async (email, password) => {
    setBusy(true); setErr(null); setOffline(false);
    try {
      const u = await liveUser(email, password);
      onLogin(u);
    } catch (ex) {
      // Network unreachable → the demo build falls back to offline seed data;
      // a real deployment says so and offers to check the server address.
      if (ex && ex.status === 0 && !DEMO_MODE) {
        setOffline(true);
        setErr(navigator.onLine === false ? t("You're offline. Connect to the internet and try again.") : t("Can't reach the Magazin server. Check your connection or the server address."));
        return;
      }
      if (ex && ex.status === 0) {
        if (portal === "client") {
          const biz = businesses.find(b => b.email === email.toLowerCase()) || businesses[0];
          onLogin({ type: "client", email, biz });
        } else if (portal === "staff") {
          const emp = employees.find(e => e.email === email.toLowerCase()) || employees[0];
          // Offline demo: the manager and Finance see money (fin.view), as on a server.
          onLogin({ type: "staff", email, emp, permissions: ["manager", "finance"].includes(emp?.role) ? ["fin.view"] : [] });
        } else {
          onLogin({
            type: "owner", email,
            name: name || email.split("@")[0].replace(/[._-]/g, " ").replace(/\b\w/g, c => c.toUpperCase()),
            company: company || "My Distribution Co.",
          });
        }
        return;
      }
      setErr(ex && ex.code === "UNAUTHORIZED" ? t("Invalid email or password.") : ex?.code === "TOO_MANY_ATTEMPTS" ? t("Too many failed attempts. Try again in a few minutes.") : t(ex.message || "Sign-in failed."));
    } finally {
      setBusy(false);
    }
  };


  return (
    <div className="login-shell">
      <div className="login-bg">
        <div className="login-grid" />
        <div className="login-blob b1" />
        <div className="login-blob b2" />
      </div>

      <div className="login-left">
        <div className="login-brand">
          <BrandMark size={36} />
          <div>
            <div className="login-brand-name">Magazin</div>
            <div className="login-brand-sub">{t("Distribution OS")}</div>
          </div>
        </div>

        <div className="login-hero">
          <div className="login-eyebrow"><span className="dot" /> {t("Operations · live")}</div>
          <h1>{t("One platform.")}<br/>{accentLast(t("Three doors."))}</h1>
          <p>{t("Owners run the distribution business, staff handle approvals, invoicing, picking and delivery, and clients order from their own portal. Everyone works on the same live orders.")}</p>

          <div className="login-portals login-portals-3">
            <button type="button" className={`portal-card ${portal === "owner" ? "sel" : ""}`} onClick={() => choosePortal("owner")}>
              <div className="portal-ic"><Icon name="company" size={18} /></div>
              <div>
                <div className="portal-t">{t("Owner")}</div>
                <div className="portal-s">{t("Run the business")}</div>
              </div>
              {portal === "owner" && <div className="portal-check"><Icon name="check" size={11} /></div>}
            </button>
            <button type="button" className={`portal-card ${portal === "staff" ? "sel" : ""}`} onClick={() => choosePortal("staff")}>
              <div className="portal-ic"><Icon name="users" size={18} /></div>
              <div>
                <div className="portal-t">{t("Staff")}</div>
                <div className="portal-s">{t("Finance, warehouse, driver…")}</div>
              </div>
              {portal === "staff" && <div className="portal-check"><Icon name="check" size={11} /></div>}
            </button>
            <button type="button" className={`portal-card ${portal === "client" ? "sel" : ""}`} onClick={() => choosePortal("client")}>
              <div className="portal-ic"><Icon name="cart" size={18} /></div>
              <div>
                <div className="portal-t">{t("Client")}</div>
                <div className="portal-s">{t("Place & track orders")}</div>
              </div>
              {portal === "client" && <div className="portal-check"><Icon name="check" size={11} /></div>}
            </button>
          </div>

          {onDemo && (
            <button type="button" className="login-demo-btn" onClick={onDemo}>
              <span className="login-demo-play"><Icon name="play" size={12} /></span>
              {t("Watch the 60-second demo")}
              <span className="login-demo-hint">{t("no sign-in needed")}</span>
            </button>
          )}
        </div>

        <div className="login-foot">
          <span>© 2026 Magazin · <LegalLinks /></span>
          <LangSwitch />
        </div>
      </div>

      <div className="login-right">
        <LangSwitch className="login-lang-m" />
        <div className="login-card">
          {portal === "owner" && signupOpen ? (
            <div className="login-tabs">
              <button aria-pressed={mode === "signin"} onClick={() => setMode("signin")}>{t("Sign in")}</button>
              <button aria-pressed={mode === "signup"} onClick={() => setMode("signup")}>{t("Create workspace")}</button>
            </div>
          ) : (
            <div className="login-tabs">
              <button aria-pressed={true}>{portal === "staff" ? t("Staff sign in") : portal === "client" ? t("Client sign in") : t("Sign in")}</button>
            </div>
          )}

          <div style={{ padding: "22px 26px 26px" }}>
            <div className="login-pill">
              <Icon name={portal === "client" ? "cart" : "bolt"} size={12} />
              <span>{portal === "client" ? t("Welcome back") : portal === "staff" ? t("Your tasks are waiting") : (mode === "signin" ? t("Welcome back") : t("Set up your workspace"))}</span>
            </div>
            <h2 className="login-title">
              {accentLast(portal === "client"
                ? t("Sign in to order")
                : portal === "staff" ? t("Sign in as staff")
                : (mode === "signin" ? t("Sign in as Owner") : t("Create your workspace")))}
            </h2>
            <p className="login-sub">
              {portal === "client"
                ? t("Sign in with the login your supplier gave you to browse the catalog, place orders and track deliveries.")
                : portal === "staff" ? t("Use the login your manager sent you. You'll see the tasks for your role.")
                : (mode === "signin"
                    ? t("Run your orders, team, stock and invoices from one place.")
                    : t("Set up a new workspace in seconds. You'll be the Owner, starting empty: add your team, the businesses you supply and your products as you go."))}
            </p>

              <form onSubmit={submit} className="login-form">
                {portal === "owner" && mode === "signup" && (
                  <>
                    <Field label={t("Full name")} icon="user">
                      <input value={name} onChange={e => setName(e.target.value)} placeholder="Arta Krasniqi" required />
                    </Field>
                    <Field label={t("Company / workspace")} icon="company">
                      <input value={company} onChange={e => setCompany(e.target.value)} placeholder="Dardania Distribution SH.P.K." required />
                    </Field>
                  </>
                )}
                <Field label={portal === "client" ? t("Contact email") : t("Work email")} icon="user">
                  <input type="email" autoComplete="username" inputMode="email" autoCapitalize="off" value={email} onChange={e => setEmail(e.target.value)} required />
                </Field>
                <Field label={t("Password")} icon="lock">
                  {portal === "owner" && mode === "signup"
                    ? <input type="password" autoComplete="new-password" minLength={8} placeholder={t("At least 8 characters")} value={password} onChange={e => setPassword(e.target.value)} required />
                    : <input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} required />}
                </Field>
                {!(portal === "owner" && mode === "signup") && (
                  <div className="login-forgot">
                    <button type="button" className="login-link" onClick={() => setForgot(f => !f)} aria-expanded={forgot}>{t("Forgot password?")}</button>
                    {forgot && mailOn && <ForgotByEmail email={email} />}
                    {forgot && !mailOn && (
                      <div className="login-forgot-help">
                        {portal === "client"
                          ? t("Ask your supplier to reset it — they can issue a new temporary password from Businesses → Portal logins.")
                          : portal === "staff"
                          ? t("Ask the workspace owner to reset it — they can issue a new temporary password from Team.")
                          : t("Whoever runs your Magazin server can issue a new temporary password with: npm run reset-password -- your@email")}
                      </div>
                    )}
                  </div>
                )}

                {portal === "owner" && mode === "signup" && (
                  <label className="terms-check">
                    <input type="checkbox" checked={terms} onChange={e => setTerms(e.target.checked)} required />
                    <span>{t("I accept the Terms of service and the Privacy policy.")} <LegalLinks /></span>
                  </label>
                )}

                {err && (
                  <div className="hint-box" style={{ borderColor: "var(--danger, #c0392b)" }}>
                    <Icon name="alert" size={14} />
                    <div style={{ fontSize: 12.5 }}>{err}</div>
                  </div>
                )}

                <button type="submit" className="btn-accent btn btn-lg login-cta" disabled={busy}>
                  {busy ? t("Signing in…") : portal === "client" ? t("Enter client portal") : portal === "staff" ? t("Enter your workspace") : (mode === "signin" ? t("Continue to workspace") : t("Create workspace"))}
                  <Icon name="chevron" size={14} />
                </button>

              </form>

              {(serverOpen || offline || isApp()) && <ServerSetting open={serverOpen || offline} setOpen={setServerOpen} onConnected={checkSignup} />}
              <InstallButton />

              {DEMO_MODE && !(portal === "owner" && mode === "signup") && (
                <div className="login-demo-accts">
                  <div className="login-demo-hd"><span>{t("Demo accounts")}</span><small>{t("one click to sign in")}</small></div>
                  <div className="login-demo-list">
                    {DEMO_ACCOUNTS[portal].map(a => (
                      <button key={a.email} type="button" className="login-acct" disabled={busy} onClick={() => pickDemo(a)} aria-current={a.email === email || undefined}>
                        <span className="login-acct-av">{a.name.split(" ").map(w => w[0]).filter(c => /[A-Za-zÀ-ÿ]/.test(c)).slice(0, 2).join("")}</span>
                        <span className="login-acct-meta"><b>{a.name}</b><small>{portal === "client" ? `${a.place} · ${t(a.role)}` : [t(a.role), a.place].filter(Boolean).join(" · ")}</small></span>
                        <Icon name="chevron" size={12} />
                      </button>
                    ))}
                  </div>
                </div>
              )}

          </div>
        </div>
      </div>
    </div>
  );
}

// The last word of a heading in the serif accent ("Three <em>doors</em>."), in either language.
function accentLast(text: string) {
  const m = /^(.*\s)(\S+?)([.!?]?)$/.exec(text);
  return m ? <>{m[1]}<em>{m[2]}</em>{m[3]}</> : text;
}

// Addresses to try for what was typed: as written, then a computer's local
// address on the Magazin port (3001) when none was given, and the Android
// emulator's name for the host computer (10.0.2.2) instead of "localhost".
function serverCandidates(input: string, android = nativePlatform() === "android"): string[] {
  const s = input.trim().replace(/\/+$/, "");
  const out = [s];
  const local = /^(https?:\/\/)?(localhost|127\.0\.0\.1|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/i.exec(s);
  if (local) out.push(`${s}:3001`);
  for (const c of [...out]) if (android && /^(https?:\/\/)?(localhost|127\.0\.0\.1)(:|$)/i.test(c)) out.push(c.replace(/localhost|127\.0\.0\.1/i, "10.0.2.2"));
  return [...new Set(out)];
}

// Which Magazin server this app talks to — set once on a phone, then remembered.
export function ServerSetting({ open, setOpen, onConnected }: { open: boolean; setOpen: (v: boolean) => void; onConnected?: () => void }) {
  const [value, setValue] = React.useState(api.base.startsWith("/") ? "" : api.base);
  const [state, setState] = React.useState<"idle" | "checking" | "ok" | "bad" | "insecure" | "invalid">("idle");
  const host = api.base.startsWith("/") ? t("this site") : api.base.replace(/^https?:\/\//, "");
  const save = async (e) => {
    e.preventDefault();
    // https anywhere; plain http only to this computer or the local network (server-policy.ts).
    const problem = serverAddressProblem(normalizeServer(value));
    if (problem) { setState(problem); return; }
    setState("checking");
    let good = "";
    for (const c of serverCandidates(value)) if (await api.ping(c)) { good = c; break; }
    setState(good ? "ok" : "bad");
    if (good) { api.setServer(good); setValue(good); onConnected?.(); setTimeout(() => setOpen(false), 600); }
  };
  if (!open) return (
    <div className="login-server">
      <Icon name="globe" size={12} /><span>{t("Server:")} <b>{host}</b></span>
      <button type="button" className="login-link" onClick={() => setOpen(true)}>{t("Change")}</button>
    </div>
  );
  return (
    <form className="login-server login-server-open" onSubmit={save}>
      <div className="login-server-hd"><Icon name="globe" size={13} /><b>{t("Server address")}</b><small>{t("from your supplier or IT")}</small></div>
      <div className="login-server-row">
        <input value={value} onChange={e => { setValue(e.target.value); setState("idle"); }} placeholder="magazin.yourcompany.com" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} required />
        <button type="submit" className="btn" disabled={state === "checking"}>{state === "checking" ? t("Checking…") : t("Connect")}</button>
      </div>
      {state === "bad" && <div className="login-server-msg bad">{t("No Magazin server answered at that address.")}</div>}
      {state === "insecure" && <div className="login-server-msg bad">{t("Use an https:// address. Plain http:// only works for a server on this computer or your local network.")}</div>}
      {state === "invalid" && <div className="login-server-msg bad">{t("That is not a server address.")}</div>}
      {state === "ok" && <div className="login-server-msg ok"><Icon name="check" size={11} /> {t("Connected")}</div>}
    </form>
  );
}

// "Forgot password?" on a server that sends email: one field, then "check your inbox".
// The answer is the same whether or not the email has a login.
export function ForgotByEmail({ email: initial }: { email: string }) {
  const [email, setEmail] = React.useState(initial);
  const [state, setState] = React.useState<"idle" | "sending" | "sent" | "error">("idle");
  const [msg, setMsg] = React.useState("");
  const send = async () => {
    setState("sending");
    try { await api.forgotPassword(email.trim()); setState("sent"); }
    catch (ex) {
      setState("error");
      setMsg(ex?.code === "TOO_MANY_ATTEMPTS" ? t("Too many attempts. Try again in a few minutes.") : ex?.status === 0 ? t("Can't reach the Magazin server. Check your connection or the server address.") : t("The email could not be sent. Try again."));
    }
  };
  if (state === "sent") return (
    <div className="login-forgot-help" role="status">
      <b>{t("Check your email")}</b><br />
      {t("If {email} has a Magazin login, we sent it a link to set a new password. The link works for 30 minutes. Look in spam too.", { email: email.trim() })}
    </div>
  );
  return (
    <div className="login-forgot-help">
      <div>{t("Type your email and we'll send you a link to set a new password.")}</div>
      <div className="login-server-row">
        {/* Inside the sign-in form: Enter sends the link instead of signing in. */}
        <input type="email" inputMode="email" autoCapitalize="off" aria-label={t("Email")} value={email} onChange={e => setEmail(e.target.value)}
               onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (email.includes("@")) send(); } }} />
        <button type="button" className="btn" disabled={state === "sending" || !email.includes("@")} onClick={send}>{state === "sending" ? t("Sending…") : t("Send link")}</button>
      </div>
      {state === "error" && <div className="login-server-msg bad">{msg}</div>}
    </div>
  );
}

function Field({ label, icon, children }) {
  return (
    <label className="login-field">
      <span className="login-lbl">{label}</span>
      <div className="login-inp">
        <Icon name={icon} size={13} />
        {children}
      </div>
    </label>
  );
}

export { LoginScreen };
