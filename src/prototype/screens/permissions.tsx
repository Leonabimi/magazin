// screens/permissions.tsx — Owner view of roles & permissions.
// Reads GET /roles, i.e. exactly the grants the server enforces
// (backend/src/permissions.ts), plus real member counts from GET /team.

import * as React from 'react'
import api from '../../api.ts'
import { EmptyState, PageHead } from './shared.tsx'
import { Avatar, Icon } from '../ui.tsx'
import { mzApp, toast } from '../runtime.ts'
import { AuditLogScreen } from './audit.tsx'
import { matches } from '../format.ts'
import { t, tn } from '../../i18n.ts'

const ROLE_META = {
  owner:     { sub: t("Runs the workspace"),   color: "linear-gradient(135deg,#2E3B6B,#6B7AB8)" },
  manager:   { sub: t("Approves orders"),      color: "linear-gradient(135deg,#3B82F6,#1E3A8A)" },
  finance:   { sub: t("Invoices & payments"),  color: "linear-gradient(135deg,#10B981,#065F46)" },
  warehouse: { sub: t("Picks & stock"),        color: "linear-gradient(135deg,#A855F7,#581C87)" },
  driver:    { sub: t("Delivers orders"),      color: "linear-gradient(135deg,#F59E0B,#92400E)" },
  client:    { sub: t("Shop / bar login"),     color: "linear-gradient(135deg,#A8552B,#56291A)" },
};
const initials2 = (name) => name.split(" ").map(s => s[0]).slice(0, 2).join("");

function PermissionsScreen({ onNav }: { onNav?: (route: string) => void } = {}) {
  const live = !!mzApp.current?.live;
  const [data, setData] = React.useState(null);
  const [err, setErr] = React.useState(null);
  const [selected, setSelected] = React.useState("manager");
  const [query, setQuery] = React.useState("");
  const [view, setView] = React.useState("perms");

  React.useEffect(() => {
    if (!live) return;
    let alive = true;
    // Client logins live per business, so gather them for the Client role's member list.
    const clientLogins = api.businesses()
      .then(bs => Promise.all(bs.map(b => api.contacts(b.id).then(cs => cs.map(c => ({ ...c, email: `${c.email} · ${b.name}` }))).catch(() => []))))
      .then(lists => lists.flat());
    Promise.all([api.roles(), api.get('/roles').then(r => r.permissions), api.team(), clientLogins])
      .then(([roles, permissions, team, clients]) => { if (alive) setData({ roles, permissions, team, clients }); })
      .catch(ex => { if (alive) setErr(t(ex.message || "Could not load roles")); });
    return () => { alive = false; };
  }, [live]);

  const head = (actions = null) => <PageHead title={t("Roles & permissions")} sub={t("What each role can do — enforced by the server on every request")} actions={actions} />;
  if (!live) return (<>{head()}<div className="page-body"><EmptyState icon="settings" title={t("Roles need the live backend")} body={t("Sign in against the server to see the enforced permission set.")} /></div></>);
  if (err) return (<>{head()}<div className="page-body"><EmptyState icon="alert" title={t("Couldn't load roles")} body={err} /></div></>);
  if (!data) return (<>{head()}<div className="page-body"><div className="fmeta">{t("Loading…")}</div></div></>);

  const { roles, permissions, team, clients } = data;
  const groups: { g: string; perms: { id: string; name: string; group: string }[] }[] =
    [...new Set<string>(permissions.map(p => p.group))].map(g => ({ g, perms: permissions.filter(p => p.group === g) }));
  const members = (key) => key === "owner"
    ? team.filter(m => m.member_type === "owner" || m.role_key === "owner")
    : key === "client" ? clients
    : team.filter(m => m.role_key === key && m.status !== "disabled");
  const role = roles.find(r => r.key === selected) || roles[0];
  const granted = new Set(role.permissions);
  const q = query.trim().toLowerCase();
  const shownGroups = groups.map(g => ({ ...g, perms: g.perms.filter(p => matches(q, p.name, t(p.name), p.id)) })).filter(g => g.perms.length);
  const meta = ROLE_META[role.key] || { sub: "", color: "var(--accent)" };
  const roleMembers = members(role.key);

  const exportPolicy = () => {
    const policy = Object.fromEntries(roles.map(r => [r.key, { name: r.name, permissions: r.permissions }]));
    const blob = new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), permissions, roles: policy }, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = "magazin-roles-policy.json"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast(t("Policy exported as JSON"), { kind: "ok" });
  };

  return (<>
    {head(<>
      {onNav && <button className="btn" onClick={() => onNav("audit")}><Icon name="history" size={13} />{t("Audit log")}</button>}
      <button className="btn" onClick={exportPolicy}><Icon name="download" />{t("Export policy")}</button>
    </>)}
    <div className="page-body">
      <div className="perm-layout" style={{ display: "grid", gridTemplateColumns: "280px minmax(0, 1fr)", gap: 16 }}>
        <div className="card" style={{ display: "flex", flexDirection: "column" }}>
          <div className="card-hd"><h3>{t("Roles")}</h3><span className="meta">{roles.length}</span></div>
          <div style={{ padding: 6 }}>
            {roles.map(r => {
              const n = members(r.key).length;
              return (
                <div key={r.key} onClick={() => { setSelected(r.key); setView("perms"); }} className="role-item" data-sel={r.key === role.key}
                  role="button" tabIndex={0} aria-pressed={r.key === role.key}
                  onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setSelected(r.key); setView("perms"); } }}>
                  <div className="role-av" style={{ background: ROLE_META[r.key]?.color }}>{initials2(r.name)}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 550, fontSize: 13.5 }}>{t(r.name)}</div>
                    <div style={{ fontSize: 12, color: "var(--ink-3)" }}>{ROLE_META[r.key]?.sub} · {r.key === "client" ? tn(n, "1 login", "{n} logins") : tn(n, "1 member", "{n} members")}</div>
                  </div>
                  <div className="mono" style={{ fontSize: 11, color: "var(--ink-3)" }}>{r.permissions.length}/{permissions.length}</div>
                </div>
              );
            })}
          </div>
          <div className="fmeta" style={{ padding: "10px 14px", borderTop: "1px solid var(--line-2)", margin: 0 }}>
            <span>{t("Assign roles from")} <b>{t("Team")}</b> {t("when inviting or editing someone.")}</span>
          </div>
        </div>

        <div className="card" style={{ overflow: "hidden" }}>
          <div className="role-hero">
            <div className="role-hero-av" style={{ background: meta.color }}>{initials2(role.name)}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <h2 style={{ margin: 0, fontSize: 22, fontWeight: 650, letterSpacing: "-0.02em" }}>{t(role.name)}</h2>
              <div style={{ color: "var(--ink-3)", fontSize: 13, marginTop: 2 }}>{meta.sub} · {role.key === "client" ? tn(roleMembers.length, "1 login", "{n} logins") : tn(roleMembers.length, "1 member", "{n} members")}</div>
            </div>
            <div className="role-hero-stats">
              <div><div className="lbl">{t("Granted")}</div><div className="val">{role.permissions.length}<small>/{permissions.length}</small></div></div>
              <div><div className="lbl">{t("Coverage")}</div><div className="val">{Math.round(role.permissions.length / permissions.length * 100)}<small>%</small></div></div>
            </div>
          </div>

          <div style={{ padding: "12px 20px", borderBottom: "1px solid var(--line)", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            {view === "perms" && <div className="search" style={{ width: 280, maxWidth: "100%" }}><Icon name="search" size={13} /><input placeholder={t("Search permissions…")} value={query} onChange={e => setQuery(e.target.value)} /></div>}
            <span style={{ flex: 1 }} />
            <div className="seg">
              <button aria-pressed={view === "perms"} onClick={() => setView("perms")}>{t("Permissions")}</button>
              <button aria-pressed={view === "users"} onClick={() => setView("users")}>{t("Members")} ({roleMembers.length})</button>
              <button aria-pressed={view === "activity"} onClick={() => setView("activity")}>{t("Team activity")}</button>
            </div>
          </div>

          <div style={{ padding: "8px 20px 24px" }}>
            {view === "perms" && (<>
              {role.key === "owner" && <div className="banner-ok"><Icon name="check" size={14} /><div><b>{t("Owner has every permission.")}</b> {t("The owner role can't be restricted.")}</div></div>}
              {shownGroups.map(group => {
                const n = group.perms.filter(p => granted.has(p.id)).length;
                return (
                  <div key={group.g} className="perm-group">
                    <div className="perm-group-hd">
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 13.5 }}>{t(group.g)}</div>
                        <div style={{ fontSize: 12, color: "var(--ink-3)" }}>{t("{n} of {total} granted", { n, total: group.perms.length })}</div>
                      </div>
                    </div>
                    <div className="perm-grid">
                      {group.perms.map(p => {
                        const on = granted.has(p.id);
                        return (
                          <div key={p.id} className={`perm-row ${on ? "on" : ""}`} data-locked="true" title={on ? t("Granted") : t("Not granted")}>
                            <div className={`toggle ${on ? "on" : ""}`}><div className="knob" /></div>
                            <div style={{ flex: 1 }}>
                              <div style={{ fontSize: 13, fontWeight: 500 }}>{t(p.name)}</div>
                              <div className="mono" style={{ fontSize: 11, color: "var(--ink-4)" }}>{p.id}</div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </>)}

            {view === "users" && (roleMembers.length === 0
              ? <div className="fempty">{t("Nobody has this role yet.")}{role.key !== "client" && role.key !== "owner" && onNav ? <> <button className="btn btn-sm" style={{ marginLeft: 8 }} onClick={() => onNav("employees")}>{t("Invite someone")}</button></> : null}</div>
              : <div className="rank-list" style={{ marginTop: 8 }}>
                  {roleMembers.map(m => (
                    <div key={m.id} className="rank-item">
                      <Avatar name={m.name} size={30} />
                      <span className="rank-txt"><b>{m.name}</b><small>{m.email}</small></span>
                      <span className="pill">{t(m.status === "invited" ? "Invite sent" : m.status === "disabled" ? "Disabled" : "Active")}</span>
                    </div>
                  ))}
                </div>)}

            {view === "activity" && <div style={{ marginTop: 8 }}><AuditLogScreen embedded /></div>}
          </div>
        </div>
      </div>

      <div className="card" style={{ marginTop: 16, overflow: "hidden" }}>
        <div className="card-hd"><h3>{t("Compare roles")}</h3><span className="meta">{t("All permissions × all roles")}</span></div>
        <div style={{ overflow: "auto" }}>
          <table className="tbl matrix">
            <thead><tr><th>{t("Permission")}</th>{roles.map(r => <th key={r.key} style={{ textAlign: "center" }}>{t(r.name)}</th>)}</tr></thead>
            <tbody>
              {permissions.map(p => (
                <tr key={p.id}>
                  <td><div style={{ fontSize: 13 }}>{t(p.name)}</div><div className="mono" style={{ fontSize: 11, color: "var(--ink-4)" }}>{p.id}</div></td>
                  {roles.map(r => <td key={r.key} style={{ textAlign: "center" }}>{r.permissions.includes(p.id) ? <span className="mx-on"><Icon name="check" size={12} /></span> : <span className="mx-off">—</span>}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </>);
}

export { PermissionsScreen };
