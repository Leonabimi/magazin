// screens/invoices.tsx — invoice list + generation
//
// Live mode: renders real invoices from GET /invoices (issued by the order
// `invoice` pipeline step) and supports recording payments, undoing one booked
// by mistake (with a reason; backend/src/payments.ts says who may) and voiding.
// Offline mode: synthesises invoices from orders so the demo still populates.

import * as React from 'react'
import api from '../../api.ts'
import type { InvoicePayment, WorkspaceInfo } from '../../api.ts'
import { computeOrderTotals, sampleInvoiceOf } from '../data.tsx'
import { BrandMark, DecimalInput, EmptyState, FormField, Modal, PageHead } from './shared.tsx'
import { Avatar, Icon, Pill } from '../ui.tsx'
import { current, mzApp, toast } from '../runtime.ts'
import { daysBetween, eur, eur0, fmtDate, groupIban } from '../format.ts'
import { downloadCsv, methodName, printCreditNote, printInvoice } from '../invoice-print.ts'
import { standardVat, taxIdLabel } from '../country.ts'
import { useEscape } from '../use-escape.ts'
import { SalesBookDialog } from './sales-book.tsx'
import { DriverCash } from './cash.tsx'
import { t, tn } from '../../i18n.ts'

function InvoicesScreen({ orders, setOrders, invoices: liveInvoices = [], live = false, onRefresh }) {
  if (live) return <LiveInvoices invoices={liveInvoices} onRefresh={onRefresh} />;
  return <MockInvoices orders={orders} setOrders={setOrders} />;
}

// ── Live ────────────────────────────────────────────────────────────────
function LiveInvoices({ invoices, onRefresh }) {
  const [company, setCompany] = React.useState<WorkspaceInfo | null>(null);
  React.useEffect(() => { api.workspace().then(setCompany).catch(() => {}); }, []);
  const [tab, setTab] = React.useState("all");
  const [openInv, setOpenInv] = React.useState(null);
  const [payFor, setPayFor] = React.useState(null);
  const [bookOpen, setBookOpen] = React.useState(false);
  const [cashOpen, setCashOpen] = React.useState(false);
  const [voiding, setVoiding] = React.useState(false);
  const voidingRef = React.useRef(false);

  const norm = (i) => {
    const paid = Number(i.amount_paid) || 0;
    const total = Number(i.total) || 0;
    const credited = Number(i.amount_credited) || 0; // goods returned at delivery
    const creditUsed = Number(i.credit_used) || 0;   // paid from the shop's credit: not money received
    // Overdue is the server's flag (routes/invoices.ts): past its due date with a
    // balance, part-paid or not, the same rule as the owner dashboard.
    let status = i.status;
    const open = status !== "void" && status !== "paid";
    if (open) status = i.overdue ? "overdue" : paid > 0 ? "partial" : "open";
    return {
      id: i.id, code: i.code, orderId: i.order_id, orderCode: i.order_code, businessId: i.business_id, creditUsed, partPaid: open && paid > 0,
      customer: i.business_name || "—", email: i.business_email || "",
      customerVat: i.business_vat_id || "", customerAddress: [i.business_address, i.business_city].filter(Boolean).join(", "),
      issued: i.issue_date, due: i.due_date, supplied: i.supply_date || null,
      creditNote: i.credit_note || null, sealed: !!i.sealed, returns: i.returns || [], credited,
      subtotal: Number(i.subtotal) || 0, vat: Number(i.vat_total) || 0,
      total, paid, balance: status === "void" ? 0 : Math.max(0, total - paid - credited), status, raw: i,
    };
  };
  // Overdue first (oldest due date first), then open, then paid/void.
  const rank = { overdue: 0, partial: 1, open: 2, draft: 3, paid: 4, void: 5 };
  const rows = invoices.map(norm).sort((a, b) => (rank[a.status] - rank[b.status]) || String(a.due).localeCompare(String(b.due)));
  const late = (r) => (r.status === "overdue" || r.status === "partial") ? Math.max(0, daysBetween(r.due) || 0) : 0;
  const AGING_BUCKETS: [label: string, lo: number, hi: number][] = [[t("Current & 0–30 days"), 0, 30], [t("31–60 days"), 31, 60], [t("61–90 days"), 61, 90], [t("90+ days"), 91, Infinity]];
  const aging = AGING_BUCKETS.map(([label, lo, hi]) => {
    const inB = rows.filter(r => r.status !== "paid" && r.status !== "void" && late(r) >= lo && late(r) <= hi && (lo > 0 || r.balance > 0));
    return { label, n: inB.length, amt: inB.reduce((s, r) => s + r.balance, 0) };
  });
  const filtered = rows.filter(r => tab === "all" || r.status === tab || (tab === "open" && (r.status === "open" || r.status === "overdue" || r.status === "partial")));

  const outstanding = rows.filter(r => r.status !== "paid" && r.status !== "void").reduce((s, r) => s + r.balance, 0);
  const overdue = rows.filter(r => r.status === "overdue").reduce((s, r) => s + r.balance, 0);
  const collected = rows.reduce((s, r) => s + r.paid - r.creditUsed, 0);

  const tabs = [
    ["all", t("All"), rows.length],
    ["open", t("Open"), rows.filter(r => ["open", "overdue", "partial"].includes(r.status)).length],
    ["paid", t("Paid"), rows.filter(r => r.status === "paid").length],
    ["void", t("Void"), rows.filter(r => r.status === "void").length],
  ];

  const statusLabel = (r) => r.status === "overdue" && r.partPaid ? t("Overdue · part-paid")
    : t({ open: "Open", overdue: "Overdue", partial: "Part-paid", paid: "Paid", void: "Void" }[r.status] || r.status);
  const pill = (r) => <Pill kind={r.status === "void" ? undefined : ({ paid: "ok", overdue: "danger", partial: "accent" }[r.status] || "warn")} dot>{statusLabel(r)}</Pill>;

  return (<>
    <PageHead title={t("Invoices")} sub={`${tn(rows.length, "1 invoice", "{n} invoices")} · ${t("overdue first · one invoice per order")}`} actions={<>
      <button className="btn" disabled={!rows.length} onClick={() => downloadCsv(`invoices-${new Date().toISOString().slice(0, 10)}.csv`, [
        ["Invoice", "Order", "Customer", "Issued", "Due", "Subtotal", "VAT", "Total", "Paid", "Balance", "Status"].map(h => t(h)),
        ...rows.map(r => [r.code, r.orderCode, r.customer, r.issued, r.due, r.subtotal.toFixed(2), r.vat.toFixed(2), r.total.toFixed(2), r.paid.toFixed(2), r.balance.toFixed(2), statusLabel(r)]),
      ])}><Icon name="download" size={13} />{t("Export CSV")}</button>
      <button className="btn" onClick={() => setBookOpen(true)}><Icon name="book" size={13} />{t("VAT books")}</button>
      <button className="btn" onClick={() => setCashOpen(true)}><Icon name="truck" size={13} />{t("Driver cash")}</button>
      <button className="btn" onClick={() => onRefresh?.()}><Icon name="history" size={13} />{t("Refresh")}</button>
    </>} />
    <div className="page-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="kpi-grid">
        <div className="kpi"><div className="kpi-lbl">{t("Outstanding")}</div><div className="kpi-val tnum">{eur0(outstanding)}</div><div className="kpi-foot">{t("awaiting payment")}</div><div className="kpi-ic"><Icon name="invoice" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">{t("Overdue")}</div><div className={`kpi-val tnum${overdue > 0 ? " is-bad" : ""}`}>{eur0(overdue)}</div><div className="kpi-foot">{t("past due date")}</div><div className="kpi-ic"><Icon name="alert" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">{t("Collected")}</div><div className="kpi-val tnum">{eur0(collected)}</div><div className="kpi-foot">{t("lifetime payments")}</div><div className="kpi-ic"><Icon name="check" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">{t("Invoices")}</div><div className="kpi-val tnum">{rows.length}</div><div className="kpi-foot">{t("total issued")}</div><div className="kpi-ic"><Icon name="book" size={20} /></div></div>
      </div>

      <div className="inv-aging" role="list" aria-label={t("Unpaid balance by days overdue")}>
        {aging.map(b => (
          <div key={b.label} role="listitem" className={`inv-aging-b${b.amt > 0 && !b.label.startsWith("Current") ? " is-late" : ""}`}>
            <span>{b.label}</span><b className="tnum">{eur0(b.amt)}</b><small>{tn(b.n, "1 invoice", "{n} invoices")}</small>
          </div>
        ))}
      </div>

      <div className="seg seg-pill" style={{ width: "fit-content" }}>
        {tabs.map(([id, label, n]) => (
          <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{label} ({n})</button>
        ))}
      </div>

      {rows.length === 0 ? (
        <EmptyState icon="invoice" title={t("No invoices yet")} body={t("Invoices are created automatically when finance runs the invoice step on an approved order. Advance an order past “Approved” to see one here.")} />
      ) : (<>
        {/* Phones: one card per invoice, the next step as a full-width button (same shape as Receivables). */}
        <div className="ocards only-phone">
          {filtered.map(r => (
            <div key={r.id} className="ocard" role="button" tabIndex={0} onClick={() => setOpenInv(r)} onKeyDown={e => { if (e.key === "Enter") setOpenInv(r); }}>
              <div className="ocard-top">
                <div className="ocard-who"><b>{r.customer}</b><small><span className="mono">{r.code}</span>{r.orderCode ? ` · ${r.orderCode}` : ""}</small></div>
                <div className="ocard-total tnum">{eur(r.total)}</div>
              </div>
              <div className="ocard-meta">
                <span>{t("due {date}", { date: fmtDate(r.due) })}</span>
                {late(r) > 0 && <span className="inv-late">{tn(late(r), "1 day late", "{n} days late")}</span>}
                {r.balance > 0 && r.balance < r.total - 0.004 && <span>{t("Balance")} <b className="tnum">{eur(r.balance)}</b></span>}
                {pill(r)}
              </div>
              {r.status !== "paid" && r.status !== "void" && (
                <button className={`btn ocard-cta${r.status === "overdue" ? " btn-accent" : ""}`} onClick={e => { e.stopPropagation(); setPayFor(r); }}><Icon name="check" size={14} />{t("Record payment")}</button>
              )}
            </div>
          ))}
        </div>
        <div className="tbl-scroll only-wide"><table className="emp-table">
          <thead><tr><th>{t("Invoice")}</th><th>{t("Customer")}</th><th>{t("Order")}</th><th>{t("Issued")}</th><th>{t("Due")}</th><th className="num">{t("Total")}</th><th className="num">{t("Balance")}</th><th>{t("Status")}</th><th></th></tr></thead>
          <tbody>{filtered.map(r => (
            <tr key={r.id} className="emp-row" onClick={() => setOpenInv(r)}>
              <td className="mono"><b>{r.code}</b></td>
              <td>{r.customer}</td>
              <td className="mono">{r.orderCode || (r.orderId ? "—" : t("Manual"))}</td>
              <td className="nowrap">{fmtDate(r.issued)}</td>
              <td className="nowrap">{fmtDate(r.due)}{late(r) > 0 && <div className="inv-late">{tn(late(r), "1 day late", "{n} days late")}</div>}</td>
              <td className="num"><b>{eur(r.total)}</b></td>
              <td className="num">{eur(r.balance)}</td>
              <td>{pill(r)}</td>
              <td style={{ textAlign: "right" }} onClick={e => e.stopPropagation()}>
                {r.status !== "paid" && r.status !== "void" && (
                  <button className={`btn btn-sm${r.status === "overdue" ? " btn-accent" : ""}`} onClick={() => setPayFor(r)}><Icon name="check" size={11} />{t("Record payment")}</button>
                )}
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      </>)}
    </div>

    {openInv && <LiveInvoiceDoc inv={openInv} company={company} voiding={voiding} onClose={() => setOpenInv(null)} onPay={() => { setPayFor(openInv); setOpenInv(null); }} onUndone={() => { setOpenInv(null); onRefresh?.(); }} onVoid={async () => {
      // An issued invoice is never deleted: a credit note cancels it, with the reason on it.
      // What was already paid on it becomes the shop's credit. One at a time: a double
      // press must not ask twice.
      if (voidingRef.current) return;
      const paidNote = openInv.paid > 0 ? `\n${t("The {amount} already paid becomes the shop's credit.", { amount: eur(openInv.paid) })}` : "";
      const reason = window.prompt(t("Why is {code} being cancelled? This goes on the credit note.", { code: openInv.code }) + paidNote);
      if (reason == null) return;
      voidingRef.current = true; setVoiding(true);
      try {
        const r = await api.voidInvoice(openInv.id, reason.trim() || t("cancelled"));
        const done = r.orderCancelled ? t("{code} cancelled by credit note {credit}; order {order} is cancelled too", { code: openInv.code, credit: r.creditNote?.code || "", order: openInv.orderCode || "" }) : t("{code} cancelled by credit note {credit}", { code: openInv.code, credit: r.creditNote?.code || "" });
        toast(r.credited > 0 ? `${done} · ${t("{amount} paid goes to the shop's credit", { amount: eur(r.credited) })}` : done, { kind: "warn", ttl: r.credited > 0 ? 7000 : undefined });
        setOpenInv(null); onRefresh?.();
      }
      catch (ex) { toast(t(ex.message || "Void failed"), { kind: "danger" }); }
      finally { voidingRef.current = false; setVoiding(false); }
    }} />}

    {payFor && <PaymentModal inv={payFor} onClose={() => setPayFor(null)} onDone={async (amount, method, reference) => {
      try {
        await api.payInvoice(payFor.id, amount, method, reference);
        toast(method === "credit" ? t("{amount} of shop credit used on {code}", { amount: eur(Number(amount)), code: payFor.code }) : t("Payment of {amount} recorded", { amount: eur(Number(amount)) }), { kind: "ok" });
        setPayFor(null); onRefresh?.();
      } catch (ex) { toast(t(ex.message || "Payment failed"), { kind: "danger" }); }
    }} />}
    {bookOpen && <SalesBookDialog onClose={() => setBookOpen(false)} />}
    {cashOpen && <Modal onClose={() => setCashOpen(false)} title={t("Driver cash")} sub={t("Count each driver's cash against what they took at the door")}><DriverCash canConfirm /></Modal>}
  </>);
}

// Stored value → label (the server keeps the value).
const PAY_METHODS = [["transfer", "Bank transfer"], ["cash", "Cash"], ["card", "Card"], ["cheque", "Cheque"], ["other", "Other"]];

/**
 * Record a payment against one invoice. `inv` needs code, customer and balance.
 * With `businessId`, a shop that has credit (money we owe it) also gets "Shop
 * credit" as a method, with its amount, but the usual method stays chosen: the
 * credit is used only when Finance picks it. The credit's answer never changes
 * what the clerk chose or typed. One save at a time: a double press books once.
 */
function PaymentModal({ inv, onClose, onDone }) {
  const [amount, setAmount] = React.useState(inv.balance.toFixed(2));
  const [method, setMethod] = React.useState("transfer");
  const [reference, setReference] = React.useState("");
  const [credit, setCredit] = React.useState(0);
  const [saving, setSaving] = React.useState(false);
  const busy = React.useRef(false);
  const typed = React.useRef(false);   // the clerk changed the amount: switching method leaves it alone
  React.useEffect(() => {
    if (!inv.businessId || !mzApp.current?.live) return;
    let alive = true;
    api.shopCredit(inv.businessId).then(c => { if (alive && c.available > 0.004) setCredit(c.available); }).catch(() => {});
    return () => { alive = false; };
  }, [inv.businessId]);
  const pick = (m) => { setMethod(m); if (!typed.current) setAmount((m === "credit" ? Math.min(credit, inv.balance) : inv.balance).toFixed(2)); };
  const max = method === "credit" ? Math.min(credit, inv.balance) : inv.balance;
  const amt = Number(amount);
  const ok = amt > 0 && amt <= max + 0.001;
  const save = async () => {
    if (busy.current) return;
    busy.current = true; setSaving(true);
    try { await onDone(amount, method, reference); }
    finally { busy.current = false; setSaving(false); }
  };
  return (
    <Modal onClose={onClose} title={<>{t("Record payment")} · <span className="nowrap">{inv.code}</span></>} sub={`${inv.customer} · ${t("balance {amount}", { amount: eur(inv.balance) })}`}>
      {credit > 0 && <div className="hint-box" style={{ marginBottom: 10 }}><Icon name="invoice" size={14} /><div>{t("{name} has {amount} in shop credit.", { name: inv.customer, amount: eur(credit) })}</div></div>}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)", gap: 10 }}>
        <FormField label={t("Amount (€)")}><DecimalInput value={amount} onChange={v => { typed.current = true; setAmount(v); }} autoFocus /></FormField>
        <FormField label={t("Method")}>
          <select value={method} onChange={e => pick(e.target.value)}>
            {PAY_METHODS.map(([m, label]) => <option key={m} value={m}>{t(label)}</option>)}
            {credit > 0 && <option value="credit">{t("Shop credit")} · {eur(credit)}</option>}
          </select>
        </FormField>
      </div>
      <FormField label={t("Reference (optional)")}><input value={reference} onChange={e => setReference(e.target.value)} placeholder={t("Bank ref, cheque no…")} /></FormField>
      <div className="modal-foot">
        <span style={{ marginRight: "auto", fontSize: 12, color: "var(--ink-3)" }}>{ok ? t("Ready") : method === "credit" ? t("Up to {amount}", { amount: eur(max) }) : t("Amount must be between 0 and the balance")}</span>
        <button className="btn" onClick={onClose}>{t("Cancel")}</button>
        <button className="btn-accent btn" disabled={!ok || saving} onClick={save}><Icon name="check" size={13} />{t("Record payment")}</button>
      </div>
    </Modal>
  );
}

// Why a payment can't be undone (payments.ts → undoBlock), for the person who records payments.
const UNDO_BLOCKED: Record<string, string> = {
  UNDO_TOO_LATE: "Only the Owner can undo it after the day it was recorded",
  CASH_COUNTED: "The driver's cash for that day is counted",
  RECEIPT_PRINTED: "On a fiscal receipt: cancel the receipt instead",
};

/**
 * One payment on the invoice. An undone one stays, struck through, with the day
 * (and, for staff, why). With `onUndo`, the person may undo it: an Undo button.
 */
function PaymentLine({ p, onUndo, busy }: { p: InvoicePayment; onUndo?: () => void; busy: boolean }) {
  const blocked = p.undo_blocked && UNDO_BLOCKED[p.undo_blocked];
  return (
    <div className={`inv-pay${p.undone_on ? " is-undone" : ""}`}>
      <span>
        {fmtDate(p.received_on)} · {methodName(p.method)}{p.reference ? ` · ${p.reference}` : ""}
        {p.undone_on && <small>{t("Undone {date}", { date: fmtDate(p.undone_on) })}{p.undo_reason ? `: ${p.undo_reason}` : ""}{p.undone_by ? ` · ${p.undone_by}` : ""}</small>}
        {!p.undone_on && blocked && <small>{t(blocked)}</small>}
      </span>
      <span className="inv-pay-amt">
        <span className="tnum">{eur(p.amount)}</span>
        {onUndo && <button type="button" className="btn btn-sm" disabled={busy} onClick={onUndo}><Icon name="history" size={11} />{t("Undo")}</button>}
      </span>
    </div>
  );
}

/** A ready-to-send email about one invoice, opened in the person's own mail app. */
function invoiceMailto(inv, supplier: string) {
  const subject = supplier ? t("Invoice {code} from {supplier}", { code: inv.code, supplier }) : `${t("Invoice")} ${inv.code}`;
  const due = inv.balance > 0
    ? t("Balance due: {amount} by {date}.", { amount: eur(inv.balance), date: fmtDate(inv.due) })
    : t("This invoice is paid in full. Thank you!");
  const body = [
    t("Hello {name},", { name: inv.customer }),
    "",
    inv.orderCode ? t("Here are the details of invoice {code} for order {order}:", { code: inv.code, order: inv.orderCode }) : t("Here are the details of invoice {code}:", { code: inv.code }),
    t("Total: {amount} (VAT included)", { amount: eur(inv.total) }),
    due,
    "",
    t("You can download the PDF any time from the Invoices screen of your Magazin app."),
    "",
    t("Thank you,"),
    supplier,
  ].join("\n");
  return `mailto:${encodeURIComponent(inv.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function LiveInvoiceDoc({ inv, company, voiding = false, onClose, onPay, onVoid, onUndone }: { inv: any; company: WorkspaceInfo | null; voiding?: boolean; onClose: () => void; onPay: () => void; onVoid: () => void; onUndone?: () => void }) {
  const bg = React.useRef<HTMLDivElement>(null);
  useEscape(bg, onClose);
  // Show the parties as frozen on the invoice when it was issued, like the printout.
  const [frozen, setFrozen] = React.useState<{ supplier?: WorkspaceInfo; customer?: { name: string; address?: string; city?: string; nui?: string; vatNumber?: string }; payments?: InvoicePayment[] } | null>(null);
  React.useEffect(() => {
    let alive = true;
    api.invoice(inv.id).then(r => { if (alive) setFrozen({ supplier: r.supplier, customer: r.customer, payments: r.payments || [] }); }).catch(() => {});
    return () => { alive = false; };
  }, [inv.id]);
  // Undo a payment booked by mistake: the reason is required; one at a time.
  const [undoing, setUndoing] = React.useState(false);
  const undoingRef = React.useRef(false);
  const undo = async (p: InvoicePayment) => {
    if (undoingRef.current) return;
    const reason = window.prompt(t("Why is this payment being undone? {amount} on {code} will be owed again.", { amount: eur(p.amount), code: inv.code }));
    if (reason == null) return;
    if (reason.trim().length < 3) { toast(t("Say why the payment is being undone"), { kind: "danger" }); return; }
    undoingRef.current = true; setUndoing(true);
    try {
      await api.undoPayment(p.id, reason.trim());
      toast(p.method === "credit" ? t("Payment of {amount} undone; the shop credit is back", { amount: eur(p.amount) }) : t("Payment of {amount} undone; {code} owes it again", { amount: eur(p.amount), code: inv.code }), { kind: "warn" });
      mzApp.current?.reload();
      onUndone?.();
    } catch (ex) {
      toast(ex.code && UNDO_BLOCKED[ex.code] ? t(UNDO_BLOCKED[ex.code]) : ex.code === "ALREADY_UNDONE" ? t("This payment was already undone") : t(ex.message || "Could not undo the payment"), { kind: "danger" });
    } finally { undoingRef.current = false; setUndoing(false); }
  };
  if (frozen?.supplier) company = { ...company, ...frozen.supplier } as WorkspaceInfo;
  const billTo = frozen?.customer ? { name: frozen.customer.name, vat: frozen.customer.nui, vatNumber: frozen.customer.vatNumber, address: [frozen.customer.address, frozen.customer.city].filter(Boolean).join(", ") } : { name: inv.customer, vat: inv.customerVat, vatNumber: "", address: inv.customerAddress };
  const supplier = company?.name || String(mzApp.current?.user?.company || t("Your company"));
  return (
    <div className="modal-bg" ref={bg} onClick={onClose}>
      <div className="inv-doc" onClick={e => e.stopPropagation()}>
        <div className="inv-doc-hd">
          <div>
            <div style={{ marginBottom: 8 }}><BrandMark size={40} /></div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>{supplier}</div>
            {company?.vat_id || company?.address ? (
              <div className="inv-doc-party">
                {company.vat_id && <span>{taxIdLabel()} {company.vat_id}</span>}
                {company.vat_number && <span>{t("VAT no.")} {company.vat_number}</span>}
                {company.address && <span>{company.address}</span>}
                {(company.phone || company.email) && <span>{[company.phone, company.email].filter(Boolean).join(" · ")}</span>}
              </div>
            ) : (
              <div style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 2 }}>{t("Add your address and tax ID in Workspace settings")}</div>
            )}
          </div>
          <div className="inv-doc-no">
            <div style={{ fontSize: 12, fontWeight: 500, color: "var(--ink-3)" }}>{t("Invoice")}</div>
            <div className="mono nowrap" style={{ fontSize: 24, fontWeight: 600, letterSpacing: "-0.02em" }}>{inv.code}</div>
            <div style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 4 }}>{t("Issued")} {fmtDate(inv.issued)}{inv.supplied ? ` · ${t("Date of supply")} ${fmtDate(inv.supplied)}` : ""} · {t("Due")} {fmtDate(inv.due)}</div>
            {inv.sealed && <div className="inv-sealed" title={t("Sealed in the fiscal register when it was issued; it can't be changed, only cancelled by a credit note.")}><Icon name="lock" size={10} />{t("Sealed")}</div>}
          </div>
        </div>
        {inv.creditNote && (
          <div className="inv-credit">
            <Icon name="alert" size={13} />
            <span>{t("Cancelled by credit note {code} on {date}: {reason}", { code: inv.creditNote.code, date: fmtDate(inv.creditNote.issue_date), reason: inv.creditNote.reason })}</span>
            <button type="button" className="btn btn-sm" onClick={() => printCreditNote(inv.creditNote.id).catch(ex => toast(t(ex.message || "Could not print"), { kind: "danger" }))}><Icon name="download" size={11} />{t("Credit note")}</button>
          </div>
        )}
        {inv.returns?.length > 0 && (
          <div className="inv-credit">
            <Icon name="return" size={13} />
            <span>{t("Goods returned at delivery: {amount} credited", { amount: eur(inv.credited) })}</span>
            {inv.returns.map(cn => (
              <button key={cn.id} type="button" className="btn btn-sm" onClick={() => printCreditNote(cn.id).catch(ex => toast(t(ex.message || "Could not print"), { kind: "danger" }))}><Icon name="download" size={11} />{cn.code}</button>
            ))}
          </div>
        )}
        <div className="inv-doc-billto">
          <div style={{ fontSize: 12, fontWeight: 500, color: "var(--ink-3)" }}>{t("Bill to")}</div>
          <div style={{ fontWeight: 600, fontSize: 15, marginTop: 4 }}>{billTo.name}</div>
          {(billTo.vat || billTo.vatNumber || billTo.address) && (
            <div className="inv-doc-party">
              {billTo.vat && <span>{taxIdLabel()} {billTo.vat}</span>}
              {billTo.vatNumber && <span>{t("VAT no.")} {billTo.vatNumber}</span>}
              {billTo.address && <span>{billTo.address}</span>}
            </div>
          )}
        </div>
        <div className="inv-doc-totals" style={{ marginTop: 20 }}>
          <div><span>{t("Subtotal")}</span><span className="tnum">{eur(inv.subtotal)}</span></div>
          <div><span>{t("VAT")}</span><span className="tnum">{eur(inv.vat)}</span></div>
          <div><span>{t("Paid")}</span><span className="tnum">{inv.paid > 0 ? `−${eur(inv.paid)}` : eur(0)}</span></div>
          <div className="grand"><span>{t("Balance due")}</span><span className="tnum">{eur(inv.balance)}</span></div>
        </div>
        {frozen?.payments?.length > 0 && (
          <div className="inv-pays">
            <div className="inv-pays-hd">{t("Payments")}</div>
            {frozen.payments.map(p => (
              <PaymentLine key={p.id} p={p} busy={undoing} onUndo={p.undo_blocked === null && !p.undone_on ? () => undo(p) : undefined} />
            ))}
          </div>
        )}
        <div className="inv-doc-foot">
          <div style={{ fontSize: 12, color: "var(--ink-3)" }}>{company?.iban ? <>{t("Bank transfer")} · <span className="mono">IBAN {groupIban(company.iban)}</span></> : t("Payment by bank transfer")}</div>
          <div className="inv-doc-actions">
            <button className="btn" onClick={onClose}>{t("Close")}</button>
            <button className="btn" onClick={() => printInvoice(inv.id, supplier).catch(ex => toast(t(ex.message || "Could not print the invoice"), { kind: "danger" }))}><Icon name="download" size={12} />{t("Print / PDF")}</button>
            {inv.email && inv.status !== "void" && <a className="btn" href={invoiceMailto(inv, supplier)}><Icon name="msg" size={12} />{t("Email customer")}</a>}
            {inv.status !== "void" && !(inv.credited > 0) && (
              <button className="btn" disabled={voiding} onClick={onVoid}><Icon name="x" size={12} />{t("Cancel with credit note")}</button>
            )}
            {inv.status !== "paid" && inv.status !== "void" && (
              <button className="btn-accent btn" onClick={onPay}><Icon name="check" size={12} />{t("Record payment")}</button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ── Offline / demo (synthetic) ─────────────────────────────────────────
function MockInvoices({ orders, setOrders }) {
  const invoiceable = orders.filter(o => o.stage === "approved" || o.stage === "picking" || o.stage === "delivery" || o.stage === "delivered");
  const [tab, setTab] = React.useState("all");
  const [openInv, setOpenInv] = React.useState(null);

  // The sample workspace's invoices (data.tsx): issued at the finance step, paid or open.
  // An order approved but not yet invoiced is a draft.
  const invoices = invoiceable.map((o) => {
    const inv = sampleInvoiceOf(o.id);
    return {
      id: inv?.code || `INV-${o.id.replace("ORD-","")}`,
      order: o,
      issued: inv ? fmtDate(inv.issue_date, { year: false }) : "—",
      due: inv ? fmtDate(inv.due_date, { year: false }) : "—",
      status: inv ? inv.status : "draft",
      overdue: !!inv?.overdue,
    };
  });

  const filtered = invoices.filter(inv => tab === "all" || inv.status === tab);
  const totalOpen = invoices.filter(i => i.status === "open").reduce((s, i) => s + i.order.total, 0);
  const totalPaid = invoices.filter(i => i.status === "paid").reduce((s, i) => s + i.order.total, 0);
  const totalDraft = invoices.filter(i => i.status === "draft").reduce((s, i) => s + i.order.total, 0);

  return (<>
    <PageHead title={t("Invoices")} sub={`${tn(invoices.length, "1 invoice", "{n} invoices")} · ${t("pay within {n} days", { n: 30 })}`} actions={
      <>
        <button className="btn" disabled={!invoices.length} onClick={() => downloadCsv("invoices.csv", [["Invoice", "Order", "Customer", "Issued", "Due", "Total", "Status"].map(h => t(h)), ...invoices.map(i => [i.id, i.order.id, i.order.client?.name, i.issued, i.due, i.order.total, i.status])])}><Icon name="download" />{t("Export CSV")}</button>
        <button className="btn-accent btn"><Icon name="bolt" />{t("Auto-invoice queue")}</button>
      </>
    } />
    <div className="page-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="kpi-grid">
        <div className="kpi"><div className="kpi-lbl">{t("Outstanding")}</div><div className="kpi-val tnum">{eur0(totalOpen)}</div><div className="kpi-foot">{t("awaiting payment")}</div><div className="kpi-ic"><Icon name="invoice" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">{t("Drafts")}</div><div className="kpi-val tnum">{eur0(totalDraft)}</div><div className="kpi-foot">{t("to be sent")}</div><div className="kpi-ic"><Icon name="book" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">{t("Paid (30d)")}</div><div className="kpi-val tnum">{eur0(totalPaid)}</div><div className="kpi-foot">{tn(invoices.filter(i => i.status === "paid").length, "across 1 invoice", "across {n} invoices")}</div><div className="kpi-ic"><Icon name="check" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">{t("Avg DSO")}</div><div className="kpi-val tnum">22d</div><div className="kpi-foot">{t("below 30d target")}</div><div className="kpi-ic"><Icon name="clock" size={20} /></div></div>
      </div>

      <div className="seg seg-pill" style={{ width: "fit-content" }}>
        <button aria-pressed={tab==="all"} onClick={()=>setTab("all")}>{t("All")} ({invoices.length})</button>
        <button aria-pressed={tab==="draft"} onClick={()=>setTab("draft")}>{t("Drafts")} ({invoices.filter(i=>i.status==="draft").length})</button>
        <button aria-pressed={tab==="open"} onClick={()=>setTab("open")}>{t("Open")} ({invoices.filter(i=>i.status==="open").length})</button>
        <button aria-pressed={tab==="paid"} onClick={()=>setTab("paid")}>{t("Paid")} ({invoices.filter(i=>i.status==="paid").length})</button>
      </div>

      {/* Phones: one card per invoice, as on the live screen. */}
      <div className="ocards only-phone">
        {filtered.map(inv => (
          <div key={inv.id} className="ocard" role="button" tabIndex={0} onClick={() => setOpenInv(inv)} onKeyDown={e => { if (e.key === "Enter") setOpenInv(inv); }}>
            <div className="ocard-top">
              <div className="ocard-who"><b>{inv.order.client.name}</b><small><span className="mono">{inv.id}</span> · {inv.order.id}</small></div>
              <div className="ocard-total tnum">{eur(inv.order.total)}</div>
            </div>
            <div className="ocard-meta">
              <span>{t("due {date}", { date: inv.due })}</span>
              {inv.status === "paid" ? <Pill kind="ok" dot>{t("Paid")}</Pill> : inv.status === "open" ? <Pill kind={inv.overdue ? "danger" : "warn"} dot>{inv.overdue ? t("Overdue") : t("Open")}</Pill> : <Pill kind="accent" dot>{t("Draft")}</Pill>}
            </div>
          </div>
        ))}
      </div>
      <div className="tbl-scroll only-wide"><table className="emp-table">
        <thead><tr><th>{t("Invoice")}</th><th>{t("Customer")}</th><th>{t("Order")}</th><th>{t("Issued")}</th><th>{t("Due")}</th><th>{t("Subtotal")}</th><th>{t("VAT")}</th><th>{t("Total")}</th><th>{t("Status")}</th><th></th></tr></thead>
        <tbody>{filtered.map(inv => {
          const totals = computeOrderTotals(inv.order, current.PRODUCTS);
          const sub = totals.subtotal;
          const vat = totals.vatTotal;
          return (
            <tr key={inv.id} className="emp-row" onClick={() => setOpenInv(inv)}>
              <td className="mono"><b>{inv.id}</b></td>
              <td><div style={{ display: "flex", alignItems: "center", gap: 8 }}><Avatar name={inv.order.client.name} color={inv.order.client.color} size={24} /><span>{inv.order.client.name}</span></div></td>
              <td className="mono">{inv.order.id}</td>
              <td>{inv.issued}</td>
              <td>{inv.due}</td>
              <td className="mono">{eur(sub)}</td>
              <td className="mono">{eur(vat)}</td>
              <td className="mono"><b>{eur(inv.order.total)}</b></td>
              <td>{inv.status === "paid" ? <Pill kind="ok" dot>{t("Paid")}</Pill> : inv.status === "open" ? <Pill kind={inv.overdue ? "danger" : "warn"} dot>{inv.overdue ? t("Overdue") : t("Open")}</Pill> : <Pill kind="accent" dot>{t("Draft")}</Pill>}</td>
              <td style={{ textAlign: "right" }}>
                <button className="btn btn-sm" onClick={e => { e.stopPropagation(); setOpenInv(inv); }}><Icon name="eye" size={11} />{t("View")}</button>
              </td>
            </tr>
          );
        })}</tbody>
      </table></div>
    </div>

    {openInv && <InvoicePreview inv={openInv} onClose={() => setOpenInv(null)} />}
  </>);
}

function InvoicePreview({ inv, onClose }) {
  const o = inv.order;
  const totals = computeOrderTotals(o, current.PRODUCTS);
  // Group VAT by rate so multi-rate orders show the correct breakdown.
  const byRate: Record<string, number> = {};
  for (const l of o.lines) {
    const p = (current.PRODUCTS || []).find(p => p.sku === l.sku);
    const rate = p?.vat ?? standardVat();
    const lineTotal = l.price * l.qty;
    const sub = lineTotal / (1 + rate / 100);
    byRate[rate] = (byRate[rate] || 0) + (lineTotal - sub);
  }
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="inv-doc" onClick={e => e.stopPropagation()}>
        <div className="inv-doc-hd">
          <div>
            <div style={{ marginBottom: 8 }}><BrandMark size={40} /></div>
            <div style={{ fontWeight: 700, fontSize: 16 }}>{mzApp.current?.user?.company || "Your company"}</div>
            <div style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 2 }}>{t("Add your address and tax ID in Workspace settings")}</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 12, fontWeight: 500, color: "var(--ink-3)" }}>{t("Invoice")}</div>
            <div className="mono" style={{ fontSize: 24, fontWeight: 600, letterSpacing: "-0.02em" }}>{inv.id}</div>
            <div style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 4 }}>{t("Issued")} {fmtDate(inv.issued)} · {t("Due")} {fmtDate(inv.due)}</div>
            <div style={{ marginTop: 8 }}>{inv.status === "paid" ? <Pill kind="ok" dot>{t("Paid")}</Pill> : inv.status === "open" ? <Pill kind={inv.overdue ? "danger" : "warn"} dot>{inv.overdue ? t("Overdue") : t("Open")}</Pill> : <Pill kind="accent" dot>{t("Draft")}</Pill>}</div>
          </div>
        </div>

        <div className="inv-doc-billto">
          <div style={{ fontSize: 12, fontWeight: 500, color: "var(--ink-3)" }}>{t("Bill to")}</div>
          <div style={{ fontWeight: 600, fontSize: 15, marginTop: 4 }}>{o.client.name}</div>
          <div style={{ fontSize: 12.5, color: "var(--ink-3)", marginTop: 2 }}>{o.client.city} · {o.client.contact || "—"} · {o.client.email || "—"}</div>
        </div>

        <table className="inv-doc-tbl">
          <thead><tr><th>{t("SKU")}</th><th>{t("Description")}</th><th style={{ textAlign: "right" }}>{t("Qty")}</th><th style={{ textAlign: "right" }}>{t("Unit")}</th><th style={{ textAlign: "right" }}>{t("Subtotal")}</th></tr></thead>
          <tbody>{o.lines.map(l => (
            <tr key={l.sku}><td className="mono">{l.sku}</td><td>{l.name}</td><td style={{ textAlign: "right" }} className="mono">{l.qty}</td><td style={{ textAlign: "right" }} className="mono">{eur(l.price)}</td><td style={{ textAlign: "right" }} className="mono"><b>{eur(l.price * l.qty)}</b></td></tr>
          ))}</tbody>
        </table>

        <div className="inv-doc-totals">
          <div><span>{t("Subtotal")}</span><span className="mono">{eur(totals.subtotal)}</span></div>
          {Object.entries(byRate).sort((a,b) => +a[0] - +b[0]).map(([rate, val]) => (
            <div key={rate}><span>{t("VAT {rate}%", { rate })}</span><span className="mono">{eur(val)}</span></div>
          ))}
          <div className="grand"><span>{t("Total due")}</span><span className="mono">{eur(totals.total)}</span></div>
        </div>

        <div className="inv-doc-foot">
          <div style={{ fontSize: 12, color: "var(--ink-3)" }}>{t("Payment terms: NET 30")}</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn" onClick={onClose}>{t("Close")}</button>
            <button className="btn"><Icon name="download" size={12} />{t("PDF")}</button>
            <button className="btn-accent btn"><Icon name="msg" size={12} />{t("Send to customer")}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export { InvoicesScreen, PaymentModal };
