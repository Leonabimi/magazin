// screens/shared.tsx — reusable bits for the new flow

import type { ReactNode } from 'react'
import { Icon } from '../ui.tsx'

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

function Modal({ title, sub, onClose, children }: { title: ReactNode; sub?: ReactNode; onClose: () => void; children?: ReactNode }) {
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <div className="modal-hd">
          <div>
            <h2>{title}</h2>
            {sub && <div className="sub">{sub}</div>}
          </div>
          <button className="iconbtn" onClick={onClose} aria-label="Close"><Icon name="x" size={13} /></button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
}

// Filter chips with counts. options: [{ id, label, count }]
interface ChipOption { id: string; label: ReactNode; count?: number }
function FilterChips({ options, value, onChange, label }: { options: ChipOption[]; value: string; onChange: (id: string) => void; label: string }) {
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

function SearchBox({ value, onChange, placeholder, width = 280 }: { value: string; onChange: (v: string) => void; placeholder?: string; width?: number }) {
  return (
    <label className="fsearch" style={{ width }}>
      <Icon name="search" size={14} />
      <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
      {value && <button type="button" className="fsearch-x" onClick={() => onChange("")} aria-label="Clear search"><Icon name="x" size={11} /></button>}
    </label>
  );
}

// Magazin mark — three stacked crates. Colour comes from the brand tokens.
function BrandMark({ size = 32 }: { size?: number }) {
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
      <button type="button" className="iconbtn mbar-menu" onClick={onMenu} aria-label="Open menu"><Icon name="menu" size={18} /></button>
      <BrandMark size={26} />
      <b className="mbar-title">{title}</b>
      {right && <div className="mbar-right">{right}</div>}
    </div>
  );
}

function NavScrim({ open, onClose }: { open: boolean; onClose: () => void }) {
  return open ? <div className="nav-scrim" onClick={onClose} aria-hidden="true" /> : null;
}

function FormField({ label, children }: { label: ReactNode; children?: ReactNode }) {
  return (
    <label className="form-field">
      <span className="form-lbl">{label}</span>
      {children}
    </label>
  );
}

export { PageHead, EmptyState, Modal, FormField, BrandMark, FilterChips, SearchBox, MobileBar, NavScrim };
