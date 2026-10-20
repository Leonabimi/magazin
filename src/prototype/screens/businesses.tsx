// screens/businesses.tsx — clients (businesses we supply). The Owner's
// Businesses screen, and the staff portal's for the General Manager and Finance.
// Each person sees only what the server lets them do (backend/src/routes/businesses.ts):
// adding and removing shops and their portal logins needs adm.users or ord.approve,
// the credit limit and payment terms fin.credit, the other details adm.users or ord.approve.

import * as React from 'react'
import api from '../../api.ts'
import { ResendInviteButton, ResetPasswordButton } from './account.tsx'
import type { Business } from '../../api.ts'
import { pickColor } from '../data.tsx'
import { EmptyState, FilterChips, FormField, Modal, PageHead, SearchBox } from './shared.tsx'
import { eur, eur0, matches } from '../format.ts'
import { Avatar, Icon, Pill } from '../ui.tsx'
import { activity, mzApp, toast } from '../runtime.ts'
import { can } from '../session.ts'
import { taxIdLabel } from '../country.ts'
import { EmptiesDialog } from './empties.tsx'
import { ShopPricesDialog } from './shop-prices.tsx'
import { StatementDialog } from './statement.tsx'
import { ShopCreditDialog } from './shop-credit.tsx'
import { emptiesTotal, useEmpties } from '../empties.ts'
import { t, tn } from '../../i18n.ts'

// `embedded` drops the page header: the staff portal has its own.
function BusinessesScreen({ businesses, setBusinesses, products = [], embedded = false }) {
  const user = mzApp.current?.user;
  const canManage = can(user, "adm.users", "ord.approve");   // add / remove shops and portal logins, edit details
  const canCredit = can(user, "fin.credit");                 // credit limit and payment terms
  const live = !!mzApp.current?.live;
  // open: false | true (new) | business object (edit)
  const [open, setOpen] = React.useState<boolean | Business>(false);
  const editing = open && typeof open === "object" ? open : null;
  const [q, setQ] = React.useState("");
  const [tier, setTier] = React.useState("all");
  const [sort, setSort] = React.useState("name");
  const [confirmId, setConfirmId] = React.useState<string | null>(null);
  const [loginsFor, setLoginsFor] = React.useState<Business | null>(null);
  const [emptiesFor, setEmptiesFor] = React.useState<Business | null>(null);
  const [pricesFor, setPricesFor] = React.useState<Business | null>(null);
  const [statementFor, setStatementFor] = React.useState<Business | null>(null);
  const [creditFor, setCreditFor] = React.useState<Business | null>(null);
  const empties = useEmpties();
  const returnable = products.filter(p => p.returnable);

  const save = async (b) => {
    const name = b.name || editing?.name;   // Finance's form sends only the credit fields
    if (mzApp.current?.live) {
      try {
        if (editing) await api.updateBusiness(editing.id, b);
        else await api.createBusiness(b);
      } catch (ex) { toast(t(ex.message || "Save failed"), { kind: "danger" }); return; }   // refused: the form stays open with what was typed
      toast(editing ? t("{name} updated", { name }) : t("{name} added", { name }), { kind: "ok" });
      await mzApp.current.reload();
      setOpen(false);
      return;
    }
    if (editing) {
      setBusinesses(prev => prev.map(x => x.id === editing.id ? { ...x, ...b, id: editing.id, balance: x.balance, color: x.color } : x));
      toast(t("{name} updated", { name }), { kind: "ok" });
      activity(`Business updated: ${name}`, "info");
    } else {
      const newBiz = { id: `C-${String(1000 + businesses.length + 1)}`, ...b, balance: 0, color: pickColor(businesses.length) };
      setBusinesses(prev => [...prev, newBiz]);
      toast(t("{name} added", { name: b.name }), { kind: "ok" });
      activity(`New business added: ${b.name}`, "info");
    }
    setOpen(false);
  };

  const remove = async (biz, e) => {
    e?.stopPropagation();
    if (mzApp.current?.live) {
      try { await api.deleteBusiness(biz.id); await mzApp.current.reload(); toast(t("{name} removed", { name: biz.name }), { kind: "warn" }); }
      catch (ex) { toast(t(ex.message || "Delete failed"), { kind: "danger" }); }
      return;
    }
    setBusinesses(prev => prev.filter(x => x.id !== biz.id));
    toast(t("{name} removed", { name: biz.name }), {
      kind: "warn",
      undo: () => setBusinesses(prev => [...prev, biz]),
    });
  };

  const addButton = canManage ? <button className="btn-accent btn" onClick={() => setOpen(true)}><Icon name="plus" />{t("Add business")}</button> : null;
  const form = open && <BusinessForm initial={editing} canDetails={canManage} canCredit={canCredit} onSubmit={save} onClose={() => setOpen(false)} />;

  if (businesses.length === 0) {
    return (
      <>
        {!embedded && <PageHead title={t("Businesses")} sub={t("No clients yet")} actions={addButton} />}
        <div className={embedded ? "" : "page-body"}>
          <EmptyState icon="company" title={canManage ? t("Add your first client") : t("No clients yet")} body={t("These are the bars, restaurants, hotels, supermarkets, or businesses you deliver to. You set their tier, price list, and credit limit.")} cta={canManage ? t("Add first business") : undefined} onCta={() => setOpen(true)} />
        </div>
        {form}
      </>
    );
  }

  const TIERS = ["Platinum", "Gold", "Silver", "Bronze"];
  const tierOpts = [{ id: "all", label: t("All tiers"), count: businesses.length },
    ...TIERS.filter(tier => businesses.some(b => b.tier === tier)).map(tier => ({ id: tier, label: t(tier), count: businesses.filter(b => b.tier === tier).length }))];
  const used = (b) => Number(b.balance || 0);
  const pct = (b) => Number(b.limit) > 0 ? Math.min(100, (used(b) / Number(b.limit)) * 100) : 0;
  const ql = q.trim().toLowerCase();
  const list = businesses
    .filter(b => tier === "all" || b.tier === tier)
    .filter(b => matches(ql, b.name, b.code, b.city, b.address, b.contact, b.email))
    .sort(SORTS[sort].fn);

  return (
    <>
      {!embedded && <PageHead title={t("Businesses")} sub={`${tn(businesses.length, "1 client you supply", "{n} clients you supply")} · ${t("click a card to edit")}`} actions={addButton} />}
      <div className={embedded ? "" : "page-body"}>
        <div className="fbar">
          <SearchBox value={q} onChange={setQ} placeholder={t("Search name, city or contact")} />
          <FilterChips label={t("Tier")} options={tierOpts} value={tier} onChange={setTier} />
          <span style={{ flex: 1 }} />
          <label className="fselect"><span>{t("Sort")}</span>
            <select value={sort} onChange={e => setSort(e.target.value)}>
              {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </label>
        </div>
        <div className="fmeta">{list.length === businesses.length ? tn(list.length, "1 business", "{n} businesses") : t("{n} of {total} businesses", { n: list.length, total: businesses.length })}</div>
        <div className="biz-grid">
          {list.map(b => (
            <div className="biz-card prod-card" key={b.id} onClick={() => setOpen(b)} onKeyDown={e => e.key === "Enter" && setOpen(b)} role="button" tabIndex={0} title={t("Click to edit")}>
              <div className="biz-card-hd">
                <Avatar name={b.name} color={b.color} size={40} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{b.name}</div>
                  <div style={{ fontSize: 12, color: "var(--ink-3)" }}>{b.city}{b.contact ? ` · ${b.contact}` : ""}</div>
                </div>
                <Pill kind={b.tier === "Platinum" ? "accent" : b.tier === "Gold" ? "warn" : ""}>{t(b.tier)}</Pill>
              </div>
              <div className="credit">
                <div className="credit-row"><span>{t("Credit used")}</span><b className="tnum">{eur0(used(b))} <small>{t("of {amount}", { amount: eur0(b.limit) })}</small></b></div>
                <div className="credit-bar"><i className={pct(b) >= 90 ? "is-bad" : pct(b) >= 70 ? "is-warn" : ""} style={{ width: `${Math.max(pct(b), used(b) > 0 ? 2 : 0)}%` }} /></div>
                {(() => { const e = emptiesTotal(empties.balances.filter(x => x.business_id === b.id)); return e.qty ? <div className="credit-row"><span>{t("Empties out")}</span><b className="tnum">{e.qty}{e.value ? <small> · {eur0(e.value)}</small> : null}</b></div> : null; })()}
                {mzApp.current?.live && Number(b.credit) > 0.004 && (
                  <button type="button" className="credit-row sc-row-btn" onClick={e => { e.stopPropagation(); setCreditFor(b); }} title={t("Money you owe this shop")}>
                    <span>{t("Shop credit")}</span><b className="tnum">{eur(b.credit)}</b>
                  </button>
                )}
              </div>
              <div className="biz-actions" onClick={e => e.stopPropagation()}>
                <button className="btn btn-sm" style={{ flex: 1 }} onClick={() => setOpen(b)}><Icon name="edit" size={12} />{t("Edit")}</button>
                {live && canManage && <button className="btn btn-sm" style={{ flex: 1 }} onClick={() => setLoginsFor(b)}><Icon name="user" size={12} />{t("Portal logins")}</button>}
                {live && can(user, "ord.discount") && <button className="btn btn-sm" onClick={() => setPricesFor(b)} title={t("Prices for this shop")}><Icon name="tag" size={12} />{t("Prices")}</button>}
                {live && can(user, "fin.view") && <button className="btn btn-sm" onClick={() => setStatementFor(b)} title={t("Account statement")}><Icon name="book" size={12} />{t("Statement")}</button>}
                {live && can(user, "inv.receive") && (returnable.length > 0 || empties.balances.some(x => x.business_id === b.id)) && <button className="btn btn-sm" onClick={() => setEmptiesFor(b)} title={t("Empties")}><Icon name="boxes" size={12} />{t("Empties")}</button>}
                {canManage && (confirmId === b.id
                  ? <><button className="btn btn-sm" onClick={() => setConfirmId(null)}>{t("Keep")}</button><button className="btn btn-sm btn-danger" onClick={(e) => { setConfirmId(null); remove(b, e); }}>{t("Remove")}</button></>
                  : <button className="iconbtn" onClick={() => setConfirmId(b.id)} aria-label={t("Remove {name}", { name: b.name })} title={t("Remove")}><Icon name="x" size={12} /></button>)}
              </div>
            </div>
          ))}
          {list.length === 0 && <div className="fempty">{t("No businesses match these filters.")} <button type="button" className="linkbtn" onClick={() => { setQ(""); setTier("all"); }}>{t("Clear filters")}</button></div>}
          {canManage && <div className="biz-card emp-add" onClick={() => setOpen(true)} onKeyDown={e => e.key === "Enter" && setOpen(true)} role="button" tabIndex={0}>
            <Icon name="plus" size={22} />
            <div style={{ marginTop: 6, fontSize: 13, fontWeight: 500 }}>{t("Add business")}</div>
            <div style={{ fontSize: 12, color: "var(--ink-3)" }}>{t("Bar, restaurant, hotel, market…")}</div>
          </div>}
        </div>
      </div>
      {form}
      {loginsFor && <PortalLogins biz={loginsFor} onClose={() => setLoginsFor(null)} />}
      {pricesFor && <ShopPricesDialog biz={pricesFor} products={products} onClose={() => setPricesFor(null)} />}
      {creditFor && <ShopCreditDialog biz={creditFor} onClose={() => setCreditFor(null)} />}
      {statementFor && <StatementDialog biz={statementFor} email={statementFor.email} supplier={mzApp.current?.user?.company || ""} onClose={() => setStatementFor(null)} />}
      {emptiesFor && <EmptiesDialog biz={emptiesFor} returnable={returnable} onClose={() => setEmptiesFor(null)} onChanged={empties.reload} />}
    </>
  );
}

// Client-portal logins for one business: list + create (POST /businesses/:id/contacts).
function PortalLogins({ biz, onClose }) {
  const [rows, setRows] = React.useState(null);
  const [name, setName] = React.useState(biz.contact || "");
  const [email, setEmail] = React.useState(biz.email || "");
  const [password, setPassword] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [created, setCreated] = React.useState(null);
  const [err, setErr] = React.useState(null);
  const [mailOn, setMailOn] = React.useState(false);
  React.useEffect(() => { api.mailOn().then(setMailOn); }, []);
  const load = React.useCallback(() => api.contacts(biz.id).then(setRows).catch(ex => setErr(t(ex.message || "Could not load logins"))), [biz.id]);
  React.useEffect(() => { load(); }, [load]);

  const create = async (e) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      const r = await api.addContact(biz.id, { name: name.trim() || undefined, email: email.trim(), password: password || undefined });
      // With email on the server and no password typed, they get an invite link instead.
      setCreated({ email: r.contact.email, password: password || r.tempPassword, invited: !!r.invited, emailed: !!r.emailed });
      setPassword(""); setEmail(""); setName("");
      toast(r.emailed ? t("Invite sent to {email}", { email: r.contact.email }) : t("Login created for {name}", { name: biz.name }), { kind: "ok" });
      load();
    } catch (ex) { setErr(t(ex.message || "Could not create login")); }
    finally { setBusy(false); }
  };

  return (
    <Modal title={t("Portal logins")} sub={`${biz.name} · ${t("people who can order from the client portal")}`} onClose={onClose}>
      {rows === null && !err ? <div className="fmeta">{t("Loading…")}</div> : (
        <div className="rank-list" style={{ marginBottom: 14 }}>
          {(rows || []).length === 0 && <div className="fempty">{t("No logins yet — create one below so this business can order.")}</div>}
          {(rows || []).map(c => (
            <div key={c.id} className="rank-item">
              <Avatar name={c.name} color={biz.color} size={30} />
              <span className="rank-txt"><b>{c.name}</b><small>{c.email}</small></span>
              <Pill kind={c.status === "active" ? "ok" : c.status === "invited" ? "warn" : ""}>{t(c.status === "active" ? "Active" : c.status === "disabled" ? "Disabled" : c.status === "invited" ? "Invite sent" : c.status)}</Pill>
              {c.status === "invited" && <ResendInviteButton memberId={c.id} email={c.email} />}
              {can(mzApp.current?.user, "adm.users") && <ResetPasswordButton memberId={c.id} name={c.name} />}
            </div>
          ))}
        </div>
      )}
      {created && (
        <div className="hint-box" style={{ marginBottom: 14 }}>
          <Icon name="check" size={14} />
          {created.invited
            ? <div style={{ fontSize: 13 }}>{created.emailed
                ? t("We emailed {email} a link to set their password. It works for 7 days; then they sign in through the Client door.", { email: created.email })
                : t("The invite email could not be sent. Use “Send invite again” or “Reset password”.")}</div>
            : <div style={{ fontSize: 13 }}>{t("Share these with the client — they sign in through the Client door.")}<div className="mono" style={{ marginTop: 6 }}>{created.email}{created.password ? <> · {created.password}</> : ` · ${t("(existing password)")}`}</div></div>}
        </div>
      )}
      <form onSubmit={create} style={{ display: "grid", gap: 10 }}>
        <div className="pf-row-2">
          <FormField label={t("Name")}><input value={name} onChange={e => setName(e.target.value)} placeholder={t("Arben Gashi")} /></FormField>
          <FormField label={t("Email")}><input type="email" required value={email} onChange={e => setEmail(e.target.value)} placeholder={t("orders@bar.com")} /></FormField>
        </div>
        <FormField label={t("Password (optional)")}><input type="text" minLength={8} value={password} onChange={e => setPassword(e.target.value)} placeholder={mailOn ? t("Leave empty to send an invite email") : t("Leave empty to generate one")} /></FormField>
        {err && <div className="hint-box" style={{ borderColor: "var(--danger)" }}><Icon name="alert" size={14} /><div style={{ fontSize: 13 }}>{err}</div></div>}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="btn" onClick={onClose}>{t("Done")}</button>
          <button type="submit" className="btn-accent btn" disabled={busy || !email.includes("@")}><Icon name="plus" size={13} />{busy ? t("Creating…") : t("Create login")}</button>
        </div>
      </form>
    </Modal>
  );
}

const SORTS = {
  name:    { label: t("Name A–Z"),        fn: (a, b) => String(a.name).localeCompare(String(b.name)) },
  balance: { label: t("Highest balance"), fn: (a, b) => (Number(b.balance) || 0) - (Number(a.balance) || 0) },
  credit:  { label: t("Most credit used"), fn: (a, b) => ((Number(b.balance) || 0) / (Number(b.limit) || 1)) - ((Number(a.balance) || 0) / (Number(a.limit) || 1)) },
  limit:   { label: t("Credit limit"),    fn: (a, b) => (Number(b.limit) || 0) - (Number(a.limit) || 0) },
};

// canDetails: may change the shop's details (adm.users / ord.approve); canCredit: the
// credit limit and payment terms (fin.credit). The rest shows read-only and isn't sent.
function BusinessForm({ initial, onSubmit, onClose, canDetails = true, canCredit = true }) {
  const isEdit = !!initial;
  const [name, setName] = React.useState(initial?.name || "");
  const [city, setCity] = React.useState(initial?.city || "");
  const [contact, setContact] = React.useState(initial?.contact || "");
  const [email, setEmail] = React.useState(initial?.email || "");
  const [phone, setPhone] = React.useState(initial?.phone || "");
  const [address, setAddress] = React.useState(initial?.address || "");
  const [vatId, setVatId] = React.useState(initial?.vatId || "");
  const [vatNumber, setVatNumber] = React.useState(initial?.vatNumber || "");
  const [kind, setKind] = React.useState(initial?.kind || "business");
  const [tier, setTier] = React.useState(initial?.tier || "Silver");
  // A new shop starts with no credit unless Finance (or the owner) sets it.
  const [limit, setLimit] = React.useState(initial?.limit ?? (canCredit ? 5000 : 0));
  const [notes, setNotes] = React.useState(initial?.notes || "");
  const [paymentTerms, setPaymentTerms] = React.useState(initial?.terms ?? initial?.paymentTerms ?? 30);
  const ok = !canDetails || (name.trim() && city.trim());
  const submit = () => onSubmit({
    ...(canDetails ? { name, city, contact, email, phone, address, vatId, vatNumber, kind, tier, notes } : {}),
    ...(canCredit ? { limit, paymentTerms } : {}),
  });
  const bare = { border: 0, padding: 0, margin: 0, minWidth: 0 };

  return (
    <Modal onClose={onClose} title={isEdit ? t("Edit {name}", { name: initial.name }) : t("Add business")} sub={isEdit ? `${initial.id} · ${t("changes apply immediately")}` : t("A bar, restaurant, hotel or any client you supply.")}>
      {!canDetails && <div className="hint-box" style={{ marginBottom: 12 }}><Icon name="lock" size={14} /><div style={{ fontSize: 13 }}>{t("You set the credit limit and payment terms. The Owner or General Manager changes the shop's details.")}</div></div>}
      <fieldset disabled={!canDetails} style={bare}>
      <FormField label={t("Business name *")}><input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder={t("e.g. Kafe Dardania")} /></FormField>
      <div className="biz-form-row">
        <FormField label={t("City *")}><input value={city} onChange={e => setCity(e.target.value)} placeholder={t("Prishtinë")} /></FormField>
        <FormField label={t("Contact person")}><input value={contact} onChange={e => setContact(e.target.value)} placeholder={t("Arben Gashi")} /></FormField>
      </div>
      <div className="biz-form-row">
        <FormField label={t("Contact email")}><input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder={t("orders@kafedardania.com")} /></FormField>
        <FormField label={t("Phone")}><input value={phone} onChange={e => setPhone(e.target.value)} placeholder="+383 44 123 456" /></FormField>
      </div>
      <FormField label={t("Delivery address")}><input value={address} onChange={e => setAddress(e.target.value)} placeholder={t("Rr. Nëna Terezë 12, 10000 Prishtinë")} /></FormField>
      <FormField label={t("Tax ID ({label}) — printed on their invoices", { label: taxIdLabel() })}><input value={vatId} onChange={e => setVatId(e.target.value)} placeholder="811234567" autoCapitalize="characters" /></FormField>
      <FormField label={t("VAT number (Nr. TVSH), if VAT-registered")}><input value={vatNumber} onChange={e => setVatNumber(e.target.value)} placeholder="330123456" autoCapitalize="characters" /></FormField>
      <FormField label={t("Customer type")}>
        <select value={kind} onChange={e => setKind(e.target.value)}>
          <option value="business">{t("Business — tax invoice")}</option>
          <option value="consumer">{t("Individual (final consumer) — tax invoice and fiscal receipt")}</option>
        </select>
      </FormField>
      <FormField label={t("Tier")}>
        <div className="seg biz-tier">
          {["Bronze","Silver","Gold","Platinum"].map(tt => (
            <button key={tt} type="button" aria-pressed={tier === tt} onClick={() => setTier(tt)}>{t(tt)}</button>
          ))}
        </div>
      </FormField>
      </fieldset>
      <fieldset disabled={!canCredit} className="biz-form-row" style={bare}>
        <FormField label={<>{t("Credit limit")} · {eur0(limit)}{!canCredit && <small className="form-hint"> · {t("Set by Finance")}</small>}</>}>
          <input type="range" min="0" max="50000" step="500" value={limit} onChange={e => setLimit(+e.target.value)} className="range" />
        </FormField>
        <FormField label={<>{t("Payment terms (days)")}{!canCredit && <small className="form-hint"> · {t("Set by Finance")}</small>}</>}>
          <select value={paymentTerms} onChange={e => setPaymentTerms(+e.target.value)}>
            <option value={0}>{t("Pay on delivery")}</option>
            <option value={7}>{t("Net 7")}</option>
            <option value={14}>{t("Net 14")}</option>
            <option value={30}>{t("Net 30")}</option>
            <option value={60}>{t("Net 60")}</option>
            <option value={90}>{t("Net 90")}</option>
          </select>
        </FormField>
      </fieldset>
      <fieldset disabled={!canDetails} style={bare}>
      <FormField label={t("Notes")}><textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder={t("Internal notes — delivery instructions, preferences, etc.")} /></FormField>
      </fieldset>
      <div className="modal-foot">
        <span style={{ marginRight: "auto", fontSize: 12, color: "var(--ink-3)" }}>{ok ? (isEdit ? t("Ready to save") : t("Ready to add")) : t("Name and city are required")}</span>
        <button className="btn" onClick={onClose}>{t("Cancel")}</button>
        <button className="btn-accent btn" disabled={!ok} onClick={submit}><Icon name="check" size={13} />{isEdit ? t("Save changes") : t("Add business")}</button>
      </div>
    </Modal>
  );
}

export { BusinessesScreen };
