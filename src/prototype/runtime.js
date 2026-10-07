// runtime.js — shared mutable app state that every screen can reach.
//
// The prototype used to keep these on `window`. They are runtime values (set
// while the app runs, not at import time), so they live here as plain module
// state instead: providers register an implementation, callers import a stable
// function that forwards to it (and is a no-op until something registers).

import { SEED_CLIENTS, SEED_PRODUCTS, SEED_ORDERS } from './data.jsx'

// Latest data lists. <App> overwrites these whenever its state changes;
// screens that aren't handed props read them from here.
export const current = {
  CLIENTS: SEED_CLIENTS,
  PRODUCTS: SEED_PRODUCTS,
  ORDERS: SEED_ORDERS,
}

// The mounted <App>'s live-backend handle: { live, reload, user }, or null.
export const mzApp = { current: null }

let toastImpl = null
let activityImpl = null
let commandPaletteImpl = null

/** Show a toast. Returns its id, or undefined if no <ToastHost> is mounted. */
export const toast = (msg, opts) => toastImpl?.(msg, opts)
/** Push an event into the activity drawer (no-op until it is mounted). */
export const activity = (msg, kind, who) => activityImpl?.(msg, kind, who)
/** Open the ⌘K command palette (no-op until <App> is mounted). */
export const openCommandPalette = () => commandPaletteImpl?.()

// Each register* returns an unregister function, for use as an effect cleanup.
const register = (set, get) => (fn) => { set(fn); return () => { if (get() === fn) set(null) } }
export const registerToast = register((fn) => { toastImpl = fn }, () => toastImpl)
export const registerActivity = register((fn) => { activityImpl = fn }, () => activityImpl)
export const registerCommandPalette = register((fn) => { commandPaletteImpl = fn }, () => commandPaletteImpl)

// The AI assistant talks to `window.claude` when the page is hosted somewhere
// that provides it; standalone, it gets a canned demo reply.
const demoClaude = { complete: async () => 'Demo mode — connect a real LLM endpoint to enable AI replies.' }
export const claude = () => window.claude ?? demoClaude
