// stock.ts — how much of a product a shop can order: what is on hand less what open orders hold.

/** On hand minus reserved by open orders, never below 0. A product with no stock figure counts as 0. */
export const availableOf = (p: { stock?: number; reserved?: number }): number =>
  Math.max(0, (p.stock || 0) - (p.reserved || 0))
