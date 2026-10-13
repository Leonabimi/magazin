// data.tsx — rich seed data for demos: Iberia-themed beverage distribution

import { standardVat } from './country.ts'
import { t } from '../i18n.ts'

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

// ── EMPLOYEES ───────────────────────────────────────────────
const SEED_EMPLOYEES = [
  { id: "EMP-01", name: "Marta Vidal",    email: "marta@leon.es",    role: "manager",   phone: "+34 612 884 201", joined: "Mar 2023", color: ROLE_OPTIONS[0].color },
  { id: "EMP-02", name: "Jordi Romeu",    email: "jordi@leon.es",    role: "manager",   phone: "+34 612 884 202", joined: "Aug 2023", color: ROLE_OPTIONS[0].color },
  { id: "EMP-03", name: "Núria Bosch",    email: "nuria@leon.es",    role: "finance",   phone: "+34 612 884 203", joined: "Jan 2022", color: ROLE_OPTIONS[1].color },
  { id: "EMP-04", name: "Pau Castells",   email: "pau@leon.es",      role: "finance",   phone: "+34 612 884 204", joined: "Sep 2024", color: ROLE_OPTIONS[1].color },
  { id: "EMP-05", name: "Sergi Domènech", email: "sergi@leon.es",    role: "warehouse", phone: "+34 612 884 205", joined: "Feb 2023", color: ROLE_OPTIONS[2].color },
  { id: "EMP-06", name: "Lola Ferrer",    email: "lola@leon.es",     role: "warehouse", phone: "+34 612 884 206", joined: "Jun 2024", color: ROLE_OPTIONS[2].color },
  { id: "EMP-07", name: "Quim Roca",      email: "quim@leon.es",     role: "warehouse", phone: "+34 612 884 207", joined: "Nov 2023", color: ROLE_OPTIONS[2].color },
  { id: "EMP-08", name: "Andreu Mas",     email: "andreu@leon.es",   role: "driver",    phone: "+34 612 884 208", joined: "Apr 2023", color: ROLE_OPTIONS[3].color },
  { id: "EMP-09", name: "Ivet Soler",     email: "ivet@leon.es",     role: "driver",    phone: "+34 612 884 209", joined: "Jul 2024", color: ROLE_OPTIONS[3].color },
  { id: "EMP-10", name: "Marc Puigdellívol", email: "marc@leon.es",  role: "driver",    phone: "+34 612 884 210", joined: "Oct 2022", color: ROLE_OPTIONS[3].color },
];

// ── BUSINESSES (clients) ────────────────────────────────────
const SEED_CLIENTS = [
  { id: "C-001", name: "Bar Cremat",         city: "Barcelona", tier: "Gold",     contact: "Aleix Marí",     email: "aleix@barcremat.com",     limit: 12000, color: pickColor(0) },
  { id: "C-002", name: "El Xampanyet",       city: "Barcelona", tier: "Platinum", contact: "Rosa Casals",    email: "rosa@xampanyet.cat",      limit: 25000, color: pickColor(1) },
  { id: "C-003", name: "Tapas del Born",     city: "Barcelona", tier: "Silver",   contact: "Pol Aragó",      email: "pol@tapasborn.com",       limit: 8000,  color: pickColor(2) },
  { id: "C-004", name: "Hotel Casa Llotja",  city: "Barcelona", tier: "Platinum", contact: "Carla Vidal",    email: "carla@casallotja.com",    limit: 35000, color: pickColor(3) },
  { id: "C-005", name: "Cervecería Lluna",   city: "Sabadell",  tier: "Gold",     contact: "Berta Tomàs",    email: "berta@lluna.es",          limit: 15000, color: pickColor(4) },
  { id: "C-006", name: "Restaurant Mar i Cel", city: "Sitges",  tier: "Gold",     contact: "Genís Roca",     email: "genis@maricel.cat",       limit: 14000, color: pickColor(5) },
  { id: "C-007", name: "Bodega Sant Antoni", city: "Barcelona", tier: "Silver",   contact: "Ferran Llull",   email: "ferran@santantoni.es",    limit: 9000,  color: pickColor(6) },
  { id: "C-008", name: "Café Granada",       city: "Granollers",tier: "Bronze",   contact: "Marina Vila",    email: "marina@cafegranada.es",   limit: 4500,  color: pickColor(7) },
  { id: "C-009", name: "Vermutería Reina",   city: "Badalona",  tier: "Gold",     contact: "Joana Riera",    email: "joana@vermutreina.com",   limit: 11000, color: pickColor(8) },
  { id: "C-010", name: "Hotel Solana",       city: "Castelldefels", tier: "Gold", contact: "Èric Pons",      email: "eric@solana.com",         limit: 16000, color: pickColor(0) },
  { id: "C-011", name: "Bar Cinquè",         city: "Terrassa",  tier: "Bronze",   contact: "Naia Ortiz",     email: "naia@cinque.cat",         limit: 3500,  color: pickColor(1) },
  { id: "C-012", name: "Marisquería Atún",   city: "Mataró",    tier: "Silver",   contact: "Toni Bargalló",  email: "toni@atun.es",            limit: 7500,  color: pickColor(2) },
];

// ── PRODUCTS (catalog) ──────────────────────────────────────
// price includes VAT (the 18% standard rate here); cost doesn't: it is what the
// distributor pays its supplier before VAT (margin.ts).
const SEED_PRODUCTS = [
  { sku: "BEV-1001", name: "Estrella Damm 33cl × 24",     cat: "Beer",      price: 18.40, cost: 13.10, stock: 480, reserved: 64, par: 200 },
  { sku: "BEV-1002", name: "Moritz Epidor 33cl × 24",     cat: "Beer",      price: 22.10, cost: 15.55, stock: 312, reserved: 48, par: 180 },
  { sku: "BEV-1003", name: "Inedit Damm 75cl × 6",        cat: "Beer",      price: 28.90, cost: 19.60, stock: 96,  reserved: 12, par: 60  },
  { sku: "BEV-1004", name: "Voll Damm 33cl × 24",         cat: "Beer",      price: 24.60, cost: 17.30, stock: 220, reserved: 24, par: 120 },
  { sku: "WIN-2001", name: "Cava Recaredo Brut Nature",   cat: "Wine",      price: 16.50, cost: 10.60, stock: 144, reserved: 18, par: 80  },
  { sku: "WIN-2002", name: "Vi Negre Penedès 75cl",       cat: "Wine",      price: 11.20, cost: 7.30, stock: 210, reserved: 30, par: 100 },
  { sku: "WIN-2003", name: "Albariño Rías Baixas 75cl",   cat: "Wine",      price: 13.80, cost: 9.10, stock: 168, reserved: 12, par: 80  },
  { sku: "WIN-2004", name: "Rioja Crianza 75cl",          cat: "Wine",      price: 10.90, cost: 7.20, stock: 252, reserved: 36, par: 120 },
  { sku: "SPR-3001", name: "Aperol 70cl",                 cat: "Spirits",   price: 14.20, cost: 9.85, stock: 84,  reserved: 6,  par: 40  },
  { sku: "SPR-3002", name: "Campari 70cl",                cat: "Spirits",   price: 16.80, cost: 11.65, stock: 72,  reserved: 6,  par: 40  },
  { sku: "SPR-3003", name: "Vermut Negre Yzaguirre 1L",   cat: "Spirits",   price: 9.40, cost: 6.20,  stock: 156, reserved: 24, par: 80  },
  { sku: "SPR-3004", name: "Ginebra Beefeater 1L",        cat: "Spirits",   price: 19.80, cost: 13.90, stock: 92,  reserved: 8,  par: 50  },
  { sku: "WAT-4001", name: "Aigua Vichy Catalan 1L × 12", cat: "Water",     price: 8.70, cost: 5.75,  stock: 540, reserved: 80, par: 240 },
  { sku: "WAT-4002", name: "Aigua Veri 50cl × 24",        cat: "Water",     price: 6.20, cost: 4.10,  stock: 720, reserved: 96, par: 300 },
  { sku: "WAT-4003", name: "Tònica Schweppes 20cl × 24",  cat: "Water",     price: 12.40, cost: 8.40, stock: 432, reserved: 72, par: 240 },
  { sku: "SFT-5001", name: "Coca-Cola 33cl × 24",         cat: "Soft drinks", price: 14.80, cost: 10.65, stock: 612, reserved: 96, par: 320 },
  { sku: "SFT-5002", name: "Cacaolat 200ml × 24",         cat: "Soft drinks", price: 11.40, cost: 7.90, stock: 288, reserved: 48, par: 160 },
  { sku: "SFT-5003", name: "Fanta Llimona 33cl × 24",     cat: "Soft drinks", price: 13.20, cost: 9.50, stock: 360, reserved: 60, par: 200 },
  { sku: "COF-6001", name: "Cafè Saula molt 250g",        cat: "Coffee",    price: 5.60, cost: 3.55,  stock: 180, reserved: 12, par: 100 },
  { sku: "COF-6002", name: "Cafè Saula gra 1kg",          cat: "Coffee",    price: 18.90, cost: 12.00, stock: 96,  reserved: 8,  par: 60  },
  { sku: "SNK-7001", name: "Patates Vicente Vidal 130g × 20", cat: "Snacks", price: 14.20, cost: 9.00, stock: 240, reserved: 32, par: 120 },
  { sku: "SNK-7002", name: "Olives Gordal Caixa 2.5kg",   cat: "Snacks",    price: 16.40, cost: 10.55, stock: 48,  reserved: 6,  par: 30  },
];

// ── ORDERS — varied stages, times, priorities ───────────────
const ord = (id: string, ci: number, lines: [sku: string, qty: number][], stage: string, channel: string, priority: string, placed: string, driverIdx?: number) => {
  const c = SEED_CLIENTS[ci];
  const expanded = lines.map(([sku, qty]) => {
    const p = SEED_PRODUCTS.find(x => x.sku === sku);
    return { sku, qty, name: p?.name, price: p?.price || 0 };
  });
  const total = expanded.reduce((s, l) => s + l.price * l.qty, 0);
  const driver = driverIdx != null ? SEED_EMPLOYEES.filter(e => e.role === "driver")[driverIdx]?.name : null;
  return { id, clientId: c.id, client: c, total: Math.round(total * 100) / 100, items: expanded.reduce((s,l)=>s+l.qty,0), placed, channel, priority, stage, driver, lines: expanded };
};

const SEED_ORDERS = [
  ord("ORD-30101", 0, [["BEV-1001",4],["WAT-4001",2],["SFT-5001",3]],   "pending",   "Portal", "Normal", "08:42"),
  ord("ORD-30102", 3, [["BEV-1001",12],["WIN-2001",6],["SPR-3003",4],["WAT-4001",8]], "pending", "Portal", "High", "08:58"),
  ord("ORD-30103", 1, [["WIN-2001",10],["WIN-2003",8],["SPR-3001",4]],  "pending",   "Portal", "Normal", "09:14"),
  ord("ORD-30104", 4, [["BEV-1002",6],["SPR-3003",6]],                   "pending",   "Phone",  "Normal", "09:21"),

  ord("ORD-30105", 2, [["BEV-1001",3],["WAT-4002",4]],                   "approved",  "Portal", "Normal", "09:33"),
  ord("ORD-30106", 8, [["SPR-3001",4],["SPR-3002",4],["WAT-4003",6]],    "approved",  "Portal", "High",   "09:48"),
  ord("ORD-30107", 5, [["WIN-2002",8],["BEV-1004",4]],                   "approved",  "Email",  "Normal", "09:52"),

  ord("ORD-30108", 6, [["BEV-1001",6],["SFT-5001",4],["SNK-7001",3]],    "picking",   "Portal", "Normal", "10:04"),
  ord("ORD-30109", 9, [["WIN-2004",10],["WIN-2001",6],["BEV-1003",4]],   "picking",   "Portal", "High",   "10:18"),
  ord("ORD-30110", 11,[["BEV-1001",2],["SFT-5003",2]],                    "picking",   "Phone",  "Normal", "10:24"),

  ord("ORD-30111", 7, [["BEV-1001",3],["WAT-4001",4],["COF-6001",2]],    "delivery",  "Portal", "Normal", "10:35", 0),
  ord("ORD-30112", 10,[["BEV-1002",4],["SPR-3003",3],["SNK-7002",2]],    "delivery",  "Portal", "Normal", "10:42", 1),
  ord("ORD-30113", 0, [["WIN-2002",6],["BEV-1004",3]],                   "delivery",  "Portal", "High",   "10:50", 2),

  ord("ORD-30114", 1, [["BEV-1001",8],["WAT-4001",4],["SFT-5001",6]],    "delivered", "Portal", "Normal", "Yesterday", 0),
  ord("ORD-30115", 3, [["WIN-2001",12],["SPR-3003",6]],                  "delivered", "Portal", "Normal", "Yesterday", 1),
  ord("ORD-30116", 4, [["BEV-1001",6],["BEV-1002",4]],                   "delivered", "Email",  "Normal", "Yesterday", 2),
  ord("ORD-30117", 6, [["BEV-1003",4],["WIN-2001",6]],                   "delivered", "Portal", "Normal", "2 days ago", 0),
  ord("ORD-30118", 2, [["BEV-1001",4],["WAT-4002",6]],                   "delivered", "Portal", "Normal", "2 days ago", 1),
];

const SEED_DRIVERS  = SEED_EMPLOYEES.filter(e => e.role === "driver");
const SEED_ACTIVITY = [
  { who: "Marta Vidal",   what: "approved",  obj: "ORD-30105", time: "9m ago"  },
  { who: "Núria Bosch",   what: "invoiced",  obj: "ORD-30114", time: "32m ago" },
  { who: "Sergi Domènech",what: "picked",    obj: "ORD-30108", time: "1h ago"  },
  { who: "Andreu Mas",    what: "delivered", obj: "ORD-30117", time: "3h ago"  },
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

export { SEED_CLIENTS, SEED_PRODUCTS, SEED_ORDERS, SEED_DRIVERS, SEED_EMPLOYEES, SEED_ACTIVITY, STAGES, stageLabel, ROLE_OPTIONS, pickColor, applyOrderTransition, computeOrderTotals };
