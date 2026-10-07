// screens/employees.jsx — owner-only

import * as React from 'react'
import api from '../../api.ts'
import { ROLE_OPTIONS } from '../data.tsx'
import { EmptyState, FormField, Modal, PageHead } from './shared.tsx'
import { Icon, Pill } from '../ui.tsx'
import { mzApp, toast } from '../runtime.ts'
import type { EmployeeInput } from '../../api.ts'
import type { Employee, Setter } from '../types.ts'
import { errorMessage } from '../types.ts'

function EmployeesScreen({ employees, setEmployees }: { employees: Employee[]; setEmployees: Setter<Employee[]> }) {
  const [open, setOpen] = React.useState(false);

  const addEmp = async (e: EmployeeInput) => {
    if (mzApp.current?.live) {
      try {
        const r = await api.inviteEmployee(e);
        await mzApp.current.reload();
        toast(
          r?.tempPassword
            ? `${e.name} invited · temp password ${r.tempPassword}`
            : `${e.name} invited`,
          { kind: "ok", ttl: 9000 }
        );
      } catch (ex) {
        toast(errorMessage(ex, "Invite failed"), { kind: "danger" });
      }
      setOpen(false);
      return;
    }
    // Use the same EMP-NN scheme as the seed data, with `joined` (not `added`)
    // to match the seed field name.
    setEmployees(prev => [...prev, { ...e, id: `EMP-${String(prev.length + 1).padStart(2, "0")}`, phone: e.phone || "", role: e.role || "manager", joined: "Just now", color: ROLE_OPTIONS.find(r => r.id === e.role)?.color }]);
    setOpen(false);
  };
  const remove = async (id: string) => {
    if (mzApp.current?.live) {
      const emp = employees.find(e => e.id === id);
      try {
        await api.removeMember(id);
        await mzApp.current.reload();
        toast(`${emp?.name || "Member"} removed`, { kind: "warn" });
      } catch (ex) {
        toast(errorMessage(ex, "Remove failed"), { kind: "danger" });
      }
      return;
    }
    setEmployees(prev => prev.filter(e => e.id !== id));
  };

  if (employees.length === 0) {
    return (
      <>
        <PageHead title={<>Team <em>&amp;</em> employees</>} sub="Nobody added yet" actions={<button className="btn-accent btn" onClick={() => setOpen(true)}><Icon name="plus" />Invite employee</button>} />
        <div className="page-body">
          <EmptyState
            icon="users"
            title="Build your team"
            body="Invite managers, warehouse staff, drivers and accountants. Each gets a role with the right permissions out of the box."
            cta="Invite first employee"
            onCta={() => setOpen(true)}
          />
        </div>
        {open && <EmployeeForm onSubmit={addEmp} onClose={() => setOpen(false)} />}
      </>
    );
  }

  return (
    <>
      <PageHead title={<>Team <em>&amp;</em> employees</>} sub={`${employees.length} team member${employees.length === 1 ? "" : "s"}`} actions={<>
        <button className="btn"><Icon name="download" />Export</button>
        <button className="btn-accent btn" onClick={() => setOpen(true)}><Icon name="plus" />Invite employee</button>
      </>} />
      <div className="page-body">
        <div className="emp-grid">
          {employees.map(e => {
            const r = ROLE_OPTIONS.find(o => o.id === e.role);
            return (
              <div className="emp-card" key={e.id}>
                <div className="emp-card-hd">
                  <div className="role-av" style={{ background: e.color, width: 40, height: 40, borderRadius: 10, fontSize: 13 }}>{e.name.split(" ").map(s => s[0]).slice(0, 2).join("")}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 500, fontSize: 14 }}>{e.name}</div>
                    <div style={{ fontSize: 11.5, color: "var(--ink-3)" }}>{e.email}</div>
                  </div>
                  <button className="iconbtn" style={{ width: 26, height: 26 }} onClick={() => remove(e.id)}><Icon name="x" size={12} /></button>
                </div>
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingTop: 10, borderTop: "1px dashed var(--line)" }}>
                  <Pill dot kind="accent">{r?.name ?? e.role}</Pill>
                  <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-3)" }}>{e.id} · {e.joined}</span>
                </div>
              </div>
            );
          })}
          <div className="emp-card emp-add" onClick={() => setOpen(true)}>
            <Icon name="plus" size={22} />
            <div style={{ marginTop: 6, fontSize: 13, fontWeight: 500 }}>Invite another</div>
            <div style={{ fontSize: 11.5, color: "var(--ink-3)" }}>Manager, finance, warehouse, driver…</div>
          </div>
        </div>
      </div>
      {open && <EmployeeForm onSubmit={addEmp} onClose={() => setOpen(false)} />}
    </>
  );
}

function EmployeeForm({ onSubmit, onClose }: { onSubmit: (e: EmployeeInput) => void; onClose: () => void }) {
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [role, setRole] = React.useState("manager");

  const ok = name.trim() && email.includes("@");

  return (
    <Modal onClose={onClose} title="Invite employee" sub="They'll receive an email to set their password.">
      <FormField label="Full name"><input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Marc Duran" /></FormField>
      <FormField label="Work email"><input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="marc@distribucionsvela.com" /></FormField>
      <FormField label="Phone (optional)"><input value={phone} onChange={e => setPhone(e.target.value)} placeholder="+34 600 000 000" /></FormField>
      <FormField label="Role">
        <div className="role-pick">
          {ROLE_OPTIONS.map(r => (
            <button key={r.id} type="button" className={`role-tile ${role === r.id ? "sel" : ""}`} onClick={() => setRole(r.id)}>
              <div className="role-av" style={{ background: r.color, width: 28, height: 28, borderRadius: 8, fontSize: 11 }}>{r.name[0]}</div>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 500, fontSize: 13 }}>{r.name}</div>
              </div>
              {role === r.id && <div className="role-tile-check"><Icon name="check" size={12} /></div>}
            </button>
          ))}
        </div>
      </FormField>
      <div className="modal-foot">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn-accent btn" disabled={!ok} onClick={() => onSubmit({ name, email, phone, role })}><Icon name="check" size={13} />Send invite</button>
      </div>
    </Modal>
  );
}

export { EmployeesScreen };
