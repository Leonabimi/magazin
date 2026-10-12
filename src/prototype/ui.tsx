// ui.tsx — shared UI primitives (icons, badges, atoms)

import type React from 'react'
import type { ReactNode } from 'react'
import { STAGES, stageLabel } from './data.tsx'
import { initials } from './format.ts'

interface IconProps { name: string; size?: number; stroke?: number; className?: string }
const Icon = ({ name, size = 16, stroke = 1.5, className = "" }: IconProps) => {
  const s = size;
  const props: React.SVGProps<SVGSVGElement> = { width: s, height: s, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: stroke, strokeLinecap: "round", strokeLinejoin: "round", className: `ic ${className}` };
  const P = {
    grid:     <><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/></>,
    box:      <><path d="M21 8L12 3 3 8l9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/></>,
    boxes:    <><path d="M3 7v10l9 5 9-5V7l-9-5-9 5z"/><path d="M3 7l9 5 9-5"/><path d="M12 12v10"/></>,
    cart:     <><circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M3 4h2l2.7 11.5a2 2 0 002 1.5h8.6a2 2 0 002-1.5L22 7H6"/></>,
    truck:    <><rect x="2" y="6" width="13" height="11" rx="1"/><path d="M15 9h4l3 4v4h-7"/><circle cx="7" cy="19" r="2"/><circle cx="18" cy="19" r="2"/></>,
    invoice:  <><path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6"/><path d="M9 13h6M9 17h6M9 9h2"/></>,
    chart:    <><path d="M3 3v18h18"/><path d="M7 14l4-4 3 3 5-6"/></>,
    users:    <><circle cx="9" cy="8" r="3.5"/><path d="M2 21c0-3.5 3-6 7-6s7 2.5 7 6"/><circle cx="17" cy="7" r="2.5"/><path d="M22 19c0-2.5-2-4.5-5-4.5"/></>,
    bell:     <><path d="M6 8a6 6 0 0112 0c0 7 3 8 3 8H3s3-1 3-8z"/><path d="M10 21a2 2 0 004 0"/></>,
    settings: <><circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 00-.1-1.4l2-1.5-2-3.5-2.4.9a7 7 0 00-2.4-1.4L13.5 2h-3l-.6 2.6a7 7 0 00-2.4 1.4l-2.4-.9-2 3.5 2 1.5A7 7 0 005 12c0 .5 0 .9.1 1.4l-2 1.5 2 3.5 2.4-.9a7 7 0 002.4 1.4l.6 2.1h3l.6-2.6a7 7 0 002.4-1.4l2.4.9 2-3.5-2-1.5c.1-.5.1-.9.1-1.4z"/></>,
    search:   <><circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/></>,
    plus:     <><path d="M12 5v14M5 12h14"/></>,
    check:    <><path d="M5 12l5 5L20 7"/></>,
    x:        <><path d="M6 6l12 12M18 6L6 18"/></>,
    menu:     <><path d="M4 7h16M4 12h16M4 17h16"/></>,
    phone:    <><path d="M5 4h4l2 5-2.5 1.5a11 11 0 005 5L15 13l5 2v4a2 2 0 01-2 2A16 16 0 013 6a2 2 0 012-2z"/></>,
    lock:     <><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></>,
    copy:     <><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 012-2h8"/></>,
    heart:    <><path d="M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z"/></>,
    image:    <><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-9 9"/></>,
    reorder:  <><path d="M4 12a8 8 0 0113.7-5.7L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 01-13.7 5.7L4 15.5M4 20v-4.5h4.5"/></>,
    tag:      <><path d="M3 12V4h8l10 10-8 8z"/><circle cx="7.5" cy="8.5" r="1.3"/></>,
    globe:    <><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/></>,
    wifiOff:  <><path d="M3 3l18 18M8.5 16.5a5 5 0 017 0M5 12.5a10 10 0 014.2-2.4M19 12.5a10 10 0 00-3-2M2 8.8a15 15 0 014.5-2.7M22 8.8A15 15 0 0011.6 5"/><circle cx="12" cy="20" r=".8"/></>,
    download2:<><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></>,
    chevron:  <><path d="M9 6l6 6-6 6"/></>,
    chevDown: <><path d="M6 9l6 6 6-6"/></>,
    filter:   <><path d="M3 5h18l-7 9v6l-4-2v-4z"/></>,
    sort:     <><path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4"/></>,
    download: <><path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/></>,
    upload:   <><path d="M12 21V9M7 14l5-5 5 5"/><path d="M5 3h14"/></>,
    qr:       <><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/><path d="M14 14h3M20 14v3M14 17v4M17 20h4"/></>,
    scan:     <><path d="M4 7V5a1 1 0 011-1h2M17 4h2a1 1 0 011 1v2M20 17v2a1 1 0 01-1 1h-2M7 20H5a1 1 0 01-1-1v-2"/><path d="M4 12h16"/></>,
    pin:      <><path d="M12 21s7-7.5 7-13a7 7 0 10-14 0c0 5.5 7 13 7 13z"/><circle cx="12" cy="8" r="2.5"/></>,
    bolt:     <><path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/></>,
    clock:    <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
    sparkle:  <><path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/></>,
    alert:    <><path d="M10.3 3.9L1.8 18a2 2 0 001.7 3h17a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z"/><path d="M12 9v4M12 17h0"/></>,
    refresh:  <><path d="M3 12a9 9 0 0115-6.7L21 8M21 3v5h-5M21 12a9 9 0 01-15 6.7L3 16M3 21v-5h5"/></>,
    pkg:      <><path d="M16 3H3v13h13zM3 9h13"/><path d="M21 12V8L17 5"/></>,
    return:   <><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 010 10h-4"/></>,
    book:     <><path d="M4 4h12a3 3 0 013 3v13H7a3 3 0 01-3-3z"/><path d="M4 17a3 3 0 013-3h12"/></>,
    layers:   <><path d="M12 2L2 8l10 6 10-6z"/><path d="M2 12l10 6 10-6M2 16l10 6 10-6"/></>,
    location: <><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0118 0z"/><circle cx="12" cy="10" r="3"/></>,
    flag:     <><path d="M4 21V4M4 4h14l-2 5 2 5H4"/></>,
    eye:      <><path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/></>,
    msg:      <><path d="M3 5h18v12H8l-5 4z"/></>,
    moon:     <><path d="M21 13A9 9 0 1111 3a7 7 0 0010 10z"/></>,
    sun:      <><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4 12H2M22 12h-2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5"/></>,
    expand:   <><path d="M4 14v6h6M20 10V4h-6M4 20l7-7M20 4l-7 7"/></>,
    play:     <><path d="M6 4l14 8-14 8z"/></>,
    pause:    <><path d="M8 5v14M16 5v14"/></>,
    user:     <><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-7 8-7s8 3 8 7"/></>,
    company:  <><path d="M3 21V8l9-5 9 5v13"/><path d="M9 21V12h6v9"/></>,
    history:  <><path d="M3 12a9 9 0 109-9 9 9 0 00-6.4 2.6L3 8"/><path d="M3 4v4h4"/><path d="M12 7v5l3 2"/></>,
    edit:     <><path d="M4 20h4l11-11-4-4L4 16z"/><path d="M14 5l5 5"/></>,
    trash:    <><path d="M4 7h16"/><path d="M10 11v6M14 11v6"/><path d="M6 7l1 13a1 1 0 001 1h8a1 1 0 001-1l1-13"/><path d="M9 7V4h6v3"/></>,
  };
  return <svg {...props}>{P[name] || P.box}</svg>;
};

const Avatar = ({ name, color, size = 24 }: { name: string; color?: string | null; size?: number }) => {
  const ini = initials(name);
  return <span className="av-c" style={{ width: size, height: size, background: color || "var(--ink-3)", fontSize: size * 0.42 }}>{ini}</span>;
};

const StockBar = ({ qty, par }: { qty: number; par: number }) => {
  const pct = Math.max(2, Math.min(100, (qty / par) * 100));
  const cls = qty < par * 0.25 ? "danger" : qty < par * 0.6 ? "warn" : "";
  return <span className={`stockbar ${cls}`}><i style={{ width: `${pct}%` }} /></span>;
};

const Pill = ({ kind, children, dot }: { kind?: string; children?: ReactNode; dot?: boolean }) => (
  <span className={`pill ${kind || ""}`}>{dot && <span className="dot" />}{children}</span>
);

/** An order's stage as a pill, Cancelled in red: one place so no list shows an empty or untranslated stage. */
const StagePill = ({ stage }: { stage: string }) => (
  <Pill kind={stage === "delivered" ? "ok" : stage === "pending" ? "warn" : stage === "cancelled" ? "danger" : "accent"} dot>{stageLabel(stage)}</Pill>
);

const Pipeline = ({ stage }: { stage: string }) => {
  const idx = STAGES.findIndex(s => s.id === stage);
  return (
    <div className="pipe">
      {STAGES.map((s, i) => (
        <div key={s.id} className={`pipe-step ${i < idx ? "done" : ""} ${i === idx ? "active" : ""}`}>
          {s.short}
        </div>
      ))}
    </div>
  );
};


export { Icon, Avatar, StockBar, Pill, StagePill, Pipeline };
