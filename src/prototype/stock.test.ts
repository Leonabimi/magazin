// stock.test.ts — what a shop can order: on hand less reserved.
import { describe, expect, test } from 'vitest'
import { availableOf } from './stock.ts'

describe('availableOf', () => {
  test('on hand less what open orders hold', () => {
    expect(availableOf({ stock: 160, reserved: 2 })).toBe(158)
    expect(availableOf({ stock: 12, reserved: 0 })).toBe(12)
  })
  test('never below zero, and a missing figure counts as 0', () => {
    expect(availableOf({ stock: 5, reserved: 9 })).toBe(0)
    expect(availableOf({ stock: 8 })).toBe(8)
    expect(availableOf({})).toBe(0)
  })
})
