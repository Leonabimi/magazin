// screens/invoices.jsx — invoice list + generation
//
// Live mode: renders real invoices from GET /invoices (issued by the order
// `invoice` pipeline step) and supports recording payments / voiding.
// Offline mode: synthesises invoices from orders so the demo still populates.

import * as React from 'react'
import api from '../../api.ts'
import type { WorkspaceInfo } from '../../api.ts'
import { computeOrderTotals } from '../data.tsx'
import { BrandMark, EmptyState, FormField, Modal, PageHead } from './shared.tsx'
import { Avatar, Icon, Pill } from '../ui.tsx'
import { current, mzApp, toast } from '../runtime.ts'
import { daysBetween, eur, eur0, fmtDate, groupIban } from '../format.ts'
import { downloadCsv, printInvoice } from '../invoice-print.ts'
import { standardVat, taxIdLabel } from '../country.ts'
import { useEscape } from '../use-escape.ts'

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

  const norm = (i) => {
    const paid = Number(i.amount_paid) || 0;
    const total = Number(i.total) || 0;
    let status = i.status;
    if (status !== "void" && status !== "paid") status = paid > 0 ? "partial" : (i.overdue ? "overdue" : "open");
    return {
      id: i.id, code: i.code, orderId: i.order_id, orderCode: i.order_code,
      customer: i.business_name || "—", email: i.business_email || "",
      customerVat: i.business_vat_id || "", customerAddress: [i.business_address, i.business_city].filter(Boolean).join(", "),
      issued: i.issue_date, due: i.due_date,
      subtotal: Number(i.subtotal) || 0, vat: Number(i.vat_total) || 0,
      total, paid, balance: total - paid, status, raw: i,
    };
  };
  // Overdue first (oldest due date first), then open, then paid/void.
  const rank = { overdue: 0, partial: 1, open: 2, draft: 3, paid: 4, void: 5 };
  const rows = invoices.map(norm).sort((a, b) => (rank[a.status] - rank[b.status]) || String(a.due).localeCompare(String(b.due)));
  const late = (r) => (r.status === "overdue" || r.status === "partial") ? Math.max(0, daysBetween(r.due) || 0) : 0;
  const AGING_BUCKETS: [label: string, lo: number, hi: number][] = [["Current & 0–30 days", 0, 30], ["31–60 days", 31, 60], ["61–90 days", 61, 90], ["90+ days", 91, Infinity]];
  const aging = AGING_BUCKETS.map(([label, lo, hi]) => {
    const inB = rows.filter(r => r.status !== "paid" && r.status !== "void" && late(r) >= lo && late(r) <= hi && (lo > 0 || r.balance > 0));
    return { label, n: inB.length, amt: inB.reduce((s, r) => s + r.balance, 0) };
  });
  const filtered = rows.filter(r => tab === "all" || r.status === tab || (tab === "open" && (r.status === "open" || r.status === "overdue" || r.status === "partial")));

  const outstanding = rows.filter(r => r.status !== "paid" && r.status !== "void").reduce((s, r) => s + r.balance, 0);
  const overdue = rows.filter(r => r.status === "overdue").reduce((s, r) => s + r.balance, 0);
  const collected = rows.reduce((s, r) => s + r.paid, 0);

  const tabs = [
    ["all", "All", rows.length],
    ["open", "Open", rows.filter(r => ["open", "overdue", "partial"].includes(r.status)).length],
    ["paid", "Paid", rows.filter(r => r.status === "paid").length],
    ["void", "Void", rows.filter(r => r.status === "void").length],
  ];

  const pill = (s) => s === "paid" ? <Pill kind="ok" dot>Paid</Pill>
    : s === "void" ? <Pill dot>Void</Pill>
    : s === "overdue" ? <Pill kind="danger" dot>Overdue</Pill>
    : s === "partial" ? <Pill kind="accent" dot>Part-paid</Pill>
    : <Pill kind="warn" dot>Open</Pill>;

  return (<>
    <PageHead title="Invoices" sub={`${rows.length} invoice${rows.length === 1 ? "" : "s"} · overdue first · one invoice per order`} actions={<>
      <button className="btn" disabled={!rows.length} onClick={() => downloadCsv(`invoices-${new Date().toISOString().slice(0, 10)}.csv`, [
        ["Invoice", "Order", "Customer", "Issued", "Due", "Subtotal", "VAT", "Total", "Paid", "Balance", "Status"],
        ...rows.map(r => [r.code, r.orderCode, r.customer, r.issued, r.due, r.subtotal.toFixed(2), r.vat.toFixed(2), r.total.toFixed(2), r.paid.toFixed(2), r.balance.toFixed(2), r.status]),
      ])}><Icon name="download" size={13} />Export CSV</button>
      <button className="btn" onClick={() => onRefresh?.()}><Icon name="history" size={13} />Refresh</button>
    </>} />
    <div className="page-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="kpi-grid">
        <div className="kpi"><div className="kpi-lbl">Outstanding</div><div className="kpi-val tnum">{eur0(outstanding)}</div><div className="kpi-foot">awaiting payment</div><div className="kpi-ic"><Icon name="invoice" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">Overdue</div><div className={`kpi-val tnum${overdue > 0 ? " is-bad" : ""}`}>{eur0(overdue)}</div><div className="kpi-foot">past due date</div><div className="kpi-ic"><Icon name="alert" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">Collected</div><div className="kpi-val tnum">{eur0(collected)}</div><div className="kpi-foot">lifetime payments</div><div className="kpi-ic"><Icon name="check" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">Invoices</div><div className="kpi-val tnum">{rows.length}</div><div className="kpi-foot">total issued</div><div className="kpi-ic"><Icon name="book" size={20} /></div></div>
      </div>

      <div className="inv-aging" role="list" aria-label="Unpaid balance by days overdue">
        {aging.map(b => (
          <div key={b.label} role="listitem" className={`inv-aging-b${b.amt > 0 && !b.label.startsWith("Current") ? " is-late" : ""}`}>
            <span>{b.label}</span><b className="tnum">{eur0(b.amt)}</b><small>{b.n} invoice{b.n === 1 ? "" : "s"}</small>
          </div>
        ))}
      </div>

      <div className="seg seg-pill" style={{ width: "fit-content" }}>
        {tabs.map(([id, label, n]) => (
          <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}>{label} ({n})</button>
        ))}
      </div>

      {rows.length === 0 ? (
        <EmptyState icon="invoice" title="No invoices yet" body="Invoices are created automatically when finance runs the invoice step on an approved order. Advance an order past “Approved” to see one here." />
      ) : (
        <div className="tbl-scroll"><table className="emp-table">
          <thead><tr><th>Invoice</th><th>Customer</th><th>Order</th><th>Issued</th><th>Due</th><th className="num">Total</th><th className="num">Balance</th><th>Status</th><th></th></tr></thead>
          <tbody>{filtered.map(r => (
            <tr key={r.id} className="emp-row" onClick={() => setOpenInv(r)}>
              <td className="mono"><b>{r.code}</b></td>
              <td>{r.customer}</td>
              <td className="mono">{r.orderCode || (r.orderId ? "—" : "Manual")}</td>
              <td>{fmtDate(r.issued)}</td>
              <td>{fmtDate(r.due)}{late(r) > 0 && <div className="inv-late">{late(r)} day{late(r) === 1 ? "" : "s"} late</div>}</td>
              <td className="num"><b>{eur(r.total)}</b></td>
              <td className="num">{eur(r.balance)}</td>
              <td>{pill(r.status)}</td>
              <td style={{ textAlign: "right" }} onClick={e => e.stopPropagation()}>
                {r.status !== "paid" && r.status !== "void" && (
                  <button className={`btn btn-sm${r.status === "overdue" ? " btn-accent" : ""}`} onClick={() => setPayFor(r)}><Icon name="check" size={11} />Record payment</button>
                )}
              </td>
            </tr>
          ))}</tbody>
        </table></div>
      )}
    </div>

    {openInv && <LiveInvoiceDoc inv={openInv} company={company} onClose={() => setOpenInv(null)} onPay={() => { setPayFor(openInv); setOpenInv(null); }} onVoid={async () => {
      try { await api.voidInvoice(openInv.id); toast(`${openInv.code} voided`, { kind: "warn" }); setOpenInv(null); onRefresh?.(); }
      catch (ex) { toast(ex.message || "Void failed", { kind: "danger" }); }
    }} />}

    {payFor && <PaymentModal inv={payFor} onClose={() => setPayFor(null)} onDone={async (amount, method, reference) => {
      try {
        await api.payInvoice(payFor.id, amount, method, reference);
        toast(`Payment of €${Number(amount).toFixed(2)} recorded`, { kind: "ok" });
        setPayFor(null); onRefresh?.();
      } catch (ex) { toast(ex.message || "Payment failed", { kind: "danger" }); }
    }} />}
  </>);
}

function PaymentModal({ inv, onClose, onDone }) {
  const [amount, setAmount] = React.useState(inv.balance.toFixed(2));
  const [method, setMethod] = React.useState("transfer");
  const [reference, setReference] = React.useState("");
  const amt = Number(amount);
  const ok = amt > 0 && amt <= inv.balance + 0.001;
  return (
    <Modal onClose={onClose} title={`Record payment · ${inv.code}`} sub={`${inv.customer} · balance €${inv.balance.toFixed(2)}`}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <FormField label="Amount (€)"><input type="number" min="0" step="0.01" value={amount} onChange={e => setAmount(e.target.value)} autoFocus /></FormField>
        <FormField label="Method">
          <select value={method} onChange={e => setMethod(e.target.value)}>
            {["transfer", "cash", "card", "cheque", "other"].map(m => <option key={m} value={m}>{m}</option>)}
          </select>
        </FormField>
      </div>
      <FormField label="Reference (optional)"><input value={reference} onChange={e => setReference(e.target.value)} placeholder="Bank ref, cheque no…" /></FormField>
      <div className="modal-foot">
        <span style={{ marginRight: "auto", fontSize: 12, color: "var(--ink-3)" }}>{ok ? "Ready" : "Amount must be between 0 and the balance"}</span>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn-accent btn" disabled={!ok} onClick={() => onDone(amount, method, reference)}><Icon name="check" size={13} />Record payment</button>
      </div>
    </Modal>
  );
}

/** A ready-to-send email about one invoice, opened in the person's own mail app. */
function invoiceMailto(inv, supplier: string) {
  const subject = `Invoice ${inv.code}${supplier ? ` from ${supplier}` : ""}`;
  const due = inv.balance > 0
    ? `Balance due: ${eur(inv.balance)} by ${fmtDate(inv.due)}.`
    : "This invoice is paid in full. Thank you!";
  const body = [
    `Hello ${inv.customer},`,
    "",
    `Here are the details of invoice ${inv.code}${inv.orderCode ? ` for order ${inv.orderCode}` : ""}:`,
    `Total: ${eur(inv.total)} (VAT included)`,
    due,
    "",
    "You can download the PDF any time from the Invoices screen of your Magazin app.",
    "",
    "Thank you,",
    supplier,
  ].join("\n");
  return `mailto:${encodeURIComponent(inv.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

function LiveInvoiceDoc({ inv, company, onClose, onPay, onVoid }: { inv: any; company: WorkspaceInfo | null; onClose: () => void; onPay: () => void; onVoid: () => void }) {
  const bg = React.useRef<HTMLDivElement>(null);
  useEscape(bg, onClose);
  const supplier = company?.name || String(mzApp.current?.user?.company || "Your company");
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
                {company.address && <span>{company.address}</span>}
                {(company.phone || company.email) && <span>{[company.phone, company.email].filter(Boolean).join(" · ")}</span>}
              </div>
            ) : (
              <div style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 2 }}>Add your address and tax ID in Workspace settings</div>
            )}
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 12, fontWeight: 500, color: "var(--ink-3)" }}>Invoice</div>
            <div className="mono" style={{ fontSize: 24, fontWeight: 600, letterSpacing: "-0.02em" }}>{inv.code}</div>
            <div style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 4 }}>Issued {fmtDate(inv.issued)} · Due {fmtDate(inv.due)}</div>
          </div>
        </div>
        <div className="inv-doc-billto">
          <div style={{ fontSize: 12, fontWeight: 500, color: "var(--ink-3)" }}>Bill to</div>
          <div style={{ fontWeight: 600, fontSize: 15, marginTop: 4 }}>{inv.customer}</div>
          {(inv.customerVat || inv.customerAddress) && (
            <div className="inv-doc-party">
              {inv.customerVat && <span>{taxIdLabel()} {inv.customerVat}</span>}
              {inv.customerAddress && <span>{inv.customerAddress}</span>}
            </div>
          )}
        </div>
        <div className="inv-doc-totals" style={{ marginTop: 20 }}>
          <div><span>Subtotal</span><span className="tnum">{eur(inv.subtotal)}</span></div>
          <div><span>VAT</span><span className="tnum">{eur(inv.vat)}</span></div>
          <div><span>Paid</span><span className="tnum">−{eur(inv.paid)}</span></div>
          <div className="grand"><span>Balance due</span><span className="tnum">{eur(inv.balance)}</span></div>
        </div>
        <div className="inv-doc-foot">
          <div style={{ fontSize: 12, color: "var(--ink-3)" }}>{company?.iban ? <>Bank transfer · <span className="mono">IBAN {groupIban(company.iban)}</span></> : "Payment terms: NET 30"}</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn" onClick={onClose}>Close</button>
            <button className="btn" onClick={() => printInvoice(inv.id, supplier).catch(ex => toast(ex.message || "Could not print the invoice", { kind: "danger" }))}><Icon name="download" size={12} />Print / PDF</button>
            {inv.email && inv.status !== "void" && <a className="btn" href={invoiceMailto(inv, supplier)}><Icon name="msg" size={12} />Email customer</a>}
            {inv.status !== "paid" && inv.status !== "void" && inv.paid === 0 && (
              <button className="btn" onClick={onVoid}><Icon name="x" size={12} />Void</button>
            )}
            {inv.status !== "paid" && inv.status !== "void" && (
              <button className="btn-accent btn" onClick={onPay}><Icon name="check" size={12} />Record payment</button>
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

  const invoices = invoiceable.map((o, i) => ({
    id: `INV-${o.id.replace("ORD-","")}`,
    order: o,
    issued: i === 0 ? "Today" : i < 3 ? "Today" : i < 8 ? "Yesterday" : i < 12 ? "2 days ago" : "Last week",
    due: i === 0 ? "+30d" : i < 5 ? "+29d" : i < 9 ? "+27d" : "+22d",
    status: o.stage === "delivered" ? (i % 3 === 0 ? "open" : "paid") : "draft",
  }));

  const filtered = invoices.filter(inv => tab === "all" || inv.status === tab);
  const totalOpen = invoices.filter(i => i.status === "open").reduce((s, i) => s + i.order.total, 0);
  const totalPaid = invoices.filter(i => i.status === "paid").reduce((s, i) => s + i.order.total, 0);
  const totalDraft = invoices.filter(i => i.status === "draft").reduce((s, i) => s + i.order.total, 0);

  return (<>
    <PageHead title="Invoices" sub={`${invoices.length} invoice${invoices.length === 1 ? "" : "s"} · NET 30 terms`} actions={
      <>
        <button className="btn" disabled={!invoices.length} onClick={() => downloadCsv("invoices.csv", [["Invoice", "Order", "Customer", "Issued", "Due", "Total", "Status"], ...invoices.map(i => [i.id, i.order.id, i.order.client?.name, i.issued, i.due, i.order.total, i.status])])}><Icon name="download" />Export CSV</button>
        <button className="btn-accent btn"><Icon name="bolt" />Auto-invoice queue</button>
      </>
    } />
    <div className="page-body" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div className="kpi-grid">
        <div className="kpi"><div className="kpi-lbl">Outstanding</div><div className="kpi-val tnum">€{totalOpen.toFixed(0)}</div><div className="kpi-foot">awaiting payment</div><div className="kpi-ic"><Icon name="invoice" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">Drafts</div><div className="kpi-val tnum">€{totalDraft.toFixed(0)}</div><div className="kpi-foot">to be sent</div><div className="kpi-ic"><Icon name="book" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">Paid (30d)</div><div className="kpi-val tnum">€{totalPaid.toFixed(0)}</div><div className="kpi-foot">across {invoices.filter(i => i.status === "paid").length} invoices</div><div className="kpi-ic"><Icon name="check" size={20} /></div></div>
        <div className="kpi"><div className="kpi-lbl">Avg DSO</div><div className="kpi-val tnum">22d</div><div className="kpi-foot">below 30d target</div><div className="kpi-ic"><Icon name="clock" size={20} /></div></div>
      </div>

      <div className="seg seg-pill" style={{ width: "fit-content" }}>
        <button aria-pressed={tab==="all"} onClick={()=>setTab("all")}>All ({invoices.length})</button>
        <button aria-pressed={tab==="draft"} onClick={()=>setTab("draft")}>Drafts ({invoices.filter(i=>i.status==="draft").length})</button>
        <button aria-pressed={tab==="open"} onClick={()=>setTab("open")}>Open ({invoices.filter(i=>i.status==="open").length})</button>
        <button aria-pressed={tab==="paid"} onClick={()=>setTab("paid")}>Paid ({invoices.filter(i=>i.status==="paid").length})</button>
      </div>

      <div className="tbl-scroll"><table className="emp-table">
        <thead><tr><th>Invoice</th><th>Customer</th><th>Order</th><th>Issued</th><th>Due</th><th>Subtotal</th><th>VAT</th><th>Total</th><th>Status</th><th></th></tr></thead>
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
              <td className="mono">€{sub.toFixed(2)}</td>
              <td className="mono">€{vat.toFixed(2)}</td>
              <td className="mono"><b>€{inv.order.total.toFixed(2)}</b></td>
              <td>{inv.status === "paid" ? <Pill kind="ok" dot>Paid</Pill> : inv.status === "open" ? <Pill kind="warn" dot>Open</Pill> : <Pill kind="accent" dot>Draft</Pill>}</td>
              <td style={{ textAlign: "right" }}>
                <button className="btn btn-sm" onClick={e => { e.stopPropagation(); setOpenInv(inv); }}><Icon name="eye" size={11} />View</button>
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
            <div style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 2 }}>Add your address and tax ID in Workspace settings</div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={{ fontSize: 12, fontWeight: 500, color: "var(--ink-3)" }}>Invoice</div>
            <div className="mono" style={{ fontSize: 24, fontWeight: 600, letterSpacing: "-0.02em" }}>{inv.id}</div>
            <div style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 4 }}>Issued {fmtDate(inv.issued)} · Due {fmtDate(inv.due)}</div>
            <div style={{ marginTop: 8 }}>{inv.status === "paid" ? <Pill kind="ok" dot>Paid</Pill> : inv.status === "open" ? <Pill kind="warn" dot>Open</Pill> : <Pill kind="accent" dot>Draft</Pill>}</div>
          </div>
        </div>

        <div className="inv-doc-billto">
          <div style={{ fontSize: 12, fontWeight: 500, color: "var(--ink-3)" }}>Bill to</div>
          <div style={{ fontWeight: 600, fontSize: 15, marginTop: 4 }}>{o.client.name}</div>
          <div style={{ fontSize: 12.5, color: "var(--ink-3)", marginTop: 2 }}>{o.client.city} · {o.client.contact || "—"} · {o.client.email || "—"}</div>
        </div>

        <table className="inv-doc-tbl">
          <thead><tr><th>SKU</th><th>Description</th><th style={{ textAlign: "right" }}>Qty</th><th style={{ textAlign: "right" }}>Unit</th><th style={{ textAlign: "right" }}>Subtotal</th></tr></thead>
          <tbody>{o.lines.map(l => (
            <tr key={l.sku}><td className="mono">{l.sku}</td><td>{l.name}</td><td style={{ textAlign: "right" }} className="mono">{l.qty}</td><td style={{ textAlign: "right" }} className="mono">€{l.price.toFixed(2)}</td><td style={{ textAlign: "right" }} className="mono"><b>€{(l.price * l.qty).toFixed(2)}</b></td></tr>
          ))}</tbody>
        </table>

        <div className="inv-doc-totals">
          <div><span>Subtotal</span><span className="mono">€{totals.subtotal.toFixed(2)}</span></div>
          {Object.entries(byRate).sort((a,b) => +a[0] - +b[0]).map(([rate, val]) => (
            <div key={rate}><span>VAT {rate}%</span><span className="mono">€{val.toFixed(2)}</span></div>
          ))}
          <div className="grand"><span>Total due</span><span className="mono">€{totals.total.toFixed(2)}</span></div>
        </div>

        <div className="inv-doc-foot">
          <div style={{ fontSize: 12, color: "var(--ink-3)" }}>Payment terms: NET 30</div>
          <div style={{ display: "flex", gap: 8 }}>
            <button className="btn" onClick={onClose}>Close</button>
            <button className="btn"><Icon name="download" size={12} />PDF</button>
            <button className="btn-accent btn"><Icon name="msg" size={12} />Send to customer</button>
          </div>
        </div>
      </div>
    </div>
  );
}

export { InvoicesScreen };
