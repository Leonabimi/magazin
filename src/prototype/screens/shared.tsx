// screens/shared.tsx — reusable bits for the new flow

import { useRef } from 'react'
import { createPortal } from 'react-dom'
import type { InputHTMLAttributes, ReactNode } from 'react'
import { Icon } from '../ui.tsx'
import api from '../../api.ts'
import { haptic } from '../../native.ts'
import { useEscape } from '../use-escape.ts'
import { decimalComma, t } from '../../i18n.ts'

function PageHead({ title, sub, actions }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="page-hd">
      <div>
        <h1>{title}</h1>
        <div className="sub">{sub}</div>
      </div>
      <div className="actions">{actions}</div>
    </div>
  );
}

interface EmptyStateProps { icon: string; title: ReactNode; body?: ReactNode; cta?: ReactNode; onCta?: () => void }
function EmptyState({ icon, title, body, cta, onCta }: EmptyStateProps) {
  return (
    <div className="empty-hero">
      <div className="empty-glow" />
      <div className="empty-ic"><Icon name={icon} size={28} /></div>
      <h3>{title}</h3>
      <p>{body}</p>
      {cta && <button className="btn-accent btn btn-lg" onClick={onCta}><Icon name="plus" />{cta}</button>}
    </div>
  );
}

// Rendered into <body> (a portal): an ancestor with a transform, filter or
// animation would otherwise trap the fixed backdrop inside itself (the scan
// dialog opened inside the shop catalog's toolbar did).
function Modal({ title, sub, onClose, children }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children?: ReactNode }) {
  const bg = useRef<HTMLDivElement>(null);
  useEscape(bg, onClose);
  return createPortal(
    <div className="modal-bg" ref={bg} onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-hd">
          <div>
            <h2>{title}</h2>
            {sub && <div className="sub">{sub}</div>}
          </div>
          <button className="iconbtn" onClick={onClose} aria-label={t("Close")}><Icon name="x" size={13} /></button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

// Filter chips with counts. options: [{ id, label, count }]
function FilterChips({ options, value, onChange, label }) {
  return (
    <div className="fchips" role="group" aria-label={label}>
      {options.map(o => (
        <button key={o.id} type="button" className="fchip" aria-pressed={value === o.id} onClick={() => onChange(o.id)}>
          {o.label}{o.count != null && <span className="fchip-n">{o.count}</span>}
        </button>
      ))}
    </div>
  );
}

function SearchBox({ value, onChange, placeholder, width = 280 }) {
  return (
    <label className="fsearch" style={{ width }}>
      <Icon name="search" size={14} />
      <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {value && <button type="button" className="fsearch-x" onClick={() => onChange("")} aria-label={t("Clear search")}><Icon name="x" size={11} /></button>}
    </label>
  );
}

// Magazin mark — three stacked crates. Colour comes from the brand tokens.
function BrandMark({ size = 32 }) {
  return (
    <span className="mz-mark" style={{ width: size, height: size, borderRadius: size / 4 }} aria-hidden="true">
      <svg width={size * 0.72} height={size * 0.72} viewBox="5 5 24 24">
        <rect x="8" y="17" width="8" height="8" rx="1.5" fill="var(--accent-2)" />
        <rect x="18" y="17" width="8" height="8" rx="1.5" fill="#fff" />
        <rect x="13" y="8" width="8" height="8" rx="1.5" fill="#fff" />
      </svg>
    </span>
  );
}

// Phone/tablet top bar for the portal shells — the sidebar becomes a drawer below 980px.
function MobileBar({ title, onMenu, right }: { title: ReactNode; onMenu: () => void; right?: ReactNode }) {
  return (
    <div className="mbar">
      <button type="button" className="iconbtn mbar-menu" onClick={onMenu} aria-label={t("Open menu")}><Icon name="menu" size={18} /></button>
      <BrandMark size={26} />
      <b className="mbar-title">{title}</b>
      {right && <div className="mbar-right">{right}</div>}
    </div>
  );
}

// Phone-only bottom tab bar (hidden above 640px by CSS). Shows the first
// destinations; anything else lives behind "More", which opens the side menu.
interface TabItem { id: string; label: string; short?: string; icon: string; badge?: number | null }
// `badges` names the tabs whose count means "needs action"; other counts stay in the side menu.
function TabBar({ items, active, onSelect, onMore, max = 4, badges = [] }: { items: TabItem[]; active: string; onSelect: (id: string) => void; onMore: () => void; max?: number; badges?: string[] }) {
  items = items.map(i => badges.includes(i.id) ? i : { ...i, badge: null });
  const fits = items.length <= max + 1;
  const shown = fits ? items : items.slice(0, max);
  const moreActive = !fits && !shown.some(i => i.id === active);
  const tap = (fn: () => void) => () => { haptic("tap"); fn(); };
  return (
    <nav className="tabbar" aria-label={t("Main navigation")}>
      {shown.map(i => (
        <button key={i.id} type="button" className="tab" aria-current={i.id === active ? "page" : undefined} onClick={tap(() => onSelect(i.id))}>
          <span className="tab-ic"><Icon name={i.icon} size={20} />{i.badge ? <span className="tab-badge">{i.badge > 99 ? "99+" : i.badge}</span> : null}</span>
          <span className="tab-lbl">{i.short || i.label}</span>
        </button>
      ))}
      {!fits && (
        <button type="button" className="tab" aria-current={moreActive ? "page" : undefined} onClick={tap(onMore)}>
          <span className="tab-ic"><Icon name="menu" size={20} /></span>
          <span className="tab-lbl">{t("More")}</span>
        </button>
      )}
    </nav>
  );
}

function NavScrim({ open, onClose }: { open: boolean; onClose: () => void }) {
  return open ? <div className="nav-scrim" onClick={onClose} aria-hidden="true" /> : null;
}

// "1.234,50", "16,80" or "16.80" → "16.80": the last separator is the decimal one.
function toDecimal(raw: string) {
  const s = raw.replace(/[^\d.,]/g, '');
  const i = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  return i < 0 ? s : s.slice(0, i).replace(/[.,]/g, '') + '.' + s.slice(i + 1).replace(/[.,]/g, '');
}

/** A price or other decimal: takes a comma or a dot (phone keyboards in
 *  Kosovo often only have one), shows the language's separator, and hands
 *  back "16.80". */
function DecimalInput({ value, onChange, ...rest }: { value: string | number; onChange: (v: string) => void } & Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'>) {
  const shown = decimalComma ? String(value ?? '').replace('.', ',') : String(value ?? '');
  return <input {...rest} type="text" inputMode="decimal" autoComplete="off" value={shown} onChange={e => onChange(toDecimal(e.target.value))} />;
}

function FormField({ label, children }: { label: ReactNode; children?: ReactNode }) {
  return (
    <label className="form-field">
      <span className="form-lbl">{label}</span>
      {children}
    </label>
  );
}

/** "Privacy policy · Terms of service": the server's public pages (backend/src/legal.ts), in the browser. */
function LegalLinks({ className = "" }: { className?: string }) {
  return (
    <span className={`legal-links ${className}`}>
      <a href={api.legalUrl("privacy")} target="_blank" rel="noreferrer">{t("Privacy policy")}</a>
      <span aria-hidden="true"> · </span>
      <a href={api.legalUrl("terms")} target="_blank" rel="noreferrer">{t("Terms of service")}</a>
    </span>
  );
}

export { LegalLinks, PageHead, EmptyState, Modal, FormField, DecimalInput, BrandMark, FilterChips, SearchBox, MobileBar, NavScrim, TabBar };
