// screens/shared.jsx — reusable bits for the new flow

import { Icon } from '../ui.jsx'

function PageHead({ title, sub, actions }) {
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

function EmptyState({ icon, title, body, cta, onCta }) {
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

function Modal({ title, sub, onClose, children }) {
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
      {value && <button type="button" className="fsearch-x" onClick={() => onChange("")} aria-label="Clear search"><Icon name="x" size={11} /></button>}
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

function FormField({ label, children }) {
  return (
    <label className="form-field">
      <span className="form-lbl">{label}</span>
      {children}
    </label>
  );
}

export { PageHead, EmptyState, Modal, FormField, BrandMark, FilterChips, SearchBox };
