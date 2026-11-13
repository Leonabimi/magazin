// screens/settings.tsx — Workspace settings: the supplier's legal name, tax id,
// address, contact, bank account and invoice footer. Everything here is printed
// at the top and foot of every invoice (PATCH /workspace, adm.billing).
// Also the delivery schedule shops order against: delivery weekdays, the daily
// order cut-off and a minimum order (backend/src/delivery.ts). "Your data"
// downloads everything in the workspace as one file (GET /workspace/export).

import * as React from 'react'
import api from '../../api.ts'
import type { WorkspaceInfo } from '../../api.ts'
import { DecimalInput, EmptyState, FormField, PageHead } from './shared.tsx'
import { Icon } from '../ui.tsx'
import { toast } from '../runtime.ts'
import { dayLabel, eur, groupIban } from '../format.ts'
import { t } from '../../i18n.ts'
import { SubscriptionPanel } from './subscription.tsx'
import { DownloadDataButton } from './account.tsx'

// deliveryDays is "1,2,3" (ISO weekdays, 1 = Monday) so the dirty check can compare strings.
type Form = { country: string; name: string; vatId: string; vatNumber: string; exemptNote: string; address: string; phone: string; email: string; iban: string; invoiceNote: string; deliveryDays: string; orderCutoff: string; minOrder: string }
const WEEKDAYS: [number, string][] = [[1, t("Mon")], [2, t("Tue")], [3, t("Wed")], [4, t("Thu")], [5, t("Fri")], [6, t("Sat")], [7, t("Sun")]];
// Country decides the VAT rates products can carry and the tax id label (backend/src/countries.ts).
const COUNTRIES = [
  { id: "XK", label: t("Kosovo — VAT 18% / 8% / 0%, NUI") },
  { id: "ES", label: t("Spain — VAT 21% / 10% / 4% / 0%, NIF") },
];
const toForm = (w: WorkspaceInfo): Form => ({
  country: w.country || "XK", name: w.name || "", vatId: w.vat_id || "", vatNumber: w.vat_number || "", exemptNote: w.exempt_note || "", address: w.address || "", phone: w.phone || "",
  email: w.email || "", iban: w.iban || "", invoiceNote: w.invoice_note || "",
  deliveryDays: (w.deliveryDays || [1, 2, 3, 4, 5, 6]).join(","), orderCutoff: w.orderCutoff || "16:00", minOrder: String(w.minOrder ?? 0),
});

export function WorkspaceSettingsScreen({ live, onSaved }: { live: boolean; onSaved?: (w: WorkspaceInfo) => void }) {
  const [saved, setSaved] = React.useState<Form | null>(null);
  const [form, setForm] = React.useState<Form | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);
  const [nextDates, setNextDates] = React.useState<string[]>([]);

  React.useEffect(() => {
    if (!live) return;
    let alive = true;
    api.workspace().then(w => { if (alive) { setSaved(toForm(w)); setForm(toForm(w)); setNextDates(w.deliveryDates || []); } })
      .catch(ex => { if (alive) setErr(t(ex.message || "Could not load the company details")); });
    return () => { alive = false; };
  }, [live]);

  if (!live) return (<>
    <PageHead title={t("Workspace settings")} />
    <div className="page-body"><EmptyState icon="settings" title={t("Sign in to a live workspace")} body={t("Company details are stored on your Magazin server.")} /></div>
  </>);
  if (!form || !saved) return (<>
    <PageHead title={t("Workspace settings")} sub={err || "Loading…"} />
  </>);

  const idLabel = form.country === "ES" ? "NIF" : "NUI";
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => { setForm({ ...form, [k]: e.target.value }); setErr(null); };
  const dirty = (Object.keys(form) as (keyof Form)[]).some(k => form[k] !== saved[k]);
  const missing = [!form.vatId.trim() && t("tax ID"), !form.address.trim() && t("address")].filter(Boolean);
  const countryChanged = form.country !== saved.country;
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const { deliveryDays, orderCutoff, minOrder, ...company } = form;
      const w = await api.updateWorkspace({ ...company, deliveryDays: deliveryDays.split(",").map(Number), orderCutoff, minOrder: Number(minOrder) || 0 });
      setSaved(toForm(w)); setForm(toForm(w)); setNextDates(w.deliveryDates || []);
      onSaved?.(w);
      toast(t("Settings saved"), { kind: "ok" });
    } catch (ex) { setErr(ex?.status === 0 ? t("Can't reach the server — try again when you're online.") : t(ex.message || "Could not save")); }
    finally { setBusy(false); }
  };

  return (<>
    <PageHead title={t("Workspace settings")} sub={t("Your company details, as printed on every invoice")} />
    <form className="page-body settings-grid" onSubmit={save}>
      <div className="settings-col">
        {missing.length > 0 && (
          <div className="hint-box">
            <Icon name="alert" size={14} />
            <div style={{ fontSize: 13 }}>{t("Add your {what}: invoices must show the supplier's tax ID and address.", { what: missing.join(t(" and ")) })}</div>
          </div>
        )}
        <section className="od-section">
          <h3>{t("Company")}</h3>
          <FormField label={t("Legal name")}><input value={form.name} onChange={set("name")} required maxLength={120} /></FormField>
          <FormField label={t("Country")}><select value={form.country} onChange={set("country")}>{COUNTRIES.map(c => <option key={c.id} value={c.id}>{c.label}</option>)}</select></FormField>
          <FormField label={t("Tax ID ({label})", { label: idLabel })}><input value={form.vatId} onChange={set("vatId")} placeholder={form.country === "ES" ? "B12345678" : "811234567"} autoCapitalize="characters" maxLength={24} /></FormField>
          <FormField label={t("VAT number (Nr. TVSH), if VAT-registered")}><input value={form.vatNumber} onChange={set("vatNumber")} placeholder="330123456" autoCapitalize="characters" maxLength={24} /></FormField>
          <FormField label={t("Address")}><textarea rows={2} value={form.address} onChange={set("address")} placeholder={form.country === "ES" ? "Carrer de la Indústria 12, 08025 Barcelona" : "Rr. Nëna Terezë 12, 10000 Prishtinë"} maxLength={300} /></FormField>
          <div className="settings-pair">
            <FormField label={t("Phone")}><input type="tel" value={form.phone} onChange={set("phone")} placeholder={form.country === "ES" ? "+34 932 000 000" : "+383 38 123 456"} maxLength={40} /></FormField>
            <FormField label={t("Billing email")}><input type="email" value={form.email} onChange={set("email")} placeholder={t("invoices@yourcompany.com")} maxLength={160} /></FormField>
          </div>
        </section>
        <section className="od-section">
          <h3>{t("Getting paid")}</h3>
          <FormField label={t("IBAN for bank transfers")}><input value={form.iban} onChange={set("iban")} placeholder={form.country === "ES" ? "ES91 2100 0418 4502 0005 1332" : "XK05 1212 0123 4567 8906"} autoCapitalize="characters" spellCheck={false} maxLength={42} /></FormField>
          <FormField label={t("Note on invoices with 0% VAT lines (legal basis of the exemption)")}><input value={form.exemptNote} onChange={set("exemptNote")} placeholder={t("Lines at 0% VAT are exempt under Law No. 05/L-037 on Value Added Tax.")} maxLength={300} /></FormField>
          <FormField label={t("Invoice footer (registry details, payment terms…)")}><textarea rows={3} value={form.invoiceNote} onChange={set("invoiceNote")} placeholder={t("Business registration no., bank, payment terms…")} maxLength={600} /></FormField>
        </section>
        <section className="od-section">
          <h3>{t("Deliveries")}</h3>
          {/* Not a <label>: it would name the first weekday button after itself. */}
          <div className="form-field">
            <span className="form-lbl">{t("Days you deliver")}</span>
            <div className="settings-days" role="group" aria-label={t("Days you deliver")}>
              {WEEKDAYS.map(([d, label]) => {
                const days = form.deliveryDays.split(",").filter(Boolean).map(Number);
                const on = days.includes(d);
                const toggle = () => {
                  const next = on ? days.filter(x => x !== d) : [...days, d].sort();
                  if (next.length) { setForm({ ...form, deliveryDays: next.join(",") }); setErr(null); }
                };
                return <button key={d} type="button" aria-pressed={on} onClick={toggle}>{label}</button>;
              })}
            </div>
          </div>
          <div className="settings-pair">
            <FormField label={t("Order cut-off")}><input type="time" value={form.orderCutoff} onChange={set("orderCutoff")} required /></FormField>
            <FormField label={t("Minimum order (€, 0 = none)")}><DecimalInput value={form.minOrder} onChange={v => { setForm({ ...form, minOrder: v }); setErr(null); }} placeholder="0" /></FormField>
          </div>
          <div style={{ fontSize: 12.5, color: "var(--ink-3)", lineHeight: 1.5 }}>
            {t("Orders placed before the cut-off arrive on the next delivery day; later ones a day after.")}
            {nextDates.length > 0 && !dirty && <> {t("A shop ordering now can pick: {days}.", { days: nextDates.slice(0, 4).map(d => dayLabel(d)).join(", ") })}</>}
            {Number(form.minOrder) > 0 && <> {t("Shops can't send orders under {min}; your team still can.", { min: eur(Number(form.minOrder)) })}</>}
          </div>
        </section>
        {countryChanged && <div className="hint-box"><Icon name="alert" size={14} /><div style={{ fontSize: 13 }}>{form.country === "ES" ? t("New products will use Spain's VAT rates. Existing products keep their rate until you edit them.") : t("New products will use Kosovo's VAT rates. Existing products keep their rate until you edit them.")}</div></div>}
        {err && <div className="hint-box" style={{ borderColor: "var(--danger)" }}><Icon name="alert" size={14} /><div style={{ fontSize: 13 }}>{err}</div></div>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" className="btn" disabled={!dirty || busy} onClick={() => setForm(saved)}>{t("Undo changes")}</button>
          <button type="submit" className="btn-accent btn" disabled={!dirty || busy || !form.name.trim()}><Icon name="check" size={13} />{busy ? t("Saving…") : t("Save")}</button>
        </div>
      </div>
      <aside className="settings-col">
        <section className="od-section settings-preview" aria-label={t("Invoice preview")}>
          <h3>{t("On your invoices")}</h3>
          <div className="settings-inv">
            <b>{form.name || t("Your company")}</b>
            {form.vatId && <span>{idLabel} {form.vatId.toUpperCase()}</span>}
            {form.vatNumber && <span>{t("VAT no.")} {form.vatNumber.toUpperCase()}</span>}
            {form.address && <span style={{ whiteSpace: "pre-line" }}>{form.address}</span>}
            {(form.phone || form.email) && <span>{[form.phone, form.email].filter(Boolean).join(" · ")}</span>}
            {form.iban && <span className="mono">IBAN {groupIban(form.iban.toUpperCase())}</span>}
            {form.invoiceNote && <small>{form.invoiceNote}</small>}
          </div>
        </section>
        {live && (
          <section className="od-section">
            <h3>{t("Magazin subscription")}</h3>
            <SubscriptionPanel />
          </section>
        )}
        <FiscalRegister />
        <ConsumerReceipts />
        <section className="od-section">
          <h3>{t("Your data")}</h3>
          <p style={{ margin: "0 0 10px", fontSize: 13, lineHeight: 1.5, color: "var(--ink-3)" }}>{t("Everything in this workspace as one file: products, shops, orders, invoices, payments, stock and the activity log. Keep it as a copy, or take it to another program.")}</p>
          <DownloadDataButton />
        </section>
      </aside>
    </form>
  </>);
}

/** The fiscal register (backend/src/fiscal-docs.ts): every issued invoice and
 *  credit note is sealed with a hash chain; this re-checks the whole chain. */
function FiscalRegister() {
  const [r, setR] = React.useState<{ ok: boolean; documents: number; problems: string[]; beforeRegister: number } | null>(null);
  const [busy, setBusy] = React.useState(false);
  const check = async () => {
    setBusy(true);
    try { setR(await api.fiscalJournal()); } catch (ex) { toast(t(ex?.message || "Could not check the register"), { kind: "danger" }); }
    finally { setBusy(false); }
  };
  return (
    <section className="od-section">
      <h3>{t("Fiscal register")}</h3>
      <div style={{ fontSize: 12.5, color: "var(--ink-3)", lineHeight: 1.5 }}>
        {t("Every invoice and credit note is sealed when it is issued. Sealed documents can't be changed or deleted, only cancelled by a credit note.")}
      </div>
      {r && (r.ok
        ? <div className="pick-last ok" role="status"><Icon name="check" size={12} />{t("Intact: {n} documents, none changed since issue.", { n: r.documents })}{r.beforeRegister ? ` ${t("{n} older invoices were issued before the register started.", { n: r.beforeRegister })}` : ""}</div>
        : <div className="pick-last warn" role="status"><Icon name="alert" size={12} /><div>{t("Changed after issue:")}<ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>{r.problems.slice(0, 8).map(p => <li key={p}>{p}</li>)}</ul></div></div>)}
      <div><button type="button" className="btn btn-sm" disabled={busy} onClick={check}><Icon name="lock" size={11} />{busy ? t("Checking…") : t("Check the register")}</button></div>
    </section>
  );
}

/** Receipts for deliveries to final consumers (backend/src/fiscal-receipts.ts).
 *  Reporting them to ATK needs certified software first (docs/FISCAL.md). */
function ConsumerReceipts() {
  const [w, setW] = React.useState<WorkspaceInfo | null>(null);
  const [mode, setMode] = React.useState("off");
  const [unit, setUnit] = React.useState("");
  const [pos, setPos] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  React.useEffect(() => {
    let alive = true;
    api.workspace().then(x => { if (alive) { setW(x); setMode(x.fiscal_mode || "off"); setUnit(x.fiscal_unit || ""); setPos(x.fiscal_pos || ""); } }).catch(() => {});
    return () => { alive = false; };
  }, []);
  if (!w || w.country !== "XK") return null;
  const dirty = mode !== (w.fiscal_mode || "off") || unit !== (w.fiscal_unit || "") || pos !== (w.fiscal_pos || "");
  const save = async () => {
    setBusy(true);
    try { const x = await api.updateWorkspace({ fiscalMode: mode, fiscalUnit: unit, fiscalPos: pos }); setW(x); toast(t("Settings saved"), { kind: "ok" }); }
    catch (ex) { toast(t(ex?.message || "Could not save"), { kind: "danger" }); }
    finally { setBusy(false); }
  };
  return (
    <section className="od-section">
      <h3>{t("Receipts for individual customers")}</h3>
      <div style={{ fontSize: 12.5, color: "var(--ink-3)", lineHeight: 1.5 }}>
        {t("Sales to businesses need only the tax invoice. Deliveries to customers marked as individuals get a fiscal receipt, which ATK requires to come from certified fiscal software.")}
      </div>
      <FormField label={t("Fiscal receipts")}>
        <select value={mode} onChange={e => setMode(e.target.value)}>
          <option value="off">{t("Off — I issue them on my certified fiscal device")}</option>
          <option value="test">{t("Test — signed locally, marked TEST, not valid for real sales")}</option>
          <option value="atk" disabled>{t("ATK — reported live (needs certification)")}</option>
        </select>
      </FormField>
      <div className="settings-pair">
        <FormField label={t("Unit number (ATK)")}><input value={unit} onChange={e => setUnit(e.target.value)} placeholder="01" maxLength={20} /></FormField>
        <FormField label={t("POS number (ATK)")}><input value={pos} onChange={e => setPos(e.target.value)} placeholder="01" maxLength={20} /></FormField>
      </div>
      {mode === "test" && <div className="pick-last warn" role="status"><Icon name="alert" size={12} />{t("Test receipts are for trying the flow. They are not reported to ATK and don't replace your fiscal device.")}</div>}
      <div><button type="button" className="btn btn-sm" disabled={!dirty || busy} onClick={save}><Icon name="check" size={11} />{busy ? t("Saving…") : t("Save receipt settings")}</button></div>
    </section>
  );
}

