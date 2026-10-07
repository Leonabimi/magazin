// screens/warehouse-layout.ts — where each product lives in the warehouse.
// Products have no stored bin, so the layout is derived from the catalog:
// one aisle per category (A, B, C… alphabetically) and one bay per product
// inside it, by SKU. It is stable — a product is always in the same bay.

export interface Slot { sku: string; name: string; aisle: string; aisleName: string; bay: number; code: string }
export interface Aisle { letter: string; name: string; slots: Slot[] }

export function warehouseLayout(products: { sku: string; name: string; cat?: string }[]) {
  const cats = [...new Set(products.map(p => p.cat || 'Other'))].sort((a, b) => a.localeCompare(b));
  const aisles: Aisle[] = cats.map((name, i) => {
    const letter = i < 26 ? String.fromCharCode(65 + i) : `Z${i - 25}`;
    const slots = products.filter(p => (p.cat || 'Other') === name)
      .sort((a, b) => a.sku.localeCompare(b.sku))
      .map((p, j) => ({ sku: p.sku, name: p.name, aisle: letter, aisleName: name, bay: j + 1, code: `${letter}-${j + 1}` }));
    return { letter, name, slots };
  });
  const bySku = new Map<string, Slot>();
  aisles.forEach(a => a.slots.forEach(s => bySku.set(s.sku, s)));
  return { aisles, bySku };
}

/** Serpentine walk: aisle A front→back, aisle B back→front, … */
export function walkOrder<T extends { sku: string }>(lines: T[], bySku: Map<string, Slot>): (T & { slot: Slot | null })[] {
  const aisleIdx = (s: Slot) => s.aisle.charCodeAt(0) - 65 + (s.aisle.length > 1 ? 26 : 0);
  return lines.map(l => ({ ...l, slot: bySku.get(l.sku) || null })).sort((a, b) => {
    if (!a.slot || !b.slot) return a.slot ? -1 : b.slot ? 1 : 0;
    const ai = aisleIdx(a.slot), bi = aisleIdx(b.slot);
    if (ai !== bi) return ai - bi;
    return ai % 2 === 0 ? a.slot.bay - b.slot.bay : b.slot.bay - a.slot.bay;
  });
}
