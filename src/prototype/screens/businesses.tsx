// screens/businesses.jsx — clients (businesses we supply)

import * as React from 'react'
import api from '../../api.ts'
import { pickColor } from '../data.tsx'
import { EmptyState, FilterChips, FormField, Modal, PageHead, SearchBox } from './shared.tsx'
import { eur0 } from '../format.ts'
import { Avatar, Icon, Pill } from '../ui.tsx'
import { activity, mzApp, toast } from '../runtime.ts'
import type { Setter, UIBusiness } from '../types.ts'
import { errorMessage } from '../types.ts'

function BusinessesScreen({ businesses, setBusinesses }: { businesses: UIBusiness[]; setBusinesses: Setter<UIBusiness[]> }) {
  // open: false | true (new) | business object (edit)
  const [open, setOpen] = React.useState<boolean | UIBusiness>(false);
  const editing = open && typeof open === "object" ? open : null;
  const [q, setQ] = React.useState("");
  const [tier, setTier] = React.useState("all");
  const [sort, setSort] = React.useState("name");
  const [confirmId, setConfirmId] = React.useState<string | null>(null);

  const save = async (b: BusinessFormValues) => {
    if (mzApp.current?.live) {
      try {
        if (editing) { await api.updateBusiness(editing.id, b); toast(`${b.name} updated`, { kind: "ok" }); }
        else { await api.createBusiness(b); toast(`${b.name} added`, { kind: "ok" }); }
        await mzApp.current.reload();
      } catch (ex) { toast(errorMessage(ex, "Save failed"), { kind: "danger" }); }
      setOpen(false);
      return;
    }
    if (editing) {
      setBusinesses(prev => prev.map(x => x.id === editing.id ? { ...x, ...b, limit: Number(b.limit) || 0, paymentTerms: Number(b.paymentTerms), id: editing.id, balance: x.balance, color: x.color } : x));
      toast(`${b.name} updated`, { kind: "ok" });
      activity(`Business updated: ${b.name}`, "info");
    } else {
      const newBiz: UIBusiness = { id: `C-${String(1000 + businesses.length + 1)}`, ...b, limit: Number(b.limit) || 0, paymentTerms: Number(b.paymentTerms), balance: 0, color: pickColor(businesses.length) };
      setBusinesses(prev => [...prev, newBiz]);
      toast(`${b.name} added`, { kind: "ok" });
      activity(`New business added: ${b.name}`, "info");
    }
    setOpen(false);
  };

  const remove = async (biz: UIBusiness, e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (mzApp.current?.live) {
      try { await api.deleteBusiness(biz.id); await mzApp.current.reload(); toast(`${biz.name} removed`, { kind: "warn" }); }
      catch (ex) { toast(errorMessage(ex, "Delete failed"), { kind: "danger" }); }
      return;
    }
    setBusinesses(prev => prev.filter(x => x.id !== biz.id));
    toast(`${biz.name} removed`, {
      kind: "warn",
      undo: () => setBusinesses(prev => [...prev, biz]),
    });
  };

  if (businesses.length === 0) {
    return (
      <>
        <PageHead title="Businesses" sub="No clients yet" actions={<button className="btn-accent btn" onClick={() => setOpen(true)}><Icon name="plus" />Add business</button>} />
        <div className="page-body">
          <EmptyState icon="company" title="Add your first client" body="These are the bars, restaurants, hotels, supermarkets, or businesses you deliver to. You set their tier, price list, and credit limit." cta="Add first business" onCta={() => setOpen(true)} />
        </div>
        {open && <BusinessForm initial={editing} onSubmit={save} onClose={() => setOpen(false)} />}
      </>
    );
  }

  const TIERS = ["Platinum", "Gold", "Silver", "Bronze"];
  const tierOpts = [{ id: "all", label: "All tiers", count: businesses.length },
    ...TIERS.filter(t => businesses.some(b => b.tier === t)).map(t => ({ id: t, label: t, count: businesses.filter(b => b.tier === t).length }))];
  const used = (b: UIBusiness) => Number(b.balance || 0);
  const pct = (b: UIBusiness) => Number(b.limit) > 0 ? Math.min(100, (used(b) / Number(b.limit)) * 100) : 0;
  const ql = q.trim().toLowerCase();
  const list = businesses
    .filter(b => tier === "all" || b.tier === tier)
    .filter(b => !ql || [b.name, b.city, b.contact, b.email].some(v => String(v || "").toLowerCase().includes(ql)))
    .sort(SORTS[sort as SortKey].fn);

  return (
    <>
      <PageHead title="Businesses" sub={`${businesses.length} client${businesses.length === 1 ? "" : "s"} you supply · click a card to edit`} actions={<>
        <button className="btn-accent btn" onClick={() => setOpen(true)}><Icon name="plus" />Add business</button>
      </>} />
      <div className="page-body">
        <div className="fbar">
          <SearchBox value={q} onChange={setQ} placeholder="Search name, city or contact" />
          <FilterChips label="Tier" options={tierOpts} value={tier} onChange={setTier} />
          <span style={{ flex: 1 }} />
          <label className="fselect"><span>Sort</span>
            <select value={sort} onChange={e => setSort(e.target.value)}>
              {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </label>
        </div>
        <div className="fmeta">{list.length === businesses.length ? `${list.length} businesses` : `${list.length} of ${businesses.length} businesses`}</div>
        <div className="biz-grid">
          {list.map(b => (
            <div className="biz-card prod-card" key={b.id} onClick={() => setOpen(b)} onKeyDown={e => e.key === "Enter" && setOpen(b)} role="button" tabIndex={0} title="Click to edit">
              <div className="biz-card-hd">
                <Avatar name={b.name} color={b.color} size={40} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{b.name}</div>
                  <div style={{ fontSize: 12, color: "var(--ink-3)" }}>{b.city}{b.contact ? ` · ${b.contact}` : ""}</div>
                </div>
                <Pill kind={b.tier === "Platinum" ? "accent" : b.tier === "Gold" ? "warn" : ""}>{b.tier}</Pill>
              </div>
              <div className="credit">
                <div className="credit-row"><span>Credit used</span><b className="tnum">{eur0(used(b))} <small>of {eur0(b.limit)}</small></b></div>
                <div className="credit-bar"><i className={pct(b) >= 90 ? "is-bad" : pct(b) >= 70 ? "is-warn" : ""} style={{ width: `${Math.max(pct(b), used(b) > 0 ? 2 : 0)}%` }} /></div>
              </div>
              <div className="biz-actions" onClick={e => e.stopPropagation()}>
                <button className="btn btn-sm" style={{ flex: 1 }} onClick={() => setOpen(b)}><Icon name="edit" size={12} />Edit</button>
                {confirmId === b.id
                  ? <><button className="btn btn-sm" onClick={() => setConfirmId(null)}>Keep</button><button className="btn btn-sm btn-danger" onClick={(e) => { setConfirmId(null); remove(b, e); }}>Remove</button></>
                  : <button className="iconbtn" onClick={() => setConfirmId(b.id)} aria-label={`Remove ${b.name}`} title="Remove"><Icon name="x" size={12} /></button>}
              </div>
            </div>
          ))}
          {list.length === 0 && <div className="fempty">No businesses match these filters. <button type="button" className="linkbtn" onClick={() => { setQ(""); setTier("all"); }}>Clear filters</button></div>}
          <div className="biz-card emp-add" onClick={() => setOpen(true)} role="button" tabIndex={0}>
            <Icon name="plus" size={22} />
            <div style={{ marginTop: 6, fontSize: 13, fontWeight: 500 }}>Add business</div>
            <div style={{ fontSize: 12, color: "var(--ink-3)" }}>Bar, restaurant, hotel, market…</div>
          </div>
        </div>
      </div>
      {open && <BusinessForm initial={editing} onSubmit={save} onClose={() => setOpen(false)} />}
    </>
  );
}

type SortKey = 'name' | 'balance' | 'credit' | 'limit'
type Cmp = (a: UIBusiness, b: UIBusiness) => number
const SORTS: Record<SortKey, { label: string; fn: Cmp }> = {
  name:    { label: "Name A–Z",        fn: (a, b) => String(a.name).localeCompare(String(b.name)) },
  balance: { label: "Highest balance", fn: (a, b) => (Number(b.balance) || 0) - (Number(a.balance) || 0) },
  credit:  { label: "Most credit used", fn: (a, b) => ((Number(b.balance) || 0) / (Number(b.limit) || 1)) - ((Number(a.balance) || 0) / (Number(a.limit) || 1)) },
  limit:   { label: "Credit limit",    fn: (a, b) => (Number(b.limit) || 0) - (Number(a.limit) || 0) },
};

interface BusinessFormValues {
  name: string; city: string; contact: string; email: string; phone: string; address: string
  tier: string; limit: number | string; notes: string; paymentTerms: number | string
}

function BusinessForm({ initial, onSubmit, onClose }: { initial: UIBusiness | null; onSubmit: (b: BusinessFormValues) => void; onClose: () => void }) {
  const isEdit = !!initial;
  const [name, setName] = React.useState(initial?.name || "");
  const [city, setCity] = React.useState(initial?.city || "");
  const [contact, setContact] = React.useState(initial?.contact || "");
  const [email, setEmail] = React.useState(initial?.email || "");
  const [phone, setPhone] = React.useState(initial?.phone || "");
  const [address, setAddress] = React.useState(initial?.address || "");
  const [tier, setTier] = React.useState(initial?.tier || "Silver");
  const [limit, setLimit] = React.useState<number | string>(initial?.limit ?? 5000);
  const [notes, setNotes] = React.useState(initial?.notes || "");
  const [paymentTerms, setPaymentTerms] = React.useState<number | string>(initial?.paymentTerms || 30);
  const ok = name.trim() && city.trim();

  return (
    <Modal onClose={onClose} title={isEdit ? `Edit ${initial.name}` : "Add business"} sub={isEdit ? `${initial.id} · changes apply immediately` : "A bar, restaurant, hotel or any client you supply."}>
      <FormField label="Business name *"><input autoFocus value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Café Vela" /></FormField>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <FormField label="City *"><input value={city} onChange={e => setCity(e.target.value)} placeholder="Barcelona" /></FormField>
        <FormField label="Contact person"><input value={contact} onChange={e => setContact(e.target.value)} placeholder="Júlia Pons" /></FormField>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <FormField label="Contact email"><input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="orders@cafevela.com" /></FormField>
        <FormField label="Phone"><input value={phone} onChange={e => setPhone(e.target.value)} placeholder="+34 600 000 000" /></FormField>
      </div>
      <FormField label="Delivery address"><input value={address} onChange={e => setAddress(e.target.value)} placeholder="Carrer de la Marina 24, 08005 Barcelona" /></FormField>
      <FormField label="Tier">
        <div className="seg" style={{ width: "100%", display: "grid", gridTemplateColumns: "repeat(3,1fr)" }}>
          {["Silver","Gold","Platinum"].map(tt => (
            <button key={tt} type="button" aria-pressed={tier === tt} onClick={() => setTier(tt)}>{tt}</button>
          ))}
        </div>
      </FormField>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
        <FormField label={`Credit limit · €${Number(limit).toLocaleString()}`}>
          <input type="range" min="0" max="50000" step="500" value={limit} onChange={e => setLimit(+e.target.value)} className="range" />
        </FormField>
        <FormField label="Payment terms (days)">
          <select value={paymentTerms} onChange={e => setPaymentTerms(+e.target.value)}>
            <option value={0}>Pay on delivery</option>
            <option value={7}>Net 7</option>
            <option value={14}>Net 14</option>
            <option value={30}>Net 30</option>
            <option value={60}>Net 60</option>
            <option value={90}>Net 90</option>
          </select>
        </FormField>
      </div>
      <FormField label="Notes"><textarea rows={2} value={notes} onChange={e => setNotes(e.target.value)} placeholder="Internal notes — delivery instructions, preferences, etc." /></FormField>
      <div className="modal-foot">
        <span style={{ marginRight: "auto", fontSize: 12, color: "var(--ink-3)" }}>{ok ? (isEdit ? "Ready to save" : "Ready to add") : "Name and city are required"}</span>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn-accent btn" disabled={!ok} onClick={() => onSubmit({ name, city, contact, email, phone, address, tier, limit, notes, paymentTerms })}><Icon name="check" size={13} />{isEdit ? "Save changes" : "Add business"}</button>
      </div>
    </Modal>
  );
}

export { BusinessesScreen };
