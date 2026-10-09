// warehouse-layout.test.ts — aisles from categories, bays from SKUs, and the
// serpentine pick walk.
import { describe, expect, test } from 'vitest'
import { walkOrder, warehouseLayout } from './warehouse-layout.ts'

const products = [
  { sku: 'W-2', name: 'Water 1.5', cat: 'Water' },
  { sku: 'B-2', name: 'Peja can', cat: 'Beer' },
  { sku: 'W-1', name: 'Water 0.5', cat: 'Water' },
  { sku: 'B-1', name: 'Peja', cat: 'Beer' },
  { sku: 'X-1', name: 'Mystery' },
]

describe('warehouseLayout', () => {
  test('one aisle per category in alphabetical order, bays by SKU', () => {
    const { aisles, bySku } = warehouseLayout(products)
    expect(aisles.map((a) => `${a.letter}:${a.name}`)).toEqual(['A:Beer', 'B:Other', 'C:Water'])
    expect(aisles[0].slots.map((s) => s.code)).toEqual(['A-1', 'A-2'])
    expect(bySku.get('W-2')?.code).toBe('C-2')
    expect(bySku.get('X-1')?.aisleName).toBe('Other')
  })
  test('is stable: the same catalog gives the same bays', () => {
    expect(warehouseLayout([...products].reverse()).bySku.get('B-2')).toEqual(warehouseLayout(products).bySku.get('B-2'))
  })
})

describe('walkOrder', () => {
  test('aisle A front→back, aisle B back→front, unknown SKUs last', () => {
    const many = [
      ...products,
      { sku: 'O-1', name: 'o1', cat: 'Other' }, { sku: 'O-2', name: 'o2', cat: 'Other' },
    ]
    const { bySku } = warehouseLayout(many)
    const walk = walkOrder([{ sku: 'zzz' }, { sku: 'O-1' }, { sku: 'B-2' }, { sku: 'O-2' }, { sku: 'B-1' }, { sku: 'W-1' }], bySku)
    expect(walk.map((l) => l.slot?.code ?? l.sku)).toEqual(['A-1', 'A-2', 'B-2', 'B-1', 'C-1', 'zzz'])
  })
})
