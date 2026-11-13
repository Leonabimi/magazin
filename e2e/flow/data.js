// flow/data.js — the made-up Kosovo distributor the full-flow run builds:
// its catalog (typed into the form, imported from a CSV, added by the
// manager) and the shops it supplies. Prices include VAT, costs don't.

/** Typed into the Owner's product form. `priceTyped` uses a decimal comma, as people in Kosovo type it. */
export const FORM_PRODUCTS = [
  { sku: 'PEJA-50', name: 'Birra Peja 0.5L × 20', cat: 'Beer', unit: 'case', upc: 20, volume: '0.5L', cost: 11.2, price: 16.8, priceTyped: '16,80', vat: 18, stock: 200, par: 40, barcode: '2000000000015', returnable: true, deposit: '3,00', brand: 'Birra Peja' },
  { sku: 'RUG-05', name: 'Ujë Rugove 0.5L × 12', cat: 'Water', unit: 'case', upc: 12, volume: '0.5L', cost: 2.1, price: 3.6, priceTyped: '3,60', vat: 8, stock: 300, par: 60, barcode: '2000000000022', brand: 'Rugove' },
  { sku: 'RAKI-07', name: 'Raki Rrushi 0.7L', cat: 'Spirits', unit: 'bottle', upc: 6, volume: '0.7L', cost: 5.8, price: 9.9, priceTyped: '9,90', vat: 18, stock: 60, par: 10 },
  { sku: 'PEJA-KEG', name: 'Birra Peja fuçi 30L', cat: 'Beer', unit: 'keg', upc: 1, volume: '30L', cost: 42, price: 65, priceTyped: '65', vat: 18, stock: 20, par: 5, returnable: true, deposit: '25' },
  { sku: 'PROMO-GL', name: 'Gota Peja promo × 6', cat: 'Other', unit: 'box', upc: 6, volume: '', cost: 1, price: 2, priceTyped: '2,00', vat: 0, stock: 100, par: 0 },
]

/** Imported from a CSV with Albanian column names. */
export const CSV_PRODUCTS = [
  { sku: 'COCA-33', name: 'Coca-Cola 0.33L × 24', cat: 'Soft drinks', price: 13.2, vat: 18, cost: 9, stock: 120, par: 24, unit: 'case', upc: 24, brand: 'Coca-Cola', volume: '0.33L' },
  { sku: 'FANTA-33', name: 'Fanta Portokall 0.33L × 24', cat: 'Soft drinks', price: 12.6, vat: 18, cost: 8.6, stock: 90, par: 24, unit: 'case', upc: 24, brand: 'Fanta', volume: '0.33L' },
  { sku: 'FRU-1L', name: 'Lëng Frutti Mollë 1L × 6', cat: 'Juice', price: 7.2, vat: 18, cost: 4.5, stock: 80, par: 20, unit: 'case', upc: 6, brand: 'Frutti', volume: '1L' },
  { sku: 'SC-RED', name: 'Verë Stone Castle e kuqe 0.75L', cat: 'Wine', price: 7.5, vat: 18, cost: 4.2, stock: 48, par: 12, unit: 'bottle', upc: 6, brand: 'Stone Castle', volume: '0.75L' },
]

/** Added by the General Manager from Product catalog. */
export const GM_PRODUCT = { sku: 'ESP-1KG', name: 'Kafe Espresso kokrra 1kg', cat: 'Coffee & Tea', unit: 'bag', price: 18, priceTyped: '18', vat: 18, cost: 12, stock: 30, par: 8 }

export const ALL_SKUS = [...FORM_PRODUCTS, ...CSV_PRODUCTS, GM_PRODUCT].map((p) => p.sku)

/** The CSV a person would save from Excel: Albanian headers, semicolons, decimal commas. */
export function catalogCsv(rows) {
  const head = ['kodi', 'emri', 'kategoria', 'çmimi me tvsh', 'tvsh', 'kosto pa tvsh', 'stoku', 'minimumi', 'njësia', 'njësi për arkë', 'marka', 'vëllimi']
  const dec = (n) => String(n).replace('.', ',')
  return [head, ...rows.map((p) => [p.sku, p.name, p.cat, dec(p.price), p.vat, dec(p.cost), p.stock, p.par, p.unit, p.upc, p.brand, p.volume])]
    .map((r) => r.map((c) => (/[;"\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c)).join(';')).join('\r\n') + '\r\n'
}

/** Net of VAT, as margin.ts works it out. */
export const net = (price, vat) => price / (1 + vat / 100)

/** The shops the Owner adds (Businesses → Add business). Cities matter: drivers have zones. */
export const SHOPS = {
  liria: {
    name: 'Kafe Liria', city: 'Prishtinë', contact: 'Liridon Berisha', email: 'liria@dardania.test', phone: '+383 44 300 001',
    address: 'Rr. Agim Ramadani 5, 10000 Prishtinë', nui: '810000001', vatNumber: '330000001', kind: 'business', tier: 'Gold', limit: 5000, terms: 30,
    logins: [
      { name: 'Liridon Berisha', email: 'liria@dardania.test', password: 'Liria-2026!' },
      { name: 'Blerina Berisha', email: 'porosi.liria@dardania.test', password: 'Porosi-Liria-2026', invite: true },
    ],
  },
  teura: {
    name: 'Restorant Te Ura', city: 'Prizren', contact: 'Arta Krasniqi', email: 'teura@dardania.test', phone: '+383 44 300 002',
    address: 'Shadërvan 3, 20000 Prizren', nui: '810000002', kind: 'business', tier: 'Silver', limit: 3000, terms: 14,
    logins: [{ name: 'Arta Krasniqi', email: 'teura@dardania.test', password: 'TeUra-2026!', invite: true }],
  },
  fresku: {
    name: 'Market Fresku', city: 'Pejë', contact: 'Besa Hoxha', email: 'fresku@dardania.test', phone: '+383 44 300 003',
    address: 'Rr. Mbretëresha Teuta 8, 30000 Pejë', nui: '810000003', kind: 'business', tier: 'Bronze', limit: 2000, terms: 0,
    logins: [{ name: 'Besa Hoxha', email: 'fresku@dardania.test', password: 'Fresku-2026!' }],
  },
  agim: {
    name: 'Agim Kelmendi', city: 'Prishtinë', contact: 'Agim Kelmendi', email: '', phone: '+383 49 555 010',
    address: 'Lagjja Dardania, Blloku 3, Prishtinë', nui: '', kind: 'consumer', tier: 'Bronze', limit: 0, terms: 0, logins: [],
  },
}

/** Added by the General Manager from the staff portal; Finance sets its credit. */
export const GM_SHOP = { name: 'Hotel Ari', city: 'Gjakovë', contact: 'Ilir Ademi', email: 'hotel.ari@dardania.test', address: 'Rr. Nëna Terezë 1, Gjakovë', nui: '810000005', tier: 'Silver' }

/** List price less a percentage, to the cent (as promotions.ts rounds it). */
export const disc = (price, pct) => Math.round((price * (1 - pct / 100) + Number.EPSILON) * 100) / 100
/** Sums line totals to the cent. */
export const total = (lines) => Math.round(lines.reduce((s, l) => s + l.unit * l.qty, 0) * 100) / 100
