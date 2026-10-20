// screens/employees.tsx — owner-only

import * as React from 'react'
import { downloadCsv } from '../invoice-print.ts'
import api from '../../api.ts'
import { ROLE_OPTIONS } from '../data.tsx'
import { EmptyState, FormField, Modal, PageHead } from './shared.tsx'
import { Icon, Pill } from '../ui.tsx'
import { mzApp, toast } from '../runtime.ts'
import { ResendInviteButton, ResetPasswordButton, TempPasswordModal } from './account.tsx'
import { t, tn } from '../../i18n.ts'
import { initials } from '../format.ts'

function EmployeesScreen({ employees, setEmployees }) {
  const [open, setOpen] = React.useState(false);
  const [issued, setIssued] = React.useState<{ name: string; email: string; password: string } | null>(null);
  const [confirmRemove, setConfirmRemove] = React.useState<string | null>(null);

  const addEmp = async (e) => {
    if (mzApp.current?.live) {
      try {
        const r = await api.inviteEmployee(e);
        await mzApp.current.reload();
        // With email on the server, they get an invite link; otherwise a temporary password to pass on.
        toast(r?.emailed ? t("Invite sent to {email}", { email: e.email }) : t("{name} invited", { name: e.name }), { kind: "ok" });
        if (r?.invited && !r.emailed) toast(t("The invite email could not be sent. Use “Send invite again” or “Reset password”."), { kind: "warn" });
        if (r?.tempPassword) setIssued({ name: e.name, email: e.email, password: r.tempPassword });
      } catch (ex) {
        toast(t(ex.message || "Invite failed"), { kind: "danger" });
      }
      setOpen(false);
      return;
    }
    // Use the same EMP-NN scheme as the seed data, with `joined` (not `added`)
    // to match the seed field name.
    setEmployees(prev => [...prev, { ...e, id: `EMP-${String(prev.length + 1).padStart(2, "0")}`, joined: t("Just now"), color: ROLE_OPTIONS.find(r => r.id === e.role)?.color }]);
    setOpen(false);
  };
  const remove = async (id) => {
    if (mzApp.current?.live) {
      const emp = employees.find(e => e.id === id);
      try {
        await api.removeMember(id);
        await mzApp.current.reload();
        toast(t("{name} removed", { name: emp?.name || t("Member") }), { kind: "warn" });
      } catch (ex) {
        toast(t(ex.message || "Remove failed"), { kind: "danger" });
      }
      return;
    }
    setEmployees(prev => prev.filter(e => e.id !== id));
  };

  if (employees.length === 0) {
    return (
      <>
        <PageHead title={t("Team")} sub={t("Nobody added yet")} actions={<button className="btn-accent btn" onClick={() => setOpen(true)}><Icon name="plus" />{t("Invite employee")}</button>} />
        <div className="page-body">
          <EmptyState
            icon="users"
            title={t("Build your team")}
            body={t("Invite managers, warehouse staff, drivers and accountants. Each gets a role with the right permissions out of the box.")}
            cta={t("Invite first employee")}
            onCta={() => setOpen(true)}
          />
        </div>
        {open && <EmployeeForm onSubmit={addEmp} onClose={() => setOpen(false)} />}
        {issued && <TempPasswordModal name={issued.name} email={issued.email} password={issued.password} onClose={() => setIssued(null)}
          intro={t("Send these to them privately — they sign in through the Staff door and can change the password from their menu.")} />}
      </>
    );
  }

  return (
    <>
      <PageHead title={t("Team")} sub={tn(employees.length, "1 team member", "{n} team members")} actions={<>
        <button className="btn" onClick={() => downloadCsv("team.csv", [["Name", "Email", "Phone", "Role", "Joined"], ...employees.map(e => [e.name, e.email, e.phone, e.role, e.joined])])} disabled={!employees.length}><Icon name="download" />{t("Export CSV")}</button>
        <button className="btn-accent btn" onClick={() => setOpen(true)}><Icon name="plus" />{t("Invite employee")}</button>
      </>} />
      <div className="page-body">
        <div className="emp-grid">
          {employees.map(e => {
            const r = ROLE_OPTIONS.find(o => o.id === e.role);
            return (
              <div className="emp-card" key={e.id}>
                <div className="emp-card-hd">
                  <div className="role-av" style={{ background: e.color, width: 40, height: 40, borderRadius: 10, fontSize: 13 }}>{initials(e.name)}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 500, fontSize: 14 }}>{e.name}</div>
                    <div style={{ fontSize: 11.5, color: "var(--ink-3)" }}>{e.email}</div>
                  </div>
                  <button className="iconbtn" style={{ width: 26, height: 26 }} onClick={() => setConfirmRemove(e.id)} aria-label={`Remove ${e.name}`} title={t("Remove from team")}><Icon name="x" size={12} /></button>
                </div>
                {confirmRemove === e.id && (
                  <div className="emp-confirm">
                    <span>{t("Remove {name}? They lose access right away.", { name: e.name.split(" ")[0] })}</span>
                    <button className="btn btn-sm" onClick={() => setConfirmRemove(null)}>{t("Keep")}</button>
                    <button className="btn btn-sm btn-danger" onClick={() => { setConfirmRemove(null); remove(e.id); }}>{t("Remove")}</button>
                  </div>
                )}
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingTop: 10, borderTop: "1px dashed var(--line)" }}>
                  <Pill dot kind="accent">{r?.name ?? e.role}</Pill>
                  {e.status === "invited"
                    ? <Pill kind="warn">{t("Invite sent")}</Pill>
                    : <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-3)" }}>{e.joined}</span>}
                </div>
                {mzApp.current?.live && <div className="emp-card-actions">
                  {e.status === "invited" && <ResendInviteButton memberId={e.id} email={e.email} />}
                  <ResetPasswordButton memberId={e.id} name={e.name} />
                </div>}
              </div>
            );
          })}
          <div className="emp-card emp-add" onClick={() => setOpen(true)}>
            <Icon name="plus" size={22} />
            <div style={{ marginTop: 6, fontSize: 13, fontWeight: 500 }}>{t("Invite another")}</div>
            <div style={{ fontSize: 11.5, color: "var(--ink-3)" }}>{t("Manager, finance, warehouse, driver…")}</div>
          </div>
        </div>
      </div>
      {open && <EmployeeForm onSubmit={addEmp} onClose={() => setOpen(false)} />}
        {issued && <TempPasswordModal name={issued.name} email={issued.email} password={issued.password} onClose={() => setIssued(null)}
          intro={t("Send these to them privately — they sign in through the Staff door and can change the password from their menu.")} />}
    </>
  );
}

function EmployeeForm({ onSubmit, onClose }) {
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [role, setRole] = React.useState("manager");
  const [mailOn, setMailOn] = React.useState(false);
  React.useEffect(() => { if (mzApp.current?.live) api.mailOn().then(setMailOn); }, []);

  const ok = name.trim() && email.includes("@");

  return (
    <Modal onClose={onClose} title={t("Invite employee")} sub={mailOn ? t("They get an email with a link to set their own password.") : t("You'll get a temporary password to send them.")}>
      <FormField label={t("Full name")}><input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder={t("e.g. Arben Gashi")} /></FormField>
      <FormField label={t("Work email")}><input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder={t("arben@yourcompany.com")} /></FormField>
      <FormField label={t("Phone (optional)")}><input value={phone} onChange={e => setPhone(e.target.value)} placeholder="+383 44 123 456" /></FormField>
      <FormField label={t("Role")}>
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
        <button className="btn" onClick={onClose}>{t("Cancel")}</button>
        <button className="btn-accent btn" disabled={!ok} onClick={() => onSubmit({ name, email, phone, role })}><Icon name="check" size={13} />{t("Send invite")}</button>
      </div>
    </Modal>
  );
}

export { EmployeesScreen };
