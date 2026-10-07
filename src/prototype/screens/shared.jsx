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
          <button className="iconbtn" onClick={onClose}><Icon name="x" size={13} /></button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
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

export { PageHead, EmptyState, Modal, FormField };
