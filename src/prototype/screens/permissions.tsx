// screens/permissions.jsx — Owner-only role & permission editor

import * as React from 'react'
import { Icon } from '../ui.tsx'
import { activity, toast } from '../runtime.ts'

const PERM_GROUPS = [
  {
    g: "Inventory",
    perms: [
      { id: "inv.view",   name: "View inventory" },
      { id: "inv.edit",   name: "Edit products & SKUs" },
      { id: "inv.receive",name: "Receive stock" },
      { id: "inv.adjust", name: "Adjust counts / write-off" },
      { id: "inv.move",   name: "Warehouse transfers" },
    ],
  },
  {
    g: "Orders",
    perms: [
      { id: "ord.view",    name: "View orders" },
      { id: "ord.create",  name: "Create orders" },
      { id: "ord.approve", name: "Approve orders" },
      { id: "ord.refund",  name: "Refund / credit note" },
      { id: "ord.discount",name: "Apply discounts" },
    ],
  },
  {
    g: "Finance",
    perms: [
      { id: "fin.view",   name: "View finance dashboard" },
      { id: "fin.invoice",name: "Issue invoices" },
      { id: "fin.payment",name: "Record payments" },
      { id: "fin.vat",    name: "Export VAT reports" },
      { id: "fin.credit", name: "Edit credit limits" },
    ],
  },
  {
    g: "Logistics",
    perms: [
      { id: "log.view",  name: "View dispatch board" },
      { id: "log.assign",name: "Assign drivers" },
      { id: "log.route", name: "Edit routes" },
      { id: "log.fleet", name: "Manage vehicles" },
    ],
  },
  {
    g: "People & Admin",
    perms: [
      { id: "adm.users",   name: "Create / disable users" },
      { id: "adm.roles",   name: "Edit roles & permissions" },
      { id: "adm.audit",   name: "View audit log" },
      { id: "adm.billing", name: "Manage billing & plan" },
      { id: "adm.api",     name: "Manage API keys" },
    ],
  },
];

const ROLE_DEFS = [
  { id: "owner",     name: "Owner",            sub: "Super admin",          color: "linear-gradient(135deg,#2E3B6B,#6B7AB8)", count: 1,  builtin: true },
  { id: "manager",   name: "General Manager",  sub: "Operations lead",      color: "linear-gradient(135deg,#B8541C,#6E3110)", count: 3,  builtin: true },
  { id: "finance",   name: "Finance",          sub: "Accountant",           color: "linear-gradient(135deg,#2F7A3D,#1A4422)", count: 2,  builtin: true },
  { id: "warehouse", name: "Warehouse",        sub: "Picker / packer",      color: "linear-gradient(135deg,#7A4A6E,#3F2538)", count: 12, builtin: true },
  { id: "driver",    name: "Driver",           sub: "Delivery staff",       color: "linear-gradient(135deg,#3F5A8C,#1A2A4A)", count: 8,  builtin: true },
  { id: "client",    name: "Client portal",    sub: "External customer",    color: "linear-gradient(135deg,#A8552B,#56291A)", count: 142,builtin: true },
];

const DEFAULTS: Record<string, '*' | string[]> = {
  owner:     "*",
  manager:   ["inv.view","inv.edit","inv.receive","inv.adjust","inv.move","ord.view","ord.create","ord.approve","ord.discount","fin.view","log.view","log.assign","log.route","adm.audit"],
  finance:   ["inv.view","ord.view","ord.refund","fin.view","fin.invoice","fin.payment","fin.vat","fin.credit","adm.audit"],
  warehouse: ["inv.view","inv.receive","inv.adjust","ord.view","log.view"],
  driver:    ["ord.view","log.view"],
  client:    ["ord.view","ord.create"],
};

/** role id → permission id → granted */
type Matrix = Record<string, Record<string, boolean>>
type PermGroup = (typeof PERM_GROUPS)[number]

function PermissionsScreen() {
  const allPerms = PERM_GROUPS.flatMap(g => g.perms.map(p => p.id));
  const [matrix, setMatrix] = React.useState<Matrix>(() => {
    const m: Matrix = {};
    ROLE_DEFS.forEach(r => {
      m[r.id] = {};
      const d = DEFAULTS[r.id];
      allPerms.forEach(p => { m[r.id][p] = d === "*" || d.includes(p); });
    });
    return m;
  });
  const [selectedRole, setSelectedRole] = React.useState("manager");
  const [query, setQuery] = React.useState("");
  const [dirty, setDirty] = React.useState(false);

  const toggle = (role: string, perm: string) => {
    setMatrix(prev => ({ ...prev, [role]: { ...prev[role], [perm]: !prev[role][perm] } }));
    setDirty(true);
  };
  const toggleGroup = (role: string, group: PermGroup, on: boolean) => {
    setMatrix(prev => {
      const next = { ...prev[role] };
      group.perms.forEach(p => { next[p.id] = on; });
      return { ...prev, [role]: next };
    });
    setDirty(true);
  };

  const role = ROLE_DEFS.find(r => r.id === selectedRole) ?? ROLE_DEFS[1];
  const filteredGroups = PERM_GROUPS.map(g => ({ ...g, perms: g.perms.filter(p => query === "" || p.name.toLowerCase().includes(query.toLowerCase())) })).filter(g => g.perms.length);
  const grantedCount = allPerms.filter(p => matrix[selectedRole][p]).length;

  return (
    <>
      <div className="page-hd">
        <div>
          <h1>
            Roles <span style={{ fontFamily: "var(--serif)", fontStyle: "italic", fontWeight: 400, color: "var(--ink-3)" }}>&amp;</span> permissions
          </h1>
          <div className="sub">Owner-only · {ROLE_DEFS.length} roles · {allPerms.length} capabilities · Last saved 2h ago</div>
        </div>
        <div className="actions">
          <button className="btn"><Icon name="history" size={13} />Audit history</button>
          <button className="btn"><Icon name="download" />Export policy</button>
          {dirty && (
            <button className="btn-accent btn" onClick={() => {
              // In production this would PUT the matrix to
              // /workspace/roles/:id/permissions. Here we just clear the dirty
              // flag and emit a toast + activity event so the UI signals success.
              setDirty(false);
              toast("Permission changes saved", { kind: "ok" });
              activity("Role permissions updated", "info");
            }}><Icon name="check" size={13} />Save changes</button>
          )}
        </div>
      </div>

      <div className="page-body">
        <div className="perm-layout" style={{ display: "grid", gridTemplateColumns: "280px minmax(0, 1fr)", gap: 16 }}>

          {/* Role list */}
          <div className="card" style={{ display: "flex", flexDirection: "column" }}>
            <div className="card-hd">
              <h3>Roles</h3>
              <span className="meta">{ROLE_DEFS.length}</span>
              <div className="actions">
                <button className="btn btn-sm btn-ghost"><Icon name="plus" size={12} /></button>
              </div>
            </div>
            <div style={{ padding: 6 }}>
              {ROLE_DEFS.map(r => {
                const cnt = allPerms.filter(p => matrix[r.id][p]).length;
                const isSel = r.id === selectedRole;
                return (
                  <div key={r.id} onClick={() => setSelectedRole(r.id)} className="role-item" data-sel={isSel}>
                    <div className="role-av" style={{ background: r.color }}>{r.name.split(" ").map(s => s[0]).slice(0,2).join("")}</div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <span style={{ fontWeight: 500, fontSize: 13 }}>{r.name}</span>
                        {r.builtin && <span className="pill" style={{ height: 16, fontSize: 9.5, padding: "0 5px" }}>system</span>}
                      </div>
                      <div style={{ fontSize: 11, color: "var(--ink-3)" }}>{r.sub} · {r.count} user{r.count === 1 ? "" : "s"}</div>
                    </div>
                    <div className="mono" style={{ fontSize: 10.5, color: "var(--ink-3)", textAlign: "right" }}>
                      {r.id === "owner" ? "ALL" : `${cnt}/${allPerms.length}`}
                    </div>
                  </div>
                );
              })}
            </div>
            <div style={{ padding: 10, borderTop: "1px solid var(--line)" }}>
              <button className="btn" style={{ width: "100%" }}><Icon name="plus" />New custom role</button>
            </div>
          </div>

          {/* Permission editor */}
          <div className="card" style={{ overflow: "hidden" }}>
            <div className="role-hero">
              <div className="role-hero-av" style={{ background: role.color }}>{role.name.split(" ").map(s => s[0]).slice(0,2).join("")}</div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <h2 style={{ margin: 0, fontSize: 22, fontWeight: 600, letterSpacing: "-0.02em" }}>{role.name}</h2>
                  {role.builtin && <span className="pill">System role</span>}
                </div>
                <div style={{ color: "var(--ink-3)", fontSize: 13, marginTop: 2 }}>{role.sub} · {role.count} active user{role.count === 1 ? "" : "s"}</div>
              </div>
              <div className="role-hero-stats">
                <div><div className="lbl">Granted</div><div className="val">{role.id === "owner" ? allPerms.length : grantedCount}<small>/{allPerms.length}</small></div></div>
                <div><div className="lbl">Coverage</div><div className="val">{Math.round((role.id === "owner" ? 100 : grantedCount / allPerms.length * 100))}<small>%</small></div></div>
              </div>
            </div>

            <div style={{ padding: "12px 20px", borderBottom: "1px solid var(--line)", display: "flex", gap: 10, alignItems: "center" }}>
              <div className="search" style={{ width: 280 }}>
                <Icon name="search" size={13} />
                <input placeholder="Search permissions…" value={query} onChange={e => setQuery(e.target.value)} />
              </div>
              <span style={{ flex: 1 }} />
              <div className="seg">
                <button aria-pressed>Permissions</button>
                <button>Users</button>
                <button>Activity</button>
              </div>
            </div>

            <div style={{ padding: "8px 20px 24px" }}>
              {role.id === "owner" && (
                <div className="banner-ok">
                  <Icon name="check" size={14} />
                  <div>
                    <b>Owner has unrestricted access.</b> This role bypasses all permission checks and cannot be edited — only transferred. <a>Transfer ownership →</a>
                  </div>
                </div>
              )}

              {filteredGroups.map(group => {
                const groupPerms = group.perms;
                const granted = groupPerms.filter(p => matrix[selectedRole][p.id]).length;
                const allOn = granted === groupPerms.length;
                return (
                  <div key={group.g} className="perm-group">
                    <div className="perm-group-hd">
                      <div>
                        <div style={{ fontWeight: 600, fontSize: 13.5 }}>{group.g}</div>
                        <div style={{ fontSize: 11.5, color: "var(--ink-3)", fontFamily: "var(--mono)" }}>{granted}/{groupPerms.length} granted</div>
                      </div>
                      <button className="btn btn-sm btn-ghost" onClick={() => toggleGroup(selectedRole, group, !allOn)} disabled={role.id === "owner"}>
                        {allOn ? "Clear all" : "Grant all"}
                      </button>
                    </div>
                    <div className="perm-grid">
                      {groupPerms.map(p => {
                        const on = role.id === "owner" || matrix[selectedRole][p.id];
                        return (
                          <label key={p.id} className={`perm-row ${on ? "on" : ""}`} data-locked={role.id === "owner" ? "true" : "false"}>
                            <div className={`toggle ${on ? "on" : ""}`}>
                              <div className="knob" />
                            </div>
                            <div style={{ flex: 1 }}>
                              <div style={{ fontSize: 13, fontWeight: 500 }}>{p.name}</div>
                              <div className="mono" style={{ fontSize: 10.5, color: "var(--ink-4)" }}>{p.id}</div>
                            </div>
                            <input type="checkbox" checked={on} onChange={() => toggle(selectedRole, p.id)} disabled={role.id === "owner"} style={{ display: "none" }} />
                          </label>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Compare matrix */}
        <div className="card" style={{ marginTop: 16, overflow: "hidden" }}>
          <div className="card-hd">
            <h3>Compare roles</h3>
            <span className="meta">Read-only · Quick overview</span>
          </div>
          <div style={{ overflow: "auto" }}>
            <table className="tbl matrix">
              <thead>
                <tr>
                  <th style={{ minWidth: 240 }}>Capability</th>
                  {ROLE_DEFS.map(r => (
                    <th key={r.id} style={{ textAlign: "center", minWidth: 90 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, justifyContent: "center" }}>
                        <span className="role-av" style={{ background: r.color, width: 18, height: 18, fontSize: 9 }}>{r.name[0]}</span>
                        {r.name.split(" ")[0]}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {PERM_GROUPS.flatMap(g => [
                  <tr key={`h-${g.g}`} className="mx-group"><td colSpan={ROLE_DEFS.length + 1}>{g.g}</td></tr>,
                  ...g.perms.map(p => (
                    <tr key={p.id}>
                      <td>{p.name} <span className="mono" style={{ color: "var(--ink-4)", fontSize: 10.5, marginLeft: 6 }}>{p.id}</span></td>
                      {ROLE_DEFS.map(r => (
                        <td key={r.id} style={{ textAlign: "center" }}>
                          {(r.id === "owner" || matrix[r.id][p.id]) ? <Icon name="check" size={14} className="mx-on" /> : <span style={{ color: "var(--ink-4)" }}>—</span>}
                        </td>
                      ))}
                    </tr>
                  ))
                ])}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </>
  );
}

export { PermissionsScreen };
