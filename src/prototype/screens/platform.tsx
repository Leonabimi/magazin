// screens/platform.tsx — for whoever runs this Magazin server (OPERATOR_EMAILS):
// Clients (each company's plan, its invoices, "Mark paid"; backend/src/billing.ts)
// and the errors the server and the apps reported (backend/src/errors.ts).

import * as React from 'react'
import api from '../../api.ts'
import type { ErrorReport, PayTo, PlatformClient } from '../../api.ts'
import { DecimalInput, EmptyState, FilterChips, FormField, PageHead, SearchBox } from './shared.tsx'
import { Icon, Pill } from '../ui.tsx'
import { toast } from '../runtime.ts'
import { eur, fmtDate, hm, matches } from '../format.ts'
import { printSubscriptionInvoice } from '../invoice-print.ts'
import { BillingPill } from './subscription.tsx'
import { t, tn } from '../../i18n.ts'

/** The server writes UTC as "2026-10-20 09:15:00"; shown in this device's time. */
const utc = (s: string) => new Date(s.replace(" ", "T") + "Z");

export function PlatformScreen() {
  const [tab, setTab] = React.useState<"clients" | "errors">("clients");
  return (
    <>
      <PageHead title={t("Platform")} sub={t("Only you see this: the server's operator")} />
      <div className="page-body">
        <div className="plat-tabs">
          <FilterChips label={t("Platform")} value={tab} onChange={setTab}
            options={[{ id: "clients", label: t("Clients") }, { id: "errors", label: t("Errors") }]} />
        </div>
        {tab === "clients" ? <ClientsPanel /> : <ErrorsPanel />}
      </div>
    </>
  );
}

function ErrorsPanel() {
  const [all, setAll] = React.useState(false);
  const [rows, setRows] = React.useState<ErrorReport[] | null>(null);
  const [err, setErr] = React.useState("");
  const load = React.useCallback(() => {
    api.opsErrors(all).then(r => { setRows(r); setErr(""); }).catch(ex => setErr(t(ex.message || "Could not load the errors")));
  }, [all]);
  React.useEffect(() => { load(); }, [load]);

  const resolve = async (id: string) => {
    try { await api.resolveError(id); toast(t("Marked as fixed"), { kind: "ok" }); load(); }
    catch (ex) { toast(t(ex.message || "Could not save"), { kind: "danger" }); }
  };

  return (
    <section className="plat-card">
      <div className="plat-hd">
        <h3>{t("Errors")}</h3>
        <FilterChips label={t("Errors")} value={all ? "all" : "open"} onChange={v => setAll(v === "all")}
          options={[{ id: "open", label: t("Open") }, { id: "all", label: t("All") }]} />
      </div>
      <p className="plat-note">{t("Crashes on the server and in the apps. The same error is one line with a count; you get an email at most once an hour per error (ALERT_EMAIL).")}</p>
      {err && <div className="hint-box"><Icon name="alert" size={14} /><div>{err}</div></div>}
      {rows === null && !err && <div className="fmeta">{t("Loading…")}</div>}
      {rows?.length === 0 && <EmptyState icon="check" title={t("No errors")} body={t("Nothing has gone wrong since the last fix.")} />}
      <div className="plat-list">
        {rows?.map(r => (
          <div key={r.id} className={`plat-err ${r.resolved_at ? "fixed" : ""}`}>
            <div className="plat-err-top">
              <Pill kind={r.source === "server" ? "danger" : "warn"}>{r.source === "server" ? t("Server") : t("App")}</Pill>
              <b className="plat-err-msg">{r.message}</b>
              {!r.resolved_at
                ? <button type="button" className="btn btn-sm" onClick={() => resolve(r.id)}><Icon name="check" size={11} />{t("Mark fixed")}</button>
                : <Pill kind="ok">{t("Fixed")}</Pill>}
            </div>
            <div className="plat-meta">
              {tn(r.count, "1 time", "{n} times")} · {t("last {date} {time}", { date: fmtDate(utc(r.last_at)), time: hm(utc(r.last_at)) })}
              {r.workspace_name ? ` · ${r.workspace_name}` : ""}{r.user_email ? ` · ${r.user_email}` : ""}{r.path ? ` · ${r.path}` : ""}
              {r.version ? ` · ${r.version}` : ""}
            </div>
            {(r.stack || r.user_agent) && (
              <details>
                <summary>{t("Technical details")}</summary>
                <pre className="plat-stack">{[r.user_agent, r.stack].filter(Boolean).join("\n\n")}</pre>
              </details>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

function ClientsPanel() {
  const [rows, setRows] = React.useState<PlatformClient[] | null>(null);
  const [payTo, setPayTo] = React.useState<PayTo | null>(null);
  const [err, setErr] = React.useState("");
  const [q, setQ] = React.useState("");
  const [editing, setEditing] = React.useState<string | null>(null);
  const load = React.useCallback(() => {
    api.opsClients().then(r => { setRows(r.clients); setPayTo(r.payTo); setErr(""); }).catch(ex => setErr(t(ex.message || "Could not load the clients")));
  }, []);
  React.useEffect(() => { load(); }, [load]);

  const shown = (rows || []).filter(c => !q || matches(`${c.name} ${c.owner_email || ""}`, q));
  const due = (rows || []).filter(c => c.state === "overdue" || c.state === "locked").length;

  const paid = async (c: PlatformClient) => {
    try { await api.markInvoicePaid(c.openInvoice!.id); toast(t("{code} marked paid", { code: c.openInvoice!.number }), { kind: "ok" }); load(); }
    catch (ex) { toast(t(ex.message || "Could not save"), { kind: "danger" }); }
  };

  return (
    <section className="plat-card">
      <div className="plat-hd">
        <h3>{t("Clients")}</h3>
        <SearchBox value={q} onChange={setQ} placeholder={t("Search companies…")} />
      </div>
      <p className="plat-note">
        {t("Each company's monthly price, free trial and what is paid. An invoice goes out a week before it is due; 14 days after an unpaid due date the company becomes read-only. Mark an invoice paid when the bank transfer arrives.")}
        {due > 0 && <> <b>{tn(due, "1 company is late.", "{n} companies are late.")}</b></>}
      </p>
      {err && <div className="hint-box"><Icon name="alert" size={14} /><div>{err}</div></div>}
      {rows === null && !err && <div className="fmeta">{t("Loading…")}</div>}
      <div className="plat-list">
        {shown.map(c => (
          <div key={c.id} className="plat-client">
            <div className="plat-err-top">
              <b className="plat-err-msg">{c.name}</b>
              <BillingPill state={c.state} />
              <button type="button" className="btn btn-sm" onClick={() => setEditing(editing === c.id ? null : c.id)}><Icon name="settings" size={11} />{t("Plan")}</button>
            </div>
            <div className="plat-meta">
              {c.owner_email || "—"} · {c.staff_limit ? t("{n} of {limit} staff", { n: c.staff, limit: c.staff_limit }) : tn(c.staff, "1 staff", "{n} staff")} · {tn(c.shops, "1 shop", "{n} shops")} · {tn(c.orders30, "1 order in 30 days", "{n} orders in 30 days")}
            </div>
            <div className="plat-meta">
              {c.plan_price > 0
                ? <>{t("{amount} a month", { amount: eur(c.plan_price) })}{c.coveredUntil ? ` · ${t("covered until {date}", { date: fmtDate(c.coveredUntil) })}` : ""}{c.trial_ends_on ? ` · ${t("trial until {date}", { date: fmtDate(c.trial_ends_on) })}` : ""}</>
                : t("No price set: free, never invoiced")}
              {c.billing_note ? ` · ${c.billing_note}` : ""}
            </div>
            {c.openInvoice && (
              <div className="plat-inv">
                <span>{t("{code} · {amount} · due {date}", { code: c.openInvoice.number, amount: eur(c.openInvoice.amount), date: fmtDate(c.openInvoice.due_on) })}</span>
                <button type="button" className="btn btn-sm" onClick={() => payTo && printSubscriptionInvoice(c.openInvoice!, payTo)}><Icon name="download" size={11} />{t("Print")}</button>
                <button type="button" className="btn-accent btn btn-sm" onClick={() => paid(c)}><Icon name="check" size={11} />{t("Mark paid")}</button>
              </div>
            )}
            {editing === c.id && <PlanForm client={c} onDone={() => { setEditing(null); load(); }} />}
          </div>
        ))}
      </div>
    </section>
  );
}

// Magazin's plans (the launch plan, 2026-10-23): a month, VAT included, and the staff logins each allows.
const PLANS = [{ name: "Start", price: 49, staff: 10 }, { name: "Biznes", price: 99, staff: 30 }, { name: "Pro", price: 199, staff: null }];

function PlanForm({ client: c, onDone }: { client: PlatformClient; onDone: () => void }) {
  const [price, setPrice] = React.useState(c.plan_price ? String(c.plan_price) : "");
  const [staffLimit, setStaffLimit] = React.useState(c.staff_limit ? String(c.staff_limit) : "");
  const [trial, setTrial] = React.useState(c.trial_ends_on || "");
  const [paidUntil, setPaidUntil] = React.useState(c.paid_until || "");
  const [note, setNote] = React.useState(c.billing_note || "");
  const [busy, setBusy] = React.useState(false);
  const [voidReason, setVoidReason] = React.useState("");
  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      await api.updateClientPlan(c.id, { price: Number(String(price).replace(",", ".")) || 0, trialEndsOn: trial || null, paidUntil: paidUntil || null, staffLimit: Number(staffLimit) || null, note });
      toast(t("Plan saved for {name}", { name: c.name }), { kind: "ok" }); onDone();
    } catch (ex) { toast(t(ex.message || "Could not save"), { kind: "danger" }); }
    finally { setBusy(false); }
  };
  const voidIt = async () => {
    try { await api.voidSubscriptionInvoice(c.openInvoice!.id, voidReason); toast(t("Invoice voided"), { kind: "warn" }); onDone(); }
    catch (ex) { toast(t(ex.message || "Could not save"), { kind: "danger" }); }
  };
  return (
    <form className="plat-form" onSubmit={save}>
      <div className="fchips plat-plans" role="group" aria-label={t("Plan")}>
        {PLANS.map(p => (
          <button key={p.name} type="button" className="fchip" aria-pressed={Number(String(price).replace(",", ".")) === p.price && (Number(staffLimit) || null) === p.staff}
            onClick={() => { setPrice(String(p.price)); setStaffLimit(p.staff ? String(p.staff) : ""); }}>
            {p.name} · {eur(p.price)} · {p.staff ? tn(p.staff, "1 staff", "{n} staff") : t("no staff limit")}
          </button>
        ))}
      </div>
      <FormField label={t("Monthly price (VAT included)")}><DecimalInput value={price} onChange={setPrice} placeholder="0,00" /></FormField>
      <FormField label={t("Staff logins allowed")}>
        <input type="number" inputMode="numeric" min={1} step={1} value={staffLimit} onChange={e => setStaffLimit(e.target.value)} placeholder={t("No limit")}
          title={t("Lowering it switches nobody off; it only stops new invites.")} />
      </FormField>
      <FormField label={t("Free trial until")}><input type="date" value={trial} onChange={e => setTrial(e.target.value)} /></FormField>
      <FormField label={t("Paid until")}><input type="date" value={paidUntil} onChange={e => setPaidUntil(e.target.value)} /></FormField>
      <FormField label={t("Note (only you see it)")}><input value={note} onChange={e => setNote(e.target.value)} maxLength={500} /></FormField>
      <div className="plat-form-actions">
        <button type="button" className="btn" onClick={onDone}>{t("Cancel")}</button>
        <button type="submit" className="btn-accent btn" disabled={busy}><Icon name="check" size={13} />{t("Save")}</button>
      </div>
      {c.openInvoice && (
        <div className="plat-void">
          <FormField label={t("Void {code} (issued by mistake)", { code: c.openInvoice.number })}>
            <input value={voidReason} onChange={e => setVoidReason(e.target.value)} placeholder={t("Reason")} />
          </FormField>
          <button type="button" className="btn btn-danger btn-sm" disabled={!voidReason.trim()} onClick={voidIt}>{t("Void invoice")}</button>
        </div>
      )}
    </form>
  );
}
