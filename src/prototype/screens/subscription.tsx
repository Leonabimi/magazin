// screens/subscription.tsx — the Owner's Magazin subscription (Workspace
// settings): price, state, the invoice to pay with the bank details, past
// invoices (backend/src/billing.ts).

import * as React from 'react'
import api from '../../api.ts'
import type { Subscription, SubscriptionInvoice } from '../../api.ts'
import { Icon, Pill } from '../ui.tsx'
import { eur, fmtDate, groupIban } from '../format.ts'
import { printSubscriptionInvoice } from '../invoice-print.ts'
import { t, tn } from '../../i18n.ts'

const STATE_LABEL: Record<string, string> = { free: "Free", trial: "Trial", active: "Paid", due_soon: "Due soon", overdue: "Overdue", locked: "Read-only" };
const STATE_KIND: Record<string, string> = { free: "", trial: "accent", active: "ok", due_soon: "warn", overdue: "danger", locked: "danger" };

export function BillingPill({ state }: { state: string }) {
  return <Pill kind={STATE_KIND[state] || ""}>{t(STATE_LABEL[state] || state)}</Pill>;
}

export function SubscriptionPanel() {
  const [data, setData] = React.useState<{ subscription: Subscription; invoices: SubscriptionInvoice[] } | null>(null);
  const [err, setErr] = React.useState("");
  React.useEffect(() => { api.billing().then(setData).catch(ex => setErr(t(ex.message || "Could not load the subscription"))); }, []);
  if (err) return <div className="hint-box"><Icon name="alert" size={14} /><div>{err}</div></div>;
  if (!data) return <div className="fmeta">{t("Loading…")}</div>;
  const s = data.subscription;
  const inv = s.openInvoice;
  // Still on the free trial (also in its last week, when the first invoice is already out).
  const onTrial = !!s.trialEndsOn && s.coveredUntil === s.trialEndsOn && (!s.paidUntil || s.paidUntil <= s.trialEndsOn);
  return (
    <div className="sub-panel">
      <div className="sub-row">
        <BillingPill state={s.state} />
        <span>{s.price > 0 ? t("{amount} a month", { amount: eur(s.price) }) : t("No subscription to pay")}</span>
        <span className="sub-muted">{s.staffLimit ? t("{n} of {limit} staff logins", { n: s.staff, limit: s.staffLimit }) : tn(s.staff, "1 staff login", "{n} staff logins")}</span>
        {s.coveredUntil && <span className="sub-muted">{onTrial ? t("free trial until {date}", { date: fmtDate(s.coveredUntil) }) : t("paid until {date}", { date: fmtDate(s.coveredUntil) })}</span>}
      </div>
      {inv && (
        <div className={`sub-due ${s.state === "overdue" || s.state === "locked" ? "late" : ""}`}>
          <div><b>{t("Invoice {code}: {amount}, due {date}", { code: inv.number, amount: eur(inv.amount), date: fmtDate(inv.due_on) })}</b></div>
          <div>{t("Pay by bank transfer and write {code} in the description.", { code: inv.number })}</div>
          {(s.payTo.iban || s.payTo.bank) && <div className="mono">{[s.payTo.iban && `IBAN ${groupIban(s.payTo.iban)}`, s.payTo.bank, s.payTo.name].filter(Boolean).join(" · ")}</div>}
          {s.state === "locked"
            ? <div>{t("The workspace is read-only until the payment is recorded. Nothing has been deleted.")}</div>
            : s.lockOn && <div className="sub-muted">{t("If it is still unpaid on {date}, the workspace becomes read-only until it is paid. Nothing is deleted.", { date: fmtDate(s.lockOn) })}</div>}
          <button type="button" className="btn btn-sm" onClick={() => printSubscriptionInvoice(inv, s.payTo)}><Icon name="download" size={11} />{t("Print or save as PDF")}</button>
        </div>
      )}
      {data.invoices.length > 0 && (
        <div className="rank-list">
          {data.invoices.map(i => (
            <div key={i.id} className="rank-item">
              <span className="rank-txt"><b>{i.number}</b><small>{fmtDate(i.period_from)} – {fmtDate(i.period_to)}</small></span>
              <span className="mono">{eur(i.amount)}</span>
              <Pill kind={i.status === "paid" ? "ok" : "warn"}>{i.status === "paid" ? t("Paid {date}", { date: fmtDate(i.paid_on) }) : t("Open")}</Pill>
              <button type="button" className="iconbtn" aria-label={t("Print")} title={t("Print")} onClick={() => printSubscriptionInvoice(i, s.payTo)}><Icon name="download" size={13} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
