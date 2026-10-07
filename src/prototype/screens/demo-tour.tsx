// screens/demo-tour.jsx — guided product tour clients can watch before signing in.
//
// Rendered by <App> when user.tour is set (triggered by "Watch the demo" on the
// login screen, which signs in as the demo owner). Drives the owner shell route
// and spotlights key UI, auto-advancing with play/pause/prev/next/skip controls.

import * as React from 'react'

interface DemoStep { title: string; body: string; route?: string; sel?: string; center?: boolean; finish?: boolean }
interface Box { top: number; left: number; width: number; height: number }

const DEMO_STEPS: DemoStep[] = [
  {
    center: true,
    title: "Welcome to Magazin",
    body: "The operating system for beverage distribution — Owner, staff and clients on one platform, always in sync. Here's the 60-second tour.",
  },
  {
    route: "dashboard", sel: ".kpi-grid",
    title: "One command center",
    body: "Live revenue, gross margin, on-time delivery and fill rate — recalculated as every order moves through the pipeline.",
  },
  {
    route: "businesses", sel: ".biz-grid",
    title: "The businesses you supply",
    body: "Bars, restaurants and hotels — each with its own tier pricing, credit limit and payment terms.",
  },
  {
    route: "inventory", sel: ".biz-grid",
    title: "Your live catalog",
    body: "Stock and reservations update the moment a client places an order. Low-stock SKUs flag automatically.",
  },
  {
    route: "orders", sel: ".saved-views",
    title: "Orders flow in from the client portal",
    body: "Filter to exactly what needs attention — awaiting approval, high priority, or in flight.",
  },
  {
    route: "orders", sel: ".cp-order",
    title: "A controlled pipeline",
    body: "Pending → Approved → Picking → Out for delivery → Delivered. Each step is a different role with precisely the permissions it needs. Click any order for the full record.",
  },
  {
    route: "deliveries", sel: ".kpi-grid",
    title: "Dispatch & routing",
    body: "Assign drivers, track routes in real time and capture proof of delivery at the door.",
  },
  {
    route: "invoices", sel: ".page-body",
    title: "Invoicing, handled for you",
    body: "An invoice is raised automatically on the finance step. Record payments to the cent — overpayment is blocked.",
  },
  {
    route: "analytics", sel: ".analytics-grid",
    title: "Know your business",
    body: "Revenue trend, category mix, top products and top customers — at a glance.",
  },
  {
    center: true, finish: true,
    title: "That's Magazin.",
    body: "Sign in as Owner, Staff or Client to explore with live demo data. Every button works.",
  },
];

const STEP_MS = 6500;

interface DemoTourProps { route: string; setRoute: (r: string) => void; onExit: () => void; onEnter: () => void }
function DemoTour({ route, setRoute, onExit, onEnter }: DemoTourProps) {
  const [i, setI] = React.useState(0);
  const [playing, setPlaying] = React.useState(true);
  const [measured, setMeasured] = React.useState<{ i: number; rect: Box | null } | null>(null);
  const step = DEMO_STEPS[i];
  const rect = measured && measured.i === i ? measured.rect : null;
  const setRect = (r: Box | null) => setMeasured({ i, rect: r });
  const last = i === DEMO_STEPS.length - 1;

  // Drive the app route for the current step.
  React.useEffect(() => {
    if (step.route && step.route !== route) setRoute(step.route);
  }, [i]); // eslint-disable-line

  // Measure the spotlight target once the route has rendered and any scroll
  // has settled. A box measured for an earlier step is ignored (see `rect`).
  React.useEffect(() => {
    const sel = step.sel;
    if (step.center || !sel) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const measure = () => {
      const el = document.querySelector(sel);
      if (!el) { setRect(null); return; }
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) { setRect(null); return; }
      const pad = 8;
      setRect({
        top: Math.max(8, r.top - pad),
        left: Math.max(8, r.left - pad),
        width: Math.min(window.innerWidth - 16, r.width + pad * 2),
        height: r.height + pad * 2,
      });
    };
    const scroll = () => {
      const el = document.querySelector(sel);
      if (el) el.scrollIntoView({ block: "center", behavior: "smooth" });
    };
    timers.push(setTimeout(scroll, 350));
    timers.push(setTimeout(measure, 900));
    timers.push(setTimeout(measure, 1500));
    const onResize = () => measure();
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", measure, true);
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", measure, true);
    };
  }, [i]); // eslint-disable-line

  // Auto-advance.
  React.useEffect(() => {
    if (!playing || last) return;
    const t = setTimeout(() => setI(n => Math.min(DEMO_STEPS.length - 1, n + 1)), STEP_MS);
    return () => clearTimeout(t);
  }, [i, playing, last]);

  // Keyboard: ← → space esc
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") setI(n => Math.min(DEMO_STEPS.length - 1, n + 1));
      else if (e.key === "ArrowLeft") setI(n => Math.max(0, n - 1));
      else if (e.key === " ") { e.preventDefault(); setPlaying(p => !p); }
      else if (e.key === "Escape") onExit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onExit]);

  const next = () => (last ? null : setI(n => n + 1));
  const prev = () => setI(n => Math.max(0, n - 1));

  // Caption position: under the spotlight if room, else above; centered when no rect.
  let capStyle: React.CSSProperties;
  if (rect) {
    const below = rect.top + rect.height + 20;
    const roomBelow = window.innerHeight - below > 220;
    capStyle = roomBelow
      ? { top: below, left: Math.min(Math.max(16, rect.left), window.innerWidth - 436) }
      : { top: Math.max(16, rect.top - 210), left: Math.min(Math.max(16, rect.left), window.innerWidth - 436) };
  } else {
    capStyle = { top: "50%", left: "50%", transform: "translate(-50%,-50%)", textAlign: "center" };
  }

  return (
    <div className="demo-tour">
      <style>{`
        .demo-tour { position: fixed; inset: 0; z-index: 100000; font-family: var(--sans, system-ui); }
        .demo-tour-scrim { position: absolute; inset: 0; background: rgba(9,11,20,0.55); backdrop-filter: blur(1.5px); transition: opacity .3s ease; }
        .demo-tour-hole { position: absolute; border-radius: 14px; box-shadow: 0 0 0 9999px rgba(9,11,20,0.62), 0 0 0 2px var(--accent, #2563EB) inset; transition: all .45s cubic-bezier(.4,.15,.2,1); pointer-events: none; }
        .demo-tour-hole::after { content: ""; position: absolute; inset: -2px; border-radius: 14px; border: 2px solid var(--accent, #2563EB); animation: demoPulse 2s ease-out infinite; }
        @keyframes demoPulse { 0% { box-shadow: 0 0 0 0 color-mix(in srgb, var(--accent,#2563EB) 55%, transparent); } 100% { box-shadow: 0 0 0 16px transparent; } }
        .demo-cap { position: absolute; width: 420px; max-width: calc(100vw - 32px); background: var(--surface, #fff); color: var(--ink, #12151f); border: 1px solid var(--line, #e6e8ef); border-radius: 16px; padding: 20px 22px; box-shadow: 0 24px 60px -12px rgba(9,11,20,.4); }
        .demo-cap h3 { margin: 0 0 6px; font-size: 17px; font-weight: 650; letter-spacing: -0.01em; }
        .demo-cap p { margin: 0; font-size: 13.5px; line-height: 1.5; color: var(--ink-2, #444b5c); }
        .demo-cap-eyebrow { font-family: var(--mono, ui-monospace); font-size: 10.5px; letter-spacing: .12em; text-transform: uppercase; color: var(--accent, #2563EB); margin-bottom: 8px; font-weight: 600; }
        .demo-bar { display: flex; align-items: center; gap: 8px; margin-top: 16px; }
        .demo-bar .prog { flex: 1; height: 4px; border-radius: 99px; background: var(--line, #e6e8ef); overflow: hidden; }
        .demo-bar .prog i { display: block; height: 100%; background: var(--accent, #2563EB); border-radius: 99px; transition: width .4s ease; }
        .demo-btn { border: 1px solid var(--line,#e6e8ef); background: var(--surface,#fff); color: var(--ink,#12151f); height: 30px; min-width: 30px; padding: 0 10px; border-radius: 8px; font-size: 12.5px; font-weight: 550; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; }
        .demo-btn:hover { background: var(--bg-1, #f6f7fb); }
        .demo-btn.primary { background: var(--accent, #2563EB); border-color: var(--accent, #2563EB); color: #fff; }
        .demo-btn.ghost { border-color: transparent; color: var(--ink-3, #7a8194); }
        .demo-dots { display: flex; gap: 5px; }
        .demo-dots i { width: 6px; height: 6px; border-radius: 99px; background: var(--line, #d7dae4); transition: all .3s; }
        .demo-dots i.on { background: var(--accent, #2563EB); width: 18px; }
        .demo-skip { position: absolute; top: 20px; right: 22px; }
      `}</style>

      <div className="demo-tour-scrim" onClick={() => setPlaying(p => !p)} />
      {rect && (
        <div className="demo-tour-hole" style={{ top: rect.top, left: rect.left, width: rect.width, height: rect.height }} />
      )}

      <button className="demo-btn ghost demo-skip" onClick={onExit}>Skip tour ✕</button>

      <div className="demo-cap" style={capStyle}>
        <div className="demo-cap-eyebrow">Product tour · {i + 1} / {DEMO_STEPS.length}</div>
        <h3>{step.title}</h3>
        <p>{step.body}</p>

        {step.finish ? (
          <div className="demo-bar" style={{ justifyContent: "center", flexWrap: "wrap" }}>
            <button className="demo-btn primary" onClick={() => onEnter()}>Start exploring →</button>
            <button className="demo-btn" onClick={onExit}>Back to sign in</button>
          </div>
        ) : (
          <div className="demo-bar">
            <button className="demo-btn" onClick={prev} disabled={i === 0} title="Previous">‹</button>
            <button className="demo-btn" onClick={() => setPlaying(p => !p)} title={playing ? "Pause" : "Play"}>
              {playing ? "❚❚" : "▶"}
            </button>
            <button className="demo-btn" onClick={next} title="Next">›</button>
            <div className="prog"><i style={{ width: `${((i + 1) / DEMO_STEPS.length) * 100}%` }} /></div>
            <div className="demo-dots">
              {DEMO_STEPS.map((_, k) => <i key={k} className={k === i ? "on" : ""} />)}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export { DemoTour };
