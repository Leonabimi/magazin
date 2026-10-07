// types.ts — shapes the screens work with.
//
// Each list can hold offline seed rows (data.tsx) or live rows from the API
// adapters (api.ts). These interfaces describe the fields screens read: the
// ones both sources always have are required, the rest are optional.

import type * as React from 'react'

/** A React state setter, as passed down from <App>. */
export type Setter<T> = React.Dispatch<React.SetStateAction<T>>

export interface UIProduct {
  sku: string
  name: string
  cat: string
  price: number
  stock: number
  reserved: number
  par: number
  id?: string
  available?: number
  vat?: number
  cost?: number
  brand?: string
  supplier?: string
  volume?: string
  unit?: string
  description?: string
  barcode?: string
  abv?: number
  reorderQty?: number
  minOrder?: number
  unitsPerCase?: number
  active?: boolean
  featured?: boolean
  perishable?: boolean
  requiresAge?: boolean
  image?: string
  createdAt?: string | null
  updatedAt?: string | null
}

export interface UIBusiness {
  id: string
  name: string
  city: string
  tier: string
  limit: number
  color: string
  code?: string
  contact?: string
  email?: string
  phone?: string
  address?: string
  notes?: string
  balance?: number
  usedCredit?: number
  paymentTerms?: number
}

export interface UIOrderLine {
  sku: string
  qty: number
  price: number
  name?: string
}

export interface UIOrder {
  id: string
  clientId: string
  client: Pick<UIBusiness, 'id' | 'name'> & Partial<UIBusiness>
  total: number
  items: number
  placed: string
  channel: string
  priority: string
  stage: string
  lines: UIOrderLine[]
  apiId?: string
  placedAt?: string | null
  driver?: string | null
}

export interface Employee {
  id: string
  name: string
  email: string
  role: string
  phone: string
  joined: string
  color?: string
  userId?: string
}

/** The signed-in person, as built by the login screen (live or offline demo). */
export interface SessionUser {
  type: 'owner' | 'staff' | 'client'
  email: string
  live?: boolean
  tour?: boolean
  role?: string | null
  permissions?: string[]
  name?: string
  company?: string
  biz?: Pick<UIBusiness, 'id' | 'name'> & Partial<UIBusiness>
  emp?: Pick<Employee, 'name' | 'email'> & Partial<Employee>
}

/** Message from anything thrown — Error, ApiError, or a stray value. */
export const errorMessage = (ex: unknown, fallback = 'Something went wrong') =>
  ex instanceof Error && ex.message ? ex.message : fallback

/** One line in the client portal's cart. */
export interface CartLine {
  sku: string
  qty: number
}
