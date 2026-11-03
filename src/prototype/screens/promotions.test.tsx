// @vitest-environment jsdom
// promotions.test.tsx — the Owner's Promotions screen: the list, pause,
// creating one with exactly what the server needs, and editing one.
import { afterEach, describe, expect, test, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import api, { ApiError } from '../../api.ts'
import { registerToast } from '../runtime.ts'
import type { Product, Promotion } from '../../api.ts'
import { PromotionsScreen } from './promotions.tsx'

afterEach(() => { cleanup(); vi.restoreAllMocks() })

const products = [
  { id: 'p1', sku: 'BIR-001', name: 'Birra Peja 0.5L × 20', cat: 'Beer', price: 14.4 },
  { id: 'p2', sku: 'UJE-001', name: 'Ujë Rugove 0.5L × 12', cat: 'Water', price: 3.6 },
] as Product[]
const peja: Promotion = { id: 'x1', name: 'Peja 10+', productId: 'p1', productName: 'Birra Peja 0.5L × 20', category: null, minQty: 10, discountPct: 8, tiers: [], startsOn: null, endsOn: null, active: true }

describe('Promotions screen', () => {
  test('lists promotions with their rule and target; pause calls the API', async () => {
    vi.spyOn(api, 'promotions').mockResolvedValue([peja, { ...peja, id: 'x2', name: 'Gold', productId: null, productName: null, minQty: 1, discountPct: 2, tiers: ['Gold'] }])
    const update = vi.spyOn(api, 'updatePromotion').mockResolvedValue({ ...peja, active: false })
    render(<PromotionsScreen products={products} live />)
    expect(await screen.findByText('10+ → −8%')).toBeTruthy()
    expect(screen.getByText('−2%')).toBeTruthy()
    expect(screen.getByText(/Whole catalog · Gold/)).toBeTruthy()
    fireEvent.click(screen.getAllByRole('button', { name: 'Pause' })[0])
    await waitFor(() => expect(update).toHaveBeenCalledWith('x1', { active: false }))
  })

  test('creates a category promotion for two tiers, with a live price example', async () => {
    vi.spyOn(api, 'promotions').mockResolvedValue([])
    const create = vi.spyOn(api, 'createPromotion').mockResolvedValue(peja)
    render(<PromotionsScreen products={products} live />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'New promotion' }))[0])
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Water 20+' } })
    fireEvent.click(screen.getByRole('button', { name: 'A category' }))
    fireEvent.change(screen.getByLabelText('Category'), { target: { value: 'Water' } })
    fireEvent.change(screen.getByLabelText('From quantity'), { target: { value: '20' } })
    fireEvent.change(screen.getByLabelText('Discount (%)'), { target: { value: '5,5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Gold' }))
    fireEvent.click(screen.getByRole('button', { name: 'Platinum' }))
    expect(screen.getByText(/Ujë Rugove 0.5L × 12: €3.60 → €3.40 from 20 units/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(create).toHaveBeenCalledWith({
      name: 'Water 20+', productId: null, category: 'Water', minQty: 20, discountPct: 5.5, tiers: ['Gold', 'Platinum'], startsOn: null, endsOn: null,
    }))
  })

  test('a product promotion cannot be saved until the product is picked', async () => {
    vi.spyOn(api, 'promotions').mockResolvedValue([])
    render(<PromotionsScreen products={products} live />)
    fireEvent.click((await screen.findAllByRole('button', { name: 'New promotion' }))[0])
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'x' } })
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement
    expect(save.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Product'), { target: { value: 'p1' } })
    expect(save.disabled).toBe(false)
  })

  test('editing a whole-catalog promotion opens it as the whole catalog and saves it unchanged', async () => {
    const all: Promotion = { ...peja, id: 'x3', name: 'Everything 50+', productId: null, productName: null, minQty: 50, discountPct: 3 }
    vi.spyOn(api, 'promotions').mockResolvedValue([all])
    const update = vi.spyOn(api, 'updatePromotion').mockResolvedValue(all)
    render(<PromotionsScreen products={products} live />)
    fireEvent.click(await screen.findByRole('button', { name: 'Edit' }))
    expect(screen.getByRole('button', { name: 'Whole catalog' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('button', { name: 'One product' }).getAttribute('aria-pressed')).toBe('false')
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement
    expect(save.disabled).toBe(false)
    fireEvent.click(save)
    await waitFor(() => expect(update).toHaveBeenCalledWith('x3', expect.objectContaining({ productId: null, category: null, minQty: 50, discountPct: 3 })))
  })
})

describe('Promotions: refusals', () => {
  test('a pause, a removal and a save the server refuses are said in words; a removal can be called off', async () => {
    const said: string[] = []
    const off = registerToast((m: string) => { said.push(m); return 1 })
    vi.spyOn(api, 'promotions').mockResolvedValue([peja])
    vi.spyOn(api, 'updatePromotion').mockRejectedValue(new ApiError(403, 'FORBIDDEN', 'missing permission prm.manage'))
    const del = vi.spyOn(api, 'deletePromotion').mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'promotion not found'))
    const ask = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true)
    render(<PromotionsScreen products={products} live />)
    fireEvent.click(await screen.findByRole('button', { name: 'Pause' }))
    await waitFor(() => expect(said).toEqual(['missing permission prm.manage']))
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(ask).toHaveBeenCalledTimes(1)
    expect(del).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(said).toEqual(['missing permission prm.manage', 'promotion not found']))
    // Saving: the reason shows in the dialog, which stays open.
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }))
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('missing permission prm.manage')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy()
    off()
  })
})
