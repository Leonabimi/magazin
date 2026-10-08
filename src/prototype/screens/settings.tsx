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

type Form = { name: string; vatId: string; address: string; phone: string; email: string; iban: string; invoiceNote: string }
const toForm = (w: WorkspaceInfo): Form => ({
  name: w.name || "", vatId: w.vat_id || "", address: w.address || "", phone: w.phone || "",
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
      .catch(ex => { if (alive) setErr(ex.message || "Could not load the company details"); });
    return () => { alive = false; };
  }, [live]);

  if (!live) return (<>
    <PageHead title="Workspace settings" />
    <div className="page-body"><EmptyState icon="settings" title="Sign in to a live workspace" body="Company details are stored on your Magazin server." /></div>
  </>);
  if (!form || !saved) return (<>
    <PageHead title="Workspace settings" sub={err || "Loading…"} />
  </>);

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setForm({ ...form, [k]: e.target.value }); setErr(null); };
  const dirty = (Object.keys(form) as (keyof Form)[]).some(k => form[k] !== saved[k]);
  const missing = [!form.vatId.trim() && "tax ID", !form.address.trim() && "address"].filter(Boolean);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const w = await api.updateWorkspace(form);
      setSaved(toForm(w)); setForm(toForm(w));
      onSaved?.(w);
      toast("Company details saved — new invoices show them", { kind: "ok" });
    } catch (ex) { setErr(ex?.status === 0 ? "Can't reach the server — try again when you're online." : ex.message || "Could not save"); }
    finally { setBusy(false); }
  };

  return (<>
    <PageHead title="Workspace settings" sub="Your company details, as printed on every invoice" />
    <form className="page-body settings-grid" onSubmit={save}>
      <div className="settings-col">
        {missing.length > 0 && (
          <div className="hint-box">
            <Icon name="alert" size={14} />
            <div style={{ fontSize: 13 }}>Add your {missing.join(" and ")}: invoices in Spain and the EU must show the supplier's tax ID and address.</div>
          </div>
        )}
        <section className="od-section">
          <h3>Company</h3>
          <FormField label="Legal name"><input value={form.name} onChange={set("name")} required maxLength={120} /></FormField>
          <FormField label="Tax ID (NIF / CIF / VAT)"><input value={form.vatId} onChange={set("vatId")} placeholder="B12345678" autoCapitalize="characters" maxLength={24} /></FormField>
          <FormField label="Address"><textarea rows={2} value={form.address} onChange={set("address")} placeholder="Carrer de la Indústria 12, 08025 Barcelona" maxLength={300} /></FormField>
          <div className="settings-pair">
            <FormField label="Phone"><input type="tel" value={form.phone} onChange={set("phone")} placeholder="+34 932 000 000" maxLength={40} /></FormField>
            <FormField label="Billing email"><input type="email" value={form.email} onChange={set("email")} placeholder="facturas@yourcompany.com" maxLength={160} /></FormField>
          </div>
        </section>
        <section className="od-section">
          <h3>Getting paid</h3>
          <FormField label="IBAN for bank transfers"><input value={form.iban} onChange={set("iban")} placeholder="ES91 2100 0418 4502 0005 1332" autoCapitalize="characters" spellCheck={false} maxLength={42} /></FormField>
          <FormField label="Invoice footer (registry details, payment terms…)"><textarea rows={3} value={form.invoiceNote} onChange={set("invoiceNote")} placeholder="Inscrita en el Registro Mercantil de Barcelona, Tomo …" maxLength={600} /></FormField>
        </section>
        {err && <div className="hint-box" style={{ borderColor: "var(--danger)" }}><Icon name="alert" size={14} /><div style={{ fontSize: 13 }}>{err}</div></div>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" className="btn" disabled={!dirty || busy} onClick={() => setForm(saved)}>Undo changes</button>
          <button type="submit" className="btn-accent btn" disabled={!dirty || busy || !form.name.trim()}><Icon name="check" size={13} />{busy ? "Saving…" : "Save"}</button>
        </div>
      </div>
      <aside className="settings-col">
        <section className="od-section settings-preview" aria-label="Invoice preview">
          <h3>On your invoices</h3>
          <div className="settings-inv">
            <b>{form.name || "Your company"}</b>
            {form.vatId && <span>NIF {form.vatId.toUpperCase()}</span>}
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
