// screens/demo-tour.tsx — the 60-second product tour visitors can watch before signing in.
//
// Rendered by <App> when user.tour is set ("Watch the 60-second demo" on the
// sign-in screen). Demo builds sign in as the demo owner; production builds
// (VITE_DEMO=0) run it on the built-in sample data and never touch the server.
// Each step opens an owner screen and spotlights one part of it. The tour
// plays by itself; back / pause / next, the step bar, ← → space and Esc steer it.
// Styles: "Product tour" in styles-responsive.css.

import * as React from 'react'
import { Icon } from '../ui.tsx'
import { BrandMark } from './shared.tsx'
import { DEMO_MODE } from '../session.ts'
import { t } from '../../i18n.ts'

type Step = { route?: string; sel?: string; title: string; body: string; finish?: boolean }
type Box = { top: number; left: number; width: number; height: number }

// `sel` may list several targets; the first one showing at this screen size
// (table on wide screens, cards on phones) is spotlit. No target → centred card.
const STEPS: Step[] = [
  {
    route: "dashboard",
    title: t("Welcome to Magazin"),
    body: t("Orders, stock, invoices and deliveries for drinks distributors. The owner, the team and the shops work on one platform, always in sync. Here's the 60-second tour."),
  },
  {
    route: "dashboard", sel: ".kpi-grid",
    title: t("One command center"),
    body: t("Revenue, margin and what's waiting on you, updated as every order moves."),
  },
  {
    route: "businesses", sel: ".biz-grid > :first-child",
    title: t("The shops you supply"),
    body: t("Bars, restaurants and markets, each with its own prices, credit limit and payment terms."),
  },
  {
    route: "inventory", sel: ".prod-grid > :first-child, .prod-table tbody tr:first-child",
    title: t("Your live catalog"),
    body: t("Stock and reservations change the moment a shop orders. Low stock is flagged for you."),
  },
  {
    route: "orders", sel: ".fchips",
    title: t("Every order in one place"),
    body: t("From the shops' app, or pasted from WhatsApp and Viber. Filter to what needs you: awaiting approval, high priority, on the way."),
  },
  {
    route: "orders", sel: ".ord-table tbody tr:first-child, .ocard:first-child",
    title: t("A clear pipeline"),
    body: t("Pending → Approved → Picking → Out for delivery → Delivered. Each step belongs to one role, with only the permissions it needs."),
  },
  {
    route: "deliveries", sel: ".kpi-grid",
    title: t("Dispatch and routes"),
    body: t("Assign drivers, plan routes and get proof of delivery at the door, even without signal."),
  },
  {
    route: "invoices", sel: ".kpi-grid",
    title: t("Invoices without the paperwork"),
    body: t("An invoice is made at the finance step, with your VAT and tax number. Payments are recorded to the cent."),
  },
  {
    route: "analytics", sel: ".analytics-grid > :first-child",
    title: t("Know your business"),
    body: t("Revenue trend, category mix, best products and best customers at a glance."),
  },
  {
    finish: true,
    title: t("That's Magazin."),
    body: DEMO_MODE
      ? t("Look around this sample workspace, or sign in as Owner, Staff or Client.")
      : t("Sign in with your Magazin account to start."),
  },
];

const STEP_MS = 6500;
const PHONE = 640;   // at or below: the card docks to the bottom of the screen
const EDGE = 16;
const GAP = 14;

/** The first element matching `sel` that is actually on screen (not display:none). */
function findTarget(sel: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>(sel)) {
    const r = el.getBoundingClientRect();
    if (r.width > 1 && r.height > 1) return el;
  }
  return null;
}

function DemoTour({ route, setRoute, onExit, onEnter }: {
  route: string; setRoute: (r: string) => void; onExit: () => void; onEnter: () => void;
}) {
  const [i, setI] = React.useState(0);
  const [paused, setPaused] = React.useState(false);
  const [spot, setSpot] = React.useState<{ i: number; box: Box | null } | null>(null);
  const [view, setView] = React.useState({ w: window.innerWidth, h: window.innerHeight });
  const [capH, setCapH] = React.useState(200);
  const capRef = React.useRef<HTMLDivElement>(null);
  const primaryRef = React.useRef<HTMLButtonElement>(null);
  // Time left on the current step, so pausing and resuming keeps its place.
  const left = React.useRef({ i: 0, ms: STEP_MS });

  const step = STEPS[i];
  const last = i === STEPS.length - 1;
  const phone = view.w <= PHONE;
  const box = spot && spot.i === i ? spot.box : null;
  // A spotlight step waits for its screen to render before the card shows.
  const ready = !step.sel || (spot != null && spot.i === i);

  const go = React.useCallback((n: number) => {
    const to = Math.max(0, Math.min(STEPS.length - 1, n));
    left.current = { i: to, ms: STEP_MS };
    setI(to);
  }, []);

  // Open the step's screen.
  React.useEffect(() => {
    if (step.route && step.route !== route) setRoute(step.route);
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps

  // Wait for the target (its screen may still be loading), scroll it into view,
  // then measure it. On phones it goes near the top, so the docked card
  // doesn't cover it.
  React.useEffect(() => {
    const sel = step.sel;
    if (!sel) return;
    let scrolled = false;
    const measure = () => {
      const r = findTarget(sel)?.getBoundingClientRect();
      if (!r) { setSpot({ i, box: null }); return; }
      const pad = 6;
      const top = Math.max(8, r.top - pad);
      const bottom = Math.min(r.bottom + pad, window.innerHeight - 8);
      setSpot({ i, box: {
        top, left: Math.max(8, r.left - pad),
        width: Math.min(window.innerWidth - 16, r.width + pad * 2),
        height: Math.max(0, bottom - top),
      } });
    };
    const timers: ReturnType<typeof setTimeout>[] = [];
    const find = (tries: number) => {
      const el = findTarget(sel);
      if (!el) {
        if (tries < 16) timers.push(setTimeout(() => find(tries + 1), 150));
        else setSpot({ i, box: null });   // not on this screen: centred card
        return;
      }
      const narrow = window.innerWidth <= PHONE;
      el.style.scrollMarginTop = narrow ? "72px" : "96px";
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      el.scrollIntoView({ block: narrow ? "start" : "center", behavior: still ? "auto" : "smooth" });
      scrolled = true;
      timers.push(setTimeout(measure, 550), setTimeout(measure, 1100));
    };
    const follow = () => { if (scrolled) measure(); };
    timers.push(setTimeout(() => find(0), 250));
    window.addEventListener("scroll", follow, true);
    window.addEventListener("resize", follow);
    return () => {
      timers.forEach(clearTimeout);
      window.removeEventListener("scroll", follow, true);
      window.removeEventListener("resize", follow);
    };
  }, [i]); // eslint-disable-line react-hooks/exhaustive-deps

  React.useEffect(() => {
    const onResize = () => setView({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // The card's height decides whether it fits under or over the spotlight.
  React.useLayoutEffect(() => {
    const el = capRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setCapH(el.offsetHeight));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Play: move on when the step's time is up. Pausing keeps the time left.
  React.useEffect(() => {
    if (!ready || paused || last) return;
    if (left.current.i !== i) left.current = { i, ms: STEP_MS };
    const started = Date.now();
    const timer = setTimeout(() => go(i + 1), left.current.ms);
    return () => {
      clearTimeout(timer);
      if (left.current.i === i) left.current.ms = Math.max(0, left.current.ms - (Date.now() - started));
    };
  }, [i, ready, paused, last, go]);

  React.useEffect(() => { primaryRef.current?.focus({ preventScroll: true }); }, []);

  // ← → step, space pauses (on a focused button it presses it instead), Esc closes.
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") go(i + 1);
      else if (e.key === "ArrowLeft") go(i - 1);
      else if (e.key === " " && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); setPaused(p => !p); }
      else if (e.key === "Escape") onExit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [i, go, onExit]);

  // On phones the spotlight stops above the docked card; if nothing of it
  // would show, the card is centred over a dimmed page instead.
  let hole = box && phone ? { ...box, height: Math.min(box.height, view.h - capH - 28 - box.top) } : box;
  if (hole && hole.height < 24) hole = null;

  let place: React.CSSProperties | undefined;
  let mode = "is-center";
  if (phone) mode = "is-docked";
  else if (hole) {
    mode = "";
    const w = Math.min(400, view.w - EDGE * 2);
    const x = Math.min(Math.max(EDGE, hole.left), view.w - w - EDGE);
    const below = hole.top + hole.height + GAP;
    const y = below + capH + EDGE <= view.h ? below
      : hole.top - GAP - capH >= EDGE ? hole.top - GAP - capH
      : view.h - capH - EDGE;
    place = { top: y, left: x };
  }

  const restart = () => { setPaused(false); go(0); setRoute("dashboard"); };
  const rootStyle = { "--tour-ms": `${STEP_MS}ms` } as React.CSSProperties;

  return (
    <div className={`tour${hole ? " has-spot" : ""}${paused || !ready ? " is-paused" : ""}`} style={rootStyle}>
      <div className="tour-scrim" onClick={() => setPaused(p => !p)} />
      {hole && <div className="tour-hole" style={hole} />}

      <div ref={capRef} className={`tour-cap ${mode}${ready ? "" : " is-hidden"}`} style={place}
        role="dialog" aria-modal="true" aria-labelledby="tour-title" aria-describedby="tour-body">
        {(i === 0 || step.finish) && !phone && <div className="tour-brand"><BrandMark size={40} /></div>}
        <div className="tour-head">
          <span className="tour-count">{t("Product tour · {n} of {total}", { n: i + 1, total: STEPS.length })}</span>
          <button type="button" className="tour-x" onClick={onExit} aria-label={t("Close the tour")} title={t("Close the tour")}>
            <Icon name="x" size={14} />
          </button>
        </div>
        <div aria-live="polite">
          <h2 id="tour-title">{step.title}</h2>
          <p id="tour-body">{step.body}</p>
        </div>

        <div className="tour-segs">
          {STEPS.map((s, k) => (
            <button key={k} type="button" className={`tour-seg${k < i || (k === i && last) ? " is-done" : k === i ? " is-now" : ""}`}
              onClick={() => go(k)} aria-label={t("Step {n}: {title}", { n: k + 1, title: s.title })} aria-current={k === i ? "step" : undefined}>
              <i key={k === i ? `now-${i}` : "seg"} />
            </button>
          ))}
        </div>

        {step.finish ? (
          <div className="tour-actions">
            <button type="button" className="btn" onClick={restart}><Icon name="refresh" size={13} />{t("Watch again")}</button>
            {DEMO_MODE
              ? <button ref={primaryRef} type="button" className="btn btn-accent tour-next" onClick={onEnter}>{t("Start exploring")}<Icon name="chevron" size={13} /></button>
              : <button ref={primaryRef} type="button" className="btn btn-accent tour-next" onClick={onExit}>{t("Sign in")}<Icon name="chevron" size={13} /></button>}
          </div>
        ) : (
          <div className="tour-actions">
            <button type="button" className="btn tour-icon" onClick={() => go(i - 1)} disabled={i === 0} aria-label={t("Previous")} title={t("Previous")}>
              <Icon name="chevron" size={14} className="tour-flip" />
            </button>
            <button type="button" className="btn tour-icon" onClick={() => setPaused(p => !p)} aria-label={paused ? t("Play") : t("Pause")} title={paused ? t("Play") : t("Pause")}>
              <Icon name={paused ? "play" : "pause"} size={13} />
            </button>
            <button ref={primaryRef} type="button" className="btn btn-accent tour-next" onClick={() => go(i + 1)}>
              {t("Next")}<Icon name="chevron" size={13} />
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

export { DemoTour };
