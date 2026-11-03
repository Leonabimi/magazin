// data.tsx — the offline sample workspace (Dardania Pije, Kosovo) and the order pipeline's steps

import { standardVat } from './country.ts'
import { t } from '../i18n.ts'
import { fmtDate } from './format.ts'

// Labels go through t() (English / Albanian); `short` is the one-word step in the pipeline stepper.
const STAGES = [
  { id: "pending",   label: t("Pending approval"),  short: t("Pending"),   dot: "var(--warn)" },
  { id: "approved",  label: t("Approved"),          short: t("Approved"),  dot: "var(--info)" },
  { id: "picking",   label: t("Picking · Packing"), short: t("Picking"),   dot: "var(--accent)" },
  { id: "delivery",  label: t("Out for delivery"),  short: t("Out"),       dot: "#7A4A6E" },
  { id: "delivered", label: t("Delivered"),         short: t("Delivered"), dot: "var(--ok)" },
];

// The name of an order's stage as people read it. "cancelled" is not a step of the
// pipeline (STAGES is the order of steps), so it is named here rather than found there.
const stageLabel = (stage: string): string =>
  stage === "cancelled" ? t("Cancelled") : STAGES.find(s => s.id === stage)?.label || stage;

const ROLE_OPTIONS = [
  { id: "manager",   name: t("General Manager"),  color: "linear-gradient(135deg,#3B82F6,#1E3A8A)" },
  { id: "finance",   name: t("Finance"),          color: "linear-gradient(135deg,#10B981,#065F46)" },
  { id: "warehouse", name: t("Warehouse"),        color: "linear-gradient(135deg,#A855F7,#581C87)" },
  { id: "driver",    name: t("Driver"),           color: "linear-gradient(135deg,#F59E0B,#92400E)" },
];

const CLIENT_COLORS = ["#A8552B","#3F5A8C","#5C6B3D","#7A4A6E","#2E6B6B","#B8541C","#465A30","#8B4A4A","#3D6B5A"];
const pickColor = (i: number) => CLIENT_COLORS[i % CLIENT_COLORS.length];

// The same workspace as the live demo (backend/src/demo-kosovo.ts): Dardania Pije,
// a drinks distributor in Prishtinë, its five staff, ten shops across Kosovo and
// its catalog. The product tour runs on it when the server can't be reached, and
// so does every screen of the app offline, so it reads like a real working week:
// orders are dated back from today (the dashboard, charts and invoices fill in),
// a few wait at each step, most are delivered.

// ── EMPLOYEES ───────────────────────────────────────────────
const D = "@dardania-demo.com";
const SEED_EMPLOYEES = [
  { id: "EMP-01", name: "Arben Krasniqi", email: `menaxheri${D}`, role: "manager",   phone: "+383 44 210 301", joined: "Mar 2023", color: ROLE_OPTIONS[0].color },
  { id: "EMP-02", name: "Blerta Gashi",   email: `financa${D}`,   role: "finance",   phone: "+383 44 210 302", joined: "Jan 2022", color: ROLE_OPTIONS[1].color },
  { id: "EMP-03", name: "Driton Hoxha",   email: `magazina${D}`,  role: "warehouse", phone: "+383 44 210 303", joined: "Feb 2023", color: ROLE_OPTIONS[2].color },
  { id: "EMP-04", name: "Valon Berisha",  email: `shoferi${D}`,   role: "driver",    phone: "+383 44 210 304", joined: "Apr 2023", color: ROLE_OPTIONS[3].color },
  { id: "EMP-05", name: "Fatos Morina",   email: `shoferi2${D}`,  role: "driver",    phone: "+383 44 210 305", joined: "Jul 2024", color: ROLE_OPTIONS[3].color },
];

// ── BUSINESSES (the shops it supplies) ──────────────────────
const shop = (i: number, name: string, city: string, address: string, contact: string, login: string, tier: string, limit: number, terms: number) =>
  ({ id: `C-${String(i + 1).padStart(3, "0")}`, name, city, address, contact, email: `${login}${D}`, phone: `+383 44 3${String(10 + i).padStart(2, "0")} 1${String(10 + i * 7).padStart(2, "0")}`,
     tier, limit, terms, kind: "business" as "business" | "consumer", balance: 0, color: pickColor(i) });
const SEED_CLIENTS = [
  shop(0, "Market Liria",      "Prishtinë",    "Rr. Agim Ramadani 15",        "Besnik Rexhepi",   "liria",    "Gold",     6000, 30),
  shop(1, "Kafe Bar Sheshi",   "Prishtinë",    "Sheshi Skënderbeu 3",          "Edona Bytyqi",     "sheshi",   "Silver",   2500, 15),
  shop(2, "Restorant Te Ura",  "Prizren",      "Rr. Shën Kolli 8",             "Ilir Kabashi",     "teura",    "Platinum", 9000, 30),
  shop(3, "Market Arbëria",    "Pejë",         "Rr. Mbretëresha Teutë 41",     "Shpresa Lleshi",   "arberia",  "Gold",     5000, 30),
  shop(4, "Hotel Bjeshkët",    "Pejë",         "Rr. e Rugovës 2",              "Gent Haxhiu",      "bjeshket", "Platinum", 8000, 45),
  shop(5, "Pizzeria Napoli",   "Gjakovë",      "Rr. Nëna Terezë 22",           "Arta Dervishi",    "napoli",   "Silver",   2000, 15),
  shop(6, "Kafe Diamond",      "Ferizaj",      "Rr. Dëshmorët e Kombit 7",     "Kujtim Sylejmani", "diamond",  "Bronze",   1500, 7),
  shop(7, "Market Ylli",       "Gjilan",       "Rr. Adem Jashari 104",         "Teuta Musliu",     "ylli",     "Gold",     4500, 30),
  shop(8, "Mini Market Besa",  "Mitrovicë",    "Rr. Mbretëreshë Teuta 9",      "Fisnik Osmani",    "besa",     "Silver",   2000, 15),
  shop(9, "Restorant Lisi",    "Fushë Kosovë", "Rr. Nënë Tereza 56",           "Mimoza Ahmeti",    "lisi",     "Gold",     4000, 30),
];

// ── PRODUCTS (catalog) ──────────────────────────────────────
// price includes VAT (18%, or 8% for milk and sugar); cost doesn't: it is what
// the distributor pays its supplier before VAT (margin.ts). `stock` is on the
// shelf; `reserved` is worked out below from the orders still in the warehouse.
const SEED_PRODUCTS = [
  { sku: "BIR-001", name: "Birra Peja 0.5L × 20",              cat: "Beer",         price: 14.40, cost: 10.20, vat: 18, stock: 380, reserved: 0, par: 60,  unit: "case" },
  { sku: "BIR-002", name: "Birra Peja kanaçe 0.5L × 24",       cat: "Beer",         price: 18.90, cost: 13.40, vat: 18, stock: 262, reserved: 0, par: 50,  unit: "case" },
  { sku: "BIR-003", name: "Birra Prishtina 0.5L × 20",         cat: "Beer",         price: 13.80, cost: 9.70,  vat: 18, stock: 318, reserved: 0, par: 60,  unit: "case" },
  { sku: "BIR-004", name: "Birra Peja Dark 0.33L × 24",        cat: "Beer",         price: 17.50, cost: 12.30, vat: 18, stock: 18,  reserved: 0, par: 30,  unit: "case" },
  { sku: "UJE-001", name: "Ujë Rugove 0.5L × 12",              cat: "Water",        price: 3.60,  cost: 2.30,  vat: 18, stock: 742, reserved: 0, par: 120, unit: "case" },
  { sku: "UJE-002", name: "Ujë Rugove 1.5L × 6",               cat: "Water",        price: 2.70,  cost: 1.70,  vat: 18, stock: 630, reserved: 0, par: 100, unit: "case" },
  { sku: "UJE-003", name: "Ujë mineral i gazuar 0.25L × 24",   cat: "Water",        price: 7.20,  cost: 4.80,  vat: 18, stock: 158, reserved: 0, par: 40,  unit: "case" },
  { sku: "LEN-001", name: "Lëng molle 1L × 12",                cat: "Juice",        price: 13.20, cost: 8.90,  vat: 18, stock: 182, reserved: 0, par: 40,  unit: "case" },
  { sku: "LEN-002", name: "Lëng portokalli 0.2L × 24",         cat: "Juice",        price: 11.50, cost: 7.60,  vat: 18, stock: 224, reserved: 0, par: 40,  unit: "case" },
  { sku: "PIJ-001", name: "Coca-Cola kanaçe 0.33L × 24",       cat: "Soft drinks",  price: 14.40, cost: 10.10, vat: 18, stock: 362, reserved: 0, par: 60,  unit: "case" },
  { sku: "PIJ-002", name: "Fanta portokall 1.5L × 6",          cat: "Soft drinks",  price: 7.80,  cost: 5.30,  vat: 18, stock: 214, reserved: 0, par: 40,  unit: "case" },
  { sku: "PIJ-003", name: "Ice tea pjeshkë 0.5L × 12",         cat: "Soft drinks",  price: 9.60,  cost: 6.40,  vat: 18, stock: 12,  reserved: 0, par: 30,  unit: "case" },
  { sku: "VER-001", name: "Verë e kuqe Vranac 0.75L × 6",      cat: "Wine",         price: 27.00, cost: 18.50, vat: 18, stock: 194, reserved: 0, par: 20,  unit: "case" },
  { sku: "VER-002", name: "Verë e bardhë Smederevka 0.75L × 6", cat: "Wine",        price: 22.80, cost: 15.20, vat: 18, stock: 137, reserved: 0, par: 20,  unit: "case" },
  { sku: "ALK-001", name: "Raki rrushi 0.7L",                  cat: "Spirits",      price: 9.50,  cost: 6.10,  vat: 18, stock: 254, reserved: 0, par: 24,  unit: "bottle" },
  { sku: "ALK-002", name: "Uiski 0.7L",                        cat: "Spirits",      price: 18.90, cost: 13.20, vat: 18, stock: 186, reserved: 0, par: 12,  unit: "bottle" },
  { sku: "KAF-001", name: "Kafe espresso kokërr 1kg",          cat: "Coffee & Tea", price: 16.50, cost: 11.00, vat: 18, stock: 224, reserved: 0, par: 25,  unit: "kg" },
  { sku: "KAF-002", name: "Çaj mali 50g × 20",                 cat: "Coffee & Tea", price: 12.00, cost: 7.80,  vat: 18, stock: 193, reserved: 0, par: 15,  unit: "box" },
  { sku: "USH-001", name: "Çips me kripë 150g × 20",           cat: "Snacks",       price: 19.00, cost: 12.80, vat: 18, stock: 203, reserved: 0, par: 20,  unit: "box" },
  { sku: "USH-002", name: "Kikirikë të pjekur 100g × 30",      cat: "Snacks",       price: 15.00, cost: 9.90,  vat: 18, stock: 163, reserved: 0, par: 20,  unit: "box" },
  { sku: "TJE-001", name: "Qumësht 1L × 12",                   cat: "Other",        price: 10.20, cost: 7.90,  vat: 8,  stock: 156, reserved: 0, par: 40,  unit: "case" },
  { sku: "TJE-002", name: "Sheqer 1kg × 10",                   cat: "Other",        price: 9.00,  cost: 6.80,  vat: 8,  stock: 127, reserved: 0, par: 30,  unit: "case" },
];

// ── ORDERS — dated back from today ──────────────────────────
// `daysAgo` and `hour` (Kosovo time, roughly) place an order; each later step
// follows a few hours on. `placed` is how a list shows it: the time today,
// "Yesterday", or the date.
const HOUR = 3600_000;
const DAY = 24 * HOUR;
const placedAt = (daysAgo: number, hour: number, min: number) => {
  const now = new Date();
  const d = new Date(now); d.setDate(d.getDate() - daysAgo); d.setHours(hour, min, 0, 0);
  if (d <= now) return d;
  // Early in the day, today's later orders haven't happened yet: spread them over the hours so far.
  const midnight = new Date(now); midnight.setHours(0, 0, 0, 0);
  return new Date(midnight.getTime() + (now.getTime() - midnight.getTime()) * (hour * 60 + min) / (24 * 60));
};
const shown = (d: Date) => {
  const today = new Date();
  const yest = new Date(today); yest.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  if (d.toDateString() === yest.toDateString()) return t("Yesterday");
  return fmtDate(d, { year: false });
};
const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const STEP_AT: Record<string, string[]> = {
  pending: [], approved: ["approvedAt"], picking: ["approvedAt", "invoicedAt"],
  delivery: ["approvedAt", "invoicedAt", "pickedAt"], delivered: ["approvedAt", "invoicedAt", "pickedAt", "deliveredAt"],
};

const ord = (ci: number, lines: [sku: string, qty: number][], stage: string, channel: string, priority: string, daysAgo: number, hour: number, min: number, driverIdx?: number) => {
  const c = SEED_CLIENTS[ci];
  const expanded = lines.map(([sku, qty]) => {
    const p = SEED_PRODUCTS.find(x => x.sku === sku);
    return { sku, qty, name: p?.name, price: p?.price || 0, vat: p?.vat };
  });
  const total = expanded.reduce((s, l) => s + l.price * l.qty, 0);
  const driver = driverIdx != null ? SEED_EMPLOYEES.filter(e => e.role === "driver")[driverIdx]?.name : null;
  const at = placedAt(daysAgo, hour, min);
  // Each step a couple of hours after the last, but not later than now.
  const steps: Record<string, string> = Object.fromEntries(STEP_AT[stage].map((k, i) => [k, new Date(Math.min(at.getTime() + (i + 1) * 2 * HOUR, Date.now())).toISOString()]));
  return {
    id: "", clientId: c.id, client: c, total: Math.round(total * 100) / 100, items: expanded.reduce((s, l) => s + l.qty, 0),
    // Delivered the day it was ordered; still open: due today (a new one tomorrow), so none shows as late.
    placed: shown(at), placedAt: at.toISOString(),
    deliveryDate: stage === "delivered" ? dayOf(at) : dayOf(new Date(Date.now() + (stage === "pending" ? DAY : 0))),
    channel, priority, stage, driver, lines: expanded,
    approvedAt: steps.approvedAt ?? null, invoicedAt: steps.invoicedAt ?? null, pickedAt: steps.pickedAt ?? null, deliveredAt: steps.deliveredAt ?? null,
  };
};

// What shops usually take: [shop, lines] patterns, reused for the history.
const BASKETS: [number, [string, number][]][] = [
  [0, [["BIR-001", 10], ["UJE-001", 20], ["PIJ-001", 6], ["USH-001", 3]]],
  [1, [["BIR-003", 6], ["KAF-001", 4], ["UJE-003", 4], ["LEN-002", 3]]],
  [2, [["VER-001", 6], ["BIR-001", 8], ["UJE-002", 10], ["ALK-001", 6]]],
  [3, [["BIR-002", 8], ["UJE-001", 24], ["TJE-001", 10], ["TJE-002", 6], ["USH-002", 4]]],
  [4, [["VER-001", 8], ["VER-002", 6], ["ALK-002", 6], ["UJE-002", 20], ["KAF-002", 4]]],
  [5, [["BIR-001", 5], ["PIJ-002", 8], ["UJE-001", 10]]],
  [6, [["KAF-001", 3], ["PIJ-001", 4], ["UJE-003", 3]]],
  [7, [["BIR-003", 10], ["UJE-001", 20], ["LEN-001", 6], ["TJE-001", 8]]],
  [8, [["BIR-001", 4], ["PIJ-001", 4], ["USH-001", 2], ["TJE-002", 4]]],
  [9, [["VER-001", 4], ["BIR-002", 6], ["UJE-002", 12], ["LEN-002", 4]]],
];
const CHANNELS = ["Portal", "Portal", "Phone", "Portal", "Email", "Portal", "Manual"];

const ORDERS_UNSORTED = [
  // Waiting at every step, so each role has work: new this morning, the rest from the last two days, all due today.
  ord(0, BASKETS[0][1], "pending",  "Portal", "Normal", 0, 8, 42),
  ord(4, BASKETS[4][1], "pending",  "Phone",  "High",   0, 9, 5),
  ord(6, BASKETS[6][1], "pending",  "Portal", "Normal", 0, 9, 31),
  ord(2, BASKETS[2][1], "approved", "Portal", "High",   1, 15, 50),
  ord(7, BASKETS[7][1], "approved", "Email",  "Normal", 1, 16, 12),
  ord(1, BASKETS[1][1], "picking",  "Portal", "Normal", 1, 11, 15),
  ord(9, BASKETS[9][1], "picking",  "Phone",  "Normal", 2, 12, 40),
  ord(3, BASKETS[3][1], "delivery", "Portal", "Normal", 2, 8, 20, 0),
  ord(5, BASKETS[5][1], "delivery", "Portal", "High",   2, 9, 5, 1),
  ord(8, BASKETS[8][1], "delivery", "Portal", "Normal", 2, 10, 30),
  // The two months before: delivered, two orders a working day, every shop in its rhythm.
  ...Array.from({ length: 60 }, (_, d) => d + 3)
    .filter(daysAgo => placedAt(daysAgo, 12, 0).getDay() !== 0)          // no deliveries on Sunday
    .flatMap(daysAgo => [0, 1].map(j => {
      const k = daysAgo * 2 + j;
      const [ci, lines] = BASKETS[(daysAgo * 3 + j * 7) % BASKETS.length];
      // A little variety in the quantities, the same every time the app starts.
      const varied: [string, number][] = lines.map(([sku, qty], n) => [sku, Math.max(1, qty + ((k + n) % 3) - 1)]);
      return ord(ci, varied, "delivered", CHANNELS[k % CHANNELS.length], k % 9 === 0 ? "High" : "Normal", daysAgo, 8 + ((k * 5) % 7), (k * 17) % 60, j);
    })),
];

// Oldest first, numbered in that order, as the server sends them (the lists show the newest on top).
const SEED_ORDERS = ORDERS_UNSORTED.sort((a, b) => a.placedAt.localeCompare(b.placedAt)).map((o, i) => ({ ...o, id: `ORD-${30101 + i}` }));

// What is still to pay: orders invoiced and on their way, those delivered in the
// last ten days (within the payment terms), and Kafe Diamond, which pays late
// (7-day terms): its deliveries of the last three weeks are open, some overdue.
const LATE_PAYER = "C-007";
const owes = (o: { stage: string; placedAt: string; clientId: string }) => {
  if (o.stage === "picking" || o.stage === "delivery") return true;
  if (o.stage !== "delivered") return false;
  const age = Date.now() - Date.parse(o.placedAt);
  return age < 10 * DAY || (o.clientId === LATE_PAYER && age < 21 * DAY);
};

// Stock held by orders still in the warehouse; what each shop owes.
const OPEN = new Set(["pending", "approved", "picking"]);
for (const p of SEED_PRODUCTS) p.reserved = SEED_ORDERS.filter(o => OPEN.has(o.stage)).reduce((s, o) => s + (o.lines.find(l => l.sku === p.sku)?.qty || 0), 0);
for (const c of SEED_CLIENTS) c.balance = Math.round(SEED_ORDERS.filter(o => o.clientId === c.id && owes(o)).reduce((s, o) => s + o.total, 0) * 100) / 100;

// ── INVOICES — one per invoiced order, numbered in the order they were issued ──
// The same shape as GET /invoices, so the dashboard's receivables and overdue
// read them like live ones; the offline Invoices screen shows the same.
const todayDay = dayOf(new Date());
const SEED_INVOICES = SEED_ORDERS.filter(o => o.invoicedAt)
  .sort((a, b) => String(a.invoicedAt).localeCompare(String(b.invoicedAt)))
  .map((o, i) => {
    const issued = new Date(String(o.invoicedAt));
    const due = dayOf(new Date(issued.getTime() + o.client.terms * DAY));
    const open = owes(o);
    return {
      id: `SINV-${i + 1}`, code: `INV-${issued.getFullYear()}-${String(i + 1).padStart(5, "0")}`, order_id: o.id, order_code: o.id,
      business_id: o.clientId, business_name: o.client.name, issue_date: dayOf(issued), due_date: due,
      total: o.total, amount_paid: open ? 0 : o.total, amount_credited: 0, balance: open ? o.total : 0,
      status: open ? "open" : "paid", overdue: open && due < todayDay,
    };
  })
  .reverse();
/** The sample invoice of an order (offline), or undefined before the finance step. */
const sampleInvoiceOf = (orderId: string) => SEED_INVOICES.find(i => i.order_id === orderId);

const SEED_DRIVERS  = SEED_EMPLOYEES.filter(e => e.role === "driver");
const lastAt = (stage: string) => [...SEED_ORDERS].reverse().find(o => o.stage === stage)?.id || "";
const SEED_ACTIVITY = [
  { who: "Arben Krasniqi", what: "approved",  obj: lastAt("approved"),  time: "9m ago"  },
  { who: "Blerta Gashi",   what: "invoiced",  obj: lastAt("picking"),   time: "32m ago" },
  { who: "Driton Hoxha",   what: "picked",    obj: lastAt("delivery"),  time: "1h ago"  },
  { who: "Valon Berisha",  what: "delivered", obj: lastAt("delivered"), time: "3h ago"  },
];

// Compute per-line VAT using each product's actual vat rate. Falls back to the
// workspace country's standard rate when the product lookup fails.
function computeOrderTotals(order: { lines?: { sku: string; price?: number; qty?: number }[] }, products?: { sku: string; vat?: number }[]) {
  let subtotal = 0, vatTotal = 0;
  for (const l of order.lines || []) {
    const p = (products || []).find(p => p.sku === l.sku);
    const rate = (p?.vat ?? standardVat()) / 100;
    const lineTotal = (l.price || 0) * (l.qty || 0);
    // Order line price is the sale price (VAT-inclusive in the prototype model).
    // Extract subtotal = line / (1 + rate); VAT portion = line − subtotal.
    const sub = lineTotal / (1 + rate);
    subtotal += sub;
    vatTotal += lineTotal - sub;
  }
  return { subtotal, vatTotal, total: subtotal + vatTotal };
}

// Shared transition logic — used by Owner Advance, role-specific advance, and
// dispatch. Centralises the picking → delivery stock decrement so no entry
// point can bypass it.
interface TransitionArgs { order: any; toStage?: string; products?: unknown; setProducts?: (fn: (prev: any[]) => any[]) => void; actorName?: string }
function applyOrderTransition({ order, toStage, products, setProducts, actorName }: TransitionArgs) {
  const fromStage = order.stage;
  const i = STAGES.findIndex(s => s.id === fromStage);
  const next = toStage || STAGES[Math.min(i + 1, STAGES.length - 1)].id;

  // picking → delivery: physically remove goods + clear reservation
  if (fromStage === "picking" && next === "delivery" && setProducts && order.lines) {
    setProducts(prev => prev.map(p => {
      const line = order.lines.find(l => l.sku === p.sku);
      if (!line) return p;
      return {
        ...p,
        stock: Math.max(0, (p.stock || 0) - line.qty),
        reserved: Math.max(0, (p.reserved || 0) - line.qty),
      };
    }));
  }

  // delivery → delivered: record driver name if it wasn't set yet
  const updates: { stage: string; driver?: string } = { stage: next };
  if (next === "delivery" && actorName && !order.driver) updates.driver = actorName;

  return updates;
}

export { SEED_CLIENTS, SEED_PRODUCTS, SEED_ORDERS, SEED_INVOICES, sampleInvoiceOf, SEED_DRIVERS, SEED_EMPLOYEES, SEED_ACTIVITY, STAGES, stageLabel, ROLE_OPTIONS, pickColor, applyOrderTransition, computeOrderTotals };
