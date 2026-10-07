// screens/businesses.jsx — clients (businesses we supply)

import * as React from 'react'
import api from '../../api.js'
import { pickColor } from '../data.jsx'
import { EmptyState, FormField, Modal, PageHead } from './shared.jsx'
import { Avatar, Icon, Pill } from '../ui.jsx'
import { activity, mzApp, toast } from '../runtime.js'

function BusinessesScreen({ businesses, setBusinesses }) {
  // open: false | true (new) | business object (edit)
  const [open, setOpen] = React.useState(false);
  const editing = open && typeof open === "object" ? open : null;

  const save = async (b) => {
    if (mzApp.current?.live) {
      try {
        if (editing) { await api.updateBusiness(editing.id, b); toast(`${b.name} updated`, { kind: "ok" }); }
        else { await api.createBusiness(b); toast(`${b.name} added`, { kind: "ok" }); }
        await mzApp.current.reload();
      } catch (ex) { toast(ex.message || "Save failed", { kind: "danger" }); }
      setOpen(false);
      return;
    }
    if (editing) {
      setBusinesses(prev => prev.map(x => x.id === editing.id ? { ...x, ...b, id: editing.id, balance: x.balance, color: x.color } : x));
      toast(`${b.name} updated`, { kind: "ok" });
      activity(`Business updated: ${b.name}`, "info");
    } else {
      const newBiz = { id: `C-${String(1000 + businesses.length + 1)}`, ...b, balance: 0, color: pickColor(businesses.length) };
      setBusinesses(prev => [...prev, newBiz]);
      toast(`${b.name} added`, { kind: "ok" });
      activity(`New business added: ${b.name}`, "info");
    }
    setOpen(false);
  };

  const remove = async (biz, e) => {
    e?.stopPropagation();
    if (mzApp.current?.live) {
      try { await api.deleteBusiness(biz.id); await mzApp.current.reload(); toast(`${biz.name} removed`, { kind: "warn" }); }
      catch (ex) { toast(ex.message || "Delete failed", { kind: "danger" }); }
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
        <PageHead title={<>Businesses you <em>supply</em></>} sub="No clients yet" actions={<button className="btn-accent btn" onClick={() => setOpen(true)}><Icon name="plus" />Add business</button>} />
        <div className="page-body">
          <EmptyState icon="company" title="Add your first client" body="These are the bars, restaurants, hotels, supermarkets, or businesses you deliver to. You set their tier, price list, and credit limit." cta="Add first business" onCta={() => setOpen(true)} />
        </div>
        {open && <BusinessForm initial={editing} onSubmit={save} onClose={() => setOpen(false)} />}
      </>
    );
  }

  return (
    <>
      <PageHead title={<>Businesses you <em>supply</em></>} sub={`${businesses.length} active client${businesses.length === 1 ? "" : "s"} · click a card to edit`} actions={<>
        <button className="btn"><Icon name="download" />Export</button>
        <button className="btn-accent btn" onClick={() => setOpen(true)}><Icon name="plus" />Add business</button>
      </>} />
      <div className="page-body">
        <div className="biz-grid">
          {businesses.map(b => (
            <div className="biz-card prod-card" key={b.id} onClick={() => setOpen(b)} role="button" tabIndex={0} title="Click to edit">
              <div className="biz-card-hd">
                <Avatar name={b.name} color={b.color} size={40} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 500, fontSize: 14 }}>{b.name}</div>
                  <div style={{ fontSize: 11.5, color: "var(--ink-3)" }}>{b.city} · {b.contact || "—"}</div>
                </div>
                <Pill kind={b.tier === "Platinum" ? "accent" : b.tier === "Gold" ? "warn" : ""}>{b.tier}</Pill>
              </div>
              <div className="biz-stats">
                <div><div className="lbl">CREDIT LIMIT</div><div className="val">€{Number(b.limit || 0).toLocaleString()}</div></div>
                <div><div className="lbl">BALANCE</div><div className="val">€{Number(b.balance || 0).toLocaleString()}</div></div>
              </div>
              <div style={{ display: "flex", gap: 6, paddingTop: 10, borderTop: "1px dashed var(--line)" }} onClick={e => e.stopPropagation()}>
                <button className="btn btn-sm" style={{ flex: 1 }} onClick={e => { e.stopPropagation(); setOpen(b); }}><Icon name="edit" size={12} />Edit</button>
                <button className="btn btn-sm" style={{ flex: 1 }}><Icon name="cart" size={12} />New order</button>
                <button className="iconbtn" style={{ width: 28, height: 28 }} onClick={(e) => remove(b, e)}><Icon name="x" size={12} /></button>
              </div>
            </div>
          ))}
          <div className="biz-card emp-add" onClick={() => setOpen(true)}>
            <Icon name="plus" size={22} />
            <div style={{ marginTop: 6, fontSize: 13, fontWeight: 500 }}>Add business</div>
            <div style={{ fontSize: 11.5, color: "var(--ink-3)" }}>Bar, restaurant, hotel, market…</div>
          </div>
        </div>
      </div>
      {open && <BusinessForm initial={editing} onSubmit={save} onClose={() => setOpen(false)} />}
    </>
  );
}

function BusinessForm({ initial, onSubmit, onClose }) {
  const isEdit = !!initial;
  const [name, setName] = React.useState(initial?.name || "");
  const [city, setCity] = React.useState(initial?.city || "");
  const [contact, setContact] = React.useState(initial?.contact || "");
  const [email, setEmail] = React.useState(initial?.email || "");
  const [phone, setPhone] = React.useState(initial?.phone || "");
  const [address, setAddress] = React.useState(initial?.address || "");
  const [tier, setTier] = React.useState(initial?.tier || "Silver");
  const [limit, setLimit] = React.useState(initial?.limit ?? 5000);
  const [notes, setNotes] = React.useState(initial?.notes || "");
  const [paymentTerms, setPaymentTerms] = React.useState(initial?.paymentTerms || 30);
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
