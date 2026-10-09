// runtime.ts — shared mutable app state that every screen can reach.
//
// The prototype used to keep these on `window`. They are runtime values (set
// while the app runs, not at import time), so they live here as plain module
// state instead: providers register an implementation, callers import a stable
// function that forwards to it (and is a no-op until something registers).

import { SEED_CLIENTS, SEED_PRODUCTS, SEED_ORDERS } from './data.tsx'
import type { Business, Order, Product } from '../api.ts'

// Offline seed rows and live API rows share the fields the screens read.
type SeedProduct = (typeof SEED_PRODUCTS)[number] & { vat?: number }
export type AnyProduct = Product | SeedProduct
export type AnyOrder = Order | (typeof SEED_ORDERS)[number]
export type AnyBusiness = Business | (typeof SEED_CLIENTS)[number]

// Latest data lists. <App> overwrites these whenever its state changes;
// screens that aren't handed props read them from here.
export const current: { CLIENTS: AnyBusiness[]; PRODUCTS: AnyProduct[]; ORDERS: AnyOrder[] } = {
  CLIENTS: SEED_CLIENTS,
  PRODUCTS: SEED_PRODUCTS,
  ORDERS: SEED_ORDERS,
}

// The mounted <App>'s live-backend handle: { live, reload, user }, or null.
export interface AppHandle { live: boolean; reload: () => Promise<unknown>; user: { company?: string; [k: string]: unknown } | null }
export const mzApp: { current: AppHandle | null } = { current: null }

export interface ToastOptions {
  kind?: 'info' | 'ok' | 'warn' | 'danger'
  ttl?: number
  undo?: () => void
  action?: { label: string; fn: () => void }
}
type ToastFn = (msg: string, opts?: ToastOptions) => number
type ActivityFn = (msg: string, kind?: string, who?: string | null) => void

let toastImpl: ToastFn | null = null
let activityImpl: ActivityFn | null = null
let commandPaletteImpl: (() => void) | null = null

/** Show a toast. Returns its id, or undefined if no <ToastHost> is mounted. */
export const toast = (msg: string, opts?: ToastOptions) => toastImpl?.(msg, opts)
/** Push an event into the activity drawer (no-op until it is mounted). */
export const activity = (msg: string, kind?: string, who?: string | null) => activityImpl?.(msg, kind, who)
/** Open the ⌘K command palette (no-op until <App> is mounted). */
export const openCommandPalette = () => commandPaletteImpl?.()

// Each register* returns an unregister function, for use as an effect cleanup.
const register = <F>(set: (fn: F | null) => void, get: () => F | null) => (fn: F) => { set(fn); return () => { if (get() === fn) set(null) } }
export const registerToast = register<ToastFn>((fn) => { toastImpl = fn }, () => toastImpl)
export const registerActivity = register<ActivityFn>((fn) => { activityImpl = fn }, () => activityImpl)
export const registerCommandPalette = register<() => void>((fn) => { commandPaletteImpl = fn }, () => commandPaletteImpl)

// The AI assistant talks to `window.claude` when the page is hosted somewhere
// that provides it; standalone, it gets a canned demo reply.
interface ClaudeHost { complete(req: { messages: { role: string; content: string }[] }): Promise<string> }
declare global { interface Window { claude?: ClaudeHost } }
const demoClaude: ClaudeHost = { complete: async () => 'Demo mode — connect a real LLM endpoint to enable AI replies.' }
export const claude = (): ClaudeHost => window.claude ?? demoClaude
