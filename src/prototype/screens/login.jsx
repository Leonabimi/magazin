// screens/login.jsx

import * as React from 'react'
import api from '../../api.js'
import { Icon } from '../ui.jsx'

function LoginScreen({ onLogin, onDemo, businesses = [], employees = [] }) {
  const [portal, setPortal] = React.useState("owner"); // owner | client | staff
  const [email, setEmail] = React.useState("owner@northwind.test");
  const [password, setPassword] = React.useState("NW-pass-2026");
  const [mode, setMode] = React.useState("signin");
  const [name, setName] = React.useState("");
  const [company, setCompany] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState(null);

  // Picking a door pre-fills that door's demo account.
  const choosePortal = (p) => {
    setPortal(p); setErr(null);
    if (p === "client") {
      setEmail("client+c-005@nw.test"); setPassword("NWclient-2026");
    } else if (p === "staff") {
      setEmail("marc@northwind.test"); setPassword("grove-4299");
    } else {
      setEmail("owner@northwind.test"); setPassword("NW-pass-2026");
    }
  };

  // Build the prototype user object from a live /auth/login + /me response.
  async function liveUser() {
    if (portal === "owner" && mode === "signup") {
      const r = await api.signup(email, password, name || "Owner", company || "My Distribution Co.");
      return { type: "owner", live: true, email, name: r.user.name, company: r.workspace.name, role: "owner", permissions: [] };
    }
    await api.login(email, password, portal);
    const me = await api.me();
    const base = { live: true, email, role: me.role, permissions: me.permissions || [] };
    if (me.memberType === "client_user") {
      let biz = me.business ? { ...me.business } : null;
      try {
        const all = await api.businesses();
        const full = all.find(b => b.id === me.business?.id);
        if (full) biz = full;
      } catch {}
      return { ...base, type: "client", biz: biz || { id: me.business?.id, name: me.business?.name || "Client", color: "#A8552B" } };
    }
    if (me.memberType === "employee") {
      return { ...base, type: "staff", emp: { name: me.user.name, email: me.user.email, role: me.role } };
    }
    return { ...base, type: "owner", name: me.user.name, company: me.workspace?.name || "Workspace" };
  }

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const u = await liveUser();
      onLogin(u);
    } catch (ex) {
      // Network unreachable → fall back to the offline demo (seed data).
      if (ex && ex.status === 0) {
        if (portal === "client") {
          const biz = businesses.find(b => b.email === email.toLowerCase()) || businesses[0];
          onLogin({ type: "client", email, biz });
        } else if (portal === "staff") {
          const emp = employees.find(e => e.email === email.toLowerCase()) || employees[0];
          onLogin({ type: "staff", email, emp });
        } else {
          onLogin({
            type: "owner", email,
            name: name || email.split("@")[0].replace(/[._-]/g, " ").replace(/\b\w/g, c => c.toUpperCase()),
            company: company || "My Distribution Co.",
          });
        }
        return;
      }
      setErr(ex && ex.code === "UNAUTHORIZED" ? "Invalid email or password." : (ex.message || "Sign-in failed."));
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
          <div className="sb-mark" style={{ width: 36, height: 36, fontSize: 17, borderRadius: 10 }}>M</div>
          <div>
            <div style={{ fontWeight: 600, fontSize: 17, letterSpacing: "-0.01em" }}>Magazin</div>
            <div className="mono" style={{ fontSize: 10.5, color: "var(--ink-3)", letterSpacing: "0.06em", textTransform: "uppercase" }}>Distribution OS · v3.2</div>
          </div>
        </div>

        <div className="login-hero">
          <div className="login-eyebrow"><span className="dot" /> Operations · live</div>
          <h1>One platform.<br/>Two <em>doors</em>.</h1>
          <p>
            Suppliers run their distribution from the Owner workspace.
            Their clients place orders from the Client portal —
            both live in the same system, perfectly in sync.
          </p>

          <div className="login-portals login-portals-3">
            <button type="button" className={`portal-card ${portal === "owner" ? "sel" : ""}`} onClick={() => choosePortal("owner")}>
              <div className="portal-ic"><Icon name="company" size={18} /></div>
              <div>
                <div className="portal-t">Owner</div>
                <div className="portal-s">Run the OS</div>
              </div>
              {portal === "owner" && <div className="portal-check"><Icon name="check" size={11} /></div>}
            </button>
            <button type="button" className={`portal-card ${portal === "staff" ? "sel" : ""}`} onClick={() => choosePortal("staff")}>
              <div className="portal-ic"><Icon name="users" size={18} /></div>
              <div>
                <div className="portal-t">Staff</div>
                <div className="portal-s">Finance, warehouse, driver…</div>
              </div>
              {portal === "staff" && <div className="portal-check"><Icon name="check" size={11} /></div>}
            </button>
            <button type="button" className={`portal-card ${portal === "client" ? "sel" : ""}`} onClick={() => choosePortal("client")}>
              <div className="portal-ic"><Icon name="cart" size={18} /></div>
              <div>
                <div className="portal-t">Client</div>
                <div className="portal-s">Place &amp; track orders</div>
              </div>
              {portal === "client" && <div className="portal-check"><Icon name="check" size={11} /></div>}
            </button>
          </div>

          {onDemo && (
            <button type="button" className="login-demo-btn" onClick={onDemo}>
              <span className="login-demo-play"><Icon name="play" size={12} /></span>
              Watch the 60-second demo
              <span className="login-demo-hint">no sign-in needed</span>
            </button>
          )}
        </div>

        <div className="login-foot">
          <span>© 2026 Magazin</span><span>·</span><a>Privacy</a><a>Terms</a><a>Status</a>
        </div>
      </div>

      <div className="login-right">
        <div className="login-card">
          {portal === "owner" ? (
            <div className="login-tabs">
              <button aria-pressed={mode === "signin"} onClick={() => setMode("signin")}>Sign in</button>
              <button aria-pressed={mode === "signup"} onClick={() => setMode("signup")}>Create workspace</button>
            </div>
          ) : (
            <div className="login-tabs">
              <button aria-pressed={true}>Client sign in</button>
            </div>
          )}

          <div style={{ padding: "22px 26px 26px" }}>
            <div className="login-pill">
              <Icon name={portal === "client" ? "cart" : "bolt"} size={12} />
              <span>{portal === "client" ? "Welcome back, partner" : (mode === "signin" ? "Welcome back" : "Set up your distribution OS")}</span>
            </div>
            <h2 className="login-title">
              {portal === "client"
                ? <>Sign in to <em>order</em></>
                : (mode === "signin" ? <>Sign in as <em>Owner</em></> : <>Create your <em>workspace</em></>)}
            </h2>
            <p className="login-sub">
              {portal === "client"
                ? "Sign in with the login your supplier gave you to browse the catalog, place orders and track deliveries."
                : (mode === "signin"
                    ? "You'll start with an empty workspace — add your team, businesses you supply, and products as you go."
                    : "Spin up a fresh workspace in seconds. You'll be the Owner and can invite anyone after.")}
            </p>

              <form onSubmit={submit} className="login-form">
                {portal === "owner" && mode === "signup" && (
                  <>
                    <Field label="Full name" icon="user">
                      <input value={name} onChange={e => setName(e.target.value)} placeholder="Anna Vidal" required />
                    </Field>
                    <Field label="Company / workspace" icon="company">
                      <input value={company} onChange={e => setCompany(e.target.value)} placeholder="Distribucions Vela SL" required />
                    </Field>
                  </>
                )}
                <Field label={portal === "client" ? "Contact email" : "Work email"} icon="msg">
                  <input type="email" value={email} onChange={e => setEmail(e.target.value)} required />
                </Field>
                <Field label="Password" icon="settings">
                  <input type="password" value={password} onChange={e => setPassword(e.target.value)} required />
                </Field>

                {err && (
                  <div className="hint-box" style={{ borderColor: "var(--danger, #c0392b)" }}>
                    <Icon name="alert" size={14} />
                    <div style={{ fontSize: 12.5 }}>{err}</div>
                  </div>
                )}

                <button type="submit" className="btn-accent btn btn-lg login-cta" disabled={busy}>
                  {busy ? "Signing in…" : portal === "client" ? "Enter client portal" : portal === "staff" ? "Enter your workspace" : (mode === "signin" ? "Continue to workspace" : "Create workspace")}
                  <Icon name="chevron" size={14} />
                </button>

                {portal === "owner" && (<>
                  <div className="login-divider"><span>or</span></div>
                  <button type="button" className="btn btn-lg login-sso"><span className="sso-g">G</span>Continue with Google</button>
                </>)}
              </form>

            <div className="login-meta">
              <Icon name="check" size={11} /> SOC 2 Type II
              <span className="sep">·</span>
              <Icon name="check" size={11} /> GDPR
              <span className="sep">·</span>
              <Icon name="check" size={11} /> 2FA enforced
            </div>
          </div>
        </div>
      </div>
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
