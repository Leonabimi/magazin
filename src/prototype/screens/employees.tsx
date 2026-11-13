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
import { zoneKey } from '../dispatch.ts'

function EmployeesScreen({ employees, setEmployees, businesses = [] }) {
  const [open, setOpen] = React.useState(false);
  const [zonesFor, setZonesFor] = React.useState(null);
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
        toast(ex?.code === "STAFF_LIMIT"
          ? t("Your plan allows {n} staff logins. Remove someone first, or ask Magazin for a bigger plan.", { n: ex.details?.limit })
          : t(ex.message || "Invite failed"), { kind: "danger" });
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
        {open && <EmployeeForm onSubmit={addEmp} onClose={() => setOpen(false)} businesses={businesses} />}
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
                  <button className="iconbtn" style={{ width: 26, height: 26 }} onClick={() => setConfirmRemove(e.id)} aria-label={t("Remove {name}", { name: e.name })} title={t("Remove from team")}><Icon name="x" size={12} /></button>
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
                {e.role === "driver" && (
                  <div className="emp-zones">
                    <div className="emp-zones-hd">
                      <span>{t("Delivery zones")}</span>
                      <button type="button" className="btn btn-sm" onClick={() => setZonesFor(e)}>{t("Edit")}</button>
                    </div>
                    {e.zones?.length
                      ? <div className="emp-zones-list">{e.zones.map(z => <Pill key={z}>{z}</Pill>)}</div>
                      : <div className="emp-zones-none">{t("No zone: gets orders when no zone driver is free")}</div>}
                  </div>
                )}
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
      {open && <EmployeeForm onSubmit={addEmp} onClose={() => setOpen(false)} businesses={businesses} />}
      {zonesFor && <ZonesModal driver={zonesFor} businesses={businesses} setEmployees={setEmployees} onClose={() => setZonesFor(null)} />}
        {issued && <TempPasswordModal name={issued.name} email={issued.email} password={issued.password} onClose={() => setIssued(null)}
          intro={t("Send these to them privately — they sign in through the Staff door and can change the password from their menu.")} />}
    </>
  );
}

// A driver's delivery zones: the cities whose shops' picked orders go to them first
// (backend/src/dispatch.ts). The shops' cities to tick, and any other typed in.
function ZonePicker({ zones, setZones, businesses }: { zones: string[]; setZones: (z: string[]) => void; businesses: { city?: string }[] }) {
  const [typed, setTyped] = React.useState("");
  const cities = React.useMemo(() => {
    const byKey = new Map<string, string>();
    for (const c of [...zones, ...businesses.map(b => b.city)]) if (zoneKey(c) && !byKey.has(zoneKey(c))) byKey.set(zoneKey(c), String(c).trim());
    return [...byKey.values()].sort((a, b) => a.localeCompare(b));
  }, [zones, businesses]);
  const on = new Set(zones.map(zoneKey));
  const toggle = (c: string) => setZones(on.has(zoneKey(c)) ? zones.filter(z => zoneKey(z) !== zoneKey(c)) : [...zones, c]);
  const add = () => {
    const c = typed.trim().replace(/\s+/g, " ");
    if (c && !on.has(zoneKey(c))) setZones([...zones, c]);
    setTyped("");
  };
  return (<>
    {cities.length > 0 && (
      <div className="fchips emp-zones-pick" role="group" aria-label={t("Delivery zones")}>
        {cities.map(c => <button key={c} type="button" className="fchip" aria-pressed={on.has(zoneKey(c))} onClick={() => toggle(c)}>{c}</button>)}
      </div>
    )}
    <div className="emp-zones-add">
      <input value={typed} onChange={e => setTyped(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
        placeholder={t("Another city, e.g. Ferizaj")} aria-label={t("Add a city")} maxLength={80} />
      <button type="button" className="btn" disabled={!typed.trim()} onClick={add}><Icon name="plus" size={12} />{t("Add")}</button>
    </div>
  </>);
}

function ZonesModal({ driver, businesses, setEmployees, onClose }) {
  const [zones, setZones] = React.useState<string[]>(() => driver.zones || []);
  const [busy, setBusy] = React.useState(false);
  const save = async () => {
    if (mzApp.current?.live) {
      setBusy(true);
      try { await api.updateMember(driver.id, { zones }); await mzApp.current.reload(); toast(t("Zones saved for {name}", { name: driver.name }), { kind: "ok" }); onClose(); }
      catch (ex) { toast(ex?.code === "FORBIDDEN" ? t("Only the owner sets delivery zones") : t(ex?.message || "Could not save"), { kind: "danger" }); }
      finally { setBusy(false); }
      return;
    }
    setEmployees(prev => prev.map(e => e.id === driver.id ? { ...e, zones } : e));
    onClose();
  };
  return (
    <Modal title={t("Delivery zones · {name}", { name: driver.name })} sub={t("Picked orders for shops in these cities go to {name}. Orders elsewhere go to the driver with the fewest deliveries.", { name: driver.name.split(" ")[0] })} onClose={onClose}>
      <ZonePicker zones={zones} setZones={setZones} businesses={businesses} />
      <div className="modal-foot">
        <button className="btn" onClick={onClose}>{t("Cancel")}</button>
        <button className="btn-accent btn" disabled={busy} onClick={save}><Icon name="check" size={13} />{busy ? t("Saving…") : t("Save zones")}</button>
      </div>
    </Modal>
  );
}

function EmployeeForm({ onSubmit, onClose, businesses = [] }) {
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [role, setRole] = React.useState("manager");
  const [zones, setZones] = React.useState<string[]>([]);
  // Only the Owner sets delivery zones (also in the offline demo, which has no user).
  const setsZones = !mzApp.current?.user || mzApp.current.user.type === "owner";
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
      {role === "driver" && setsZones && (
        <FormField label={t("Delivery zones")}>
          <div className="emp-zones-hint">{t("Picked orders for shops in these cities go to this driver. None: they get orders when no zone driver is free.")}</div>
          <ZonePicker zones={zones} setZones={setZones} businesses={businesses} />
        </FormField>
      )}
      <div className="modal-foot">
        <button className="btn" onClick={onClose}>{t("Cancel")}</button>
        <button className="btn-accent btn" disabled={!ok} onClick={() => onSubmit({ name, email, phone, role, ...(role === "driver" && zones.length ? { zones } : {}) })}><Icon name="check" size={13} />{t("Send invite")}</button>
      </div>
    </Modal>
  );
}

export { EmployeesScreen };
