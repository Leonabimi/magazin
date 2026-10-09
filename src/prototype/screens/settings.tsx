// screens/settings.tsx — Workspace settings: the supplier's legal name, tax id,
// address, contact, bank account and invoice footer. Everything here is printed
// at the top and foot of every invoice (PATCH /workspace, adm.billing).

import * as React from 'react'
import api from '../../api.ts'
import type { WorkspaceInfo } from '../../api.ts'
import { EmptyState, FormField, PageHead } from './shared.tsx'
import { Icon } from '../ui.tsx'
import { toast } from '../runtime.ts'
import { groupIban } from '../format.ts'
import { t } from '../../i18n.ts'

type Form = { country: string; name: string; vatId: string; address: string; phone: string; email: string; iban: string; invoiceNote: string }
// Country decides the VAT rates products can carry and the tax id label (backend/src/countries.ts).
const COUNTRIES = [
  { id: "XK", label: t("Kosovo — VAT 18% / 8% / 0%, NUI") },
  { id: "ES", label: t("Spain — VAT 21% / 10% / 4% / 0%, NIF") },
];
const toForm = (w: WorkspaceInfo): Form => ({
  country: w.country || "XK", name: w.name || "", vatId: w.vat_id || "", address: w.address || "", phone: w.phone || "",
  email: w.email || "", iban: w.iban || "", invoiceNote: w.invoice_note || "",
});

export function WorkspaceSettingsScreen({ live, onSaved }: { live: boolean; onSaved?: (w: WorkspaceInfo) => void }) {
  const [saved, setSaved] = React.useState<Form | null>(null);
  const [form, setForm] = React.useState<Form | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [err, setErr] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!live) return;
    let alive = true;
    api.workspace().then(w => { if (alive) { setSaved(toForm(w)); setForm(toForm(w)); } })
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
      const w = await api.updateWorkspace(form);
      setSaved(toForm(w)); setForm(toForm(w));
      onSaved?.(w);
      toast(t("Company details saved — new invoices show them"), { kind: "ok" });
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
          <FormField label={`Tax ID (${idLabel})`}><input value={form.vatId} onChange={set("vatId")} placeholder={form.country === "ES" ? "B12345678" : "811234567"} autoCapitalize="characters" maxLength={24} /></FormField>
          <FormField label={t("Address")}><textarea rows={2} value={form.address} onChange={set("address")} placeholder={form.country === "ES" ? "Carrer de la Indústria 12, 08025 Barcelona" : "Rr. Nëna Terezë 12, 10000 Prishtinë"} maxLength={300} /></FormField>
          <div className="settings-pair">
            <FormField label={t("Phone")}><input type="tel" value={form.phone} onChange={set("phone")} placeholder={form.country === "ES" ? "+34 932 000 000" : "+383 38 123 456"} maxLength={40} /></FormField>
            <FormField label={t("Billing email")}><input type="email" value={form.email} onChange={set("email")} placeholder={t("invoices@yourcompany.com")} maxLength={160} /></FormField>
          </div>
        </section>
        <section className="od-section">
          <h3>{t("Getting paid")}</h3>
          <FormField label={t("IBAN for bank transfers")}><input value={form.iban} onChange={set("iban")} placeholder={form.country === "ES" ? "ES91 2100 0418 4502 0005 1332" : "XK05 1212 0123 4567 8906"} autoCapitalize="characters" spellCheck={false} maxLength={42} /></FormField>
          <FormField label={t("Invoice footer (registry details, payment terms…)")}><textarea rows={3} value={form.invoiceNote} onChange={set("invoiceNote")} placeholder={t("Business registration no., bank, payment terms…")} maxLength={600} /></FormField>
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
            {form.address && <span style={{ whiteSpace: "pre-line" }}>{form.address}</span>}
            {(form.phone || form.email) && <span>{[form.phone, form.email].filter(Boolean).join(" · ")}</span>}
            {form.iban && <span className="mono">IBAN {groupIban(form.iban.toUpperCase())}</span>}
            {form.invoiceNote && <small>{form.invoiceNote}</small>}
          </div>
        </section>
      </aside>
    </form>
  </>);
}
