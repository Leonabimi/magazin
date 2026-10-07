// rows.gen.ts — GENERATED from schema.sql by scripts/gen-row-types.ts.
// Do not edit by hand: change schema.sql, then run `npm run gen:rows`.

/** Row of `workspaces`. */
export interface WorkspaceRow {
  id: string
  name: string
  vat_id: string | null
  address: string | null
  iban: string | null
  owner_user_id: string | null
  created_at: string
  updated_at: string
}

/** Row of `users`. */
export interface UserRow {
  id: string
  email: string
  password_hash: string
  name: string
  phone: string | null
  avatar_color: string | null
  last_login_at: string | null
  created_at: string
}

/** Row of `workspace_members`. */
export interface MemberRow {
  id: string
  workspace_id: string
  user_id: string
  member_type: 'owner' | 'employee' | 'client_user'
  role_key: string | null
  business_id: string | null
  status: 'invited' | 'active' | 'disabled'
  phone: string | null
  invited_at: string
  joined_at: string | null
}

/** Row of `businesses`. */
export interface BusinessRow {
  id: string
  workspace_id: string
  code: string
  name: string
  city: string
  address: string | null
  contact_name: string | null
  email: string | null
  phone: string | null
  tier: string
  credit_limit: number
  balance: number
  payment_terms_days: number
  color: string | null
  notes: string | null
  status: 'active' | 'on_hold' | 'archived'
  deleted_at: string | null
  created_at: string
  updated_at: string
}

/** Row of `products`. */
export interface ProductRow {
  id: string
  workspace_id: string
  sku: string
  name: string
  brand: string | null
  supplier: string | null
  category: string | null
  description: string | null
  image_url: string | null
  barcode: string | null
  abv: number | null
  unit: string
  units_per_case: number
  volume: string | null
  cost_price: number | null
  sale_price: number
  vat_rate: number
  min_order_qty: number
  reorder_qty: number
  par_level: number
  weight_kg: number | null
  width_cm: number | null
  height_cm: number | null
  depth_cm: number | null
  active: number
  featured: number
  perishable: number
  age_restricted: number
  on_hand: number
  reserved: number
  deleted_at: string | null
  created_at: string
  updated_at: string
}

/** Row of `inventory_movements`. */
export interface InventoryMovementRow {
  id: string
  workspace_id: string
  product_id: string
  kind: 'receive' | 'reserve' | 'release' | 'pick' | 'adjust' | 'writeoff' | 'return'
  on_hand_delta: number
  reserved_delta: number
  ref_type: string | null
  ref_id: string | null
  performed_by: string | null
  note: string | null
  at: string
}

/** Row of `orders`. */
export interface OrderRow {
  id: string
  workspace_id: string
  code: string
  business_id: string
  channel: 'Portal' | 'Phone' | 'Email' | 'Manual'
  priority: 'Low' | 'Normal' | 'High'
  stage: 'pending' | 'approved' | 'picking' | 'delivery' | 'delivered' | 'cancelled'
  notes: string | null
  subtotal: number
  vat_total: number
  total: number
  placed_at: string
  approved_by: string | null
  approved_at: string | null
  invoiced_by: string | null
  invoiced_at: string | null
  picked_by: string | null
  picked_at: string | null
  driver_user_id: string | null
  delivered_at: string | null
  cancelled_by: string | null
  cancelled_at: string | null
  cancel_reason: string | null
}

/** Row of `order_lines`. */
export interface OrderLineRow {
  id: string
  order_id: string
  product_id: string
  sku: string
  name_at_purchase: string
  qty: number
  unit_price: number
  vat_rate: number
  line_total: number
}

/** Row of `order_events`. */
export interface OrderEventRow {
  id: string
  order_id: string
  actor_user_id: string | null
  kind: string
  from_stage: string | null
  to_stage: string | null
  payload: string | null
  at: string
}

/** Row of `invoices`. */
export interface InvoiceRow {
  id: string
  workspace_id: string
  code: string
  business_id: string
  order_id: string | null
  status: 'draft' | 'open' | 'paid' | 'void'
  issue_date: string | null
  due_date: string | null
  subtotal: number
  vat_total: number
  total: number
  amount_paid: number
  created_at: string
}

/** Row of `payments`. */
export interface PaymentRow {
  id: string
  workspace_id: string
  invoice_id: string | null
  business_id: string
  method: string
  amount: number
  received_on: string
  reference: string | null
  recorded_by: string | null
  created_at: string
}

/** Row of `deliveries`. */
export interface DeliveryRow {
  order_id: string
  signed_by_name: string | null
  notes: string | null
  exception: 'none' | 'damaged' | 'refused' | 'partial'
  delivered_at: string
  delivered_by: string | null
}

/** Row of `activity_log`. */
export interface ActivityRow {
  id: string
  workspace_id: string
  actor_user_id: string | null
  actor_name: string | null
  kind: string
  severity: 'info' | 'ok' | 'warning' | 'error' | 'critical'
  message: string
  ref: string | null
  at: string
}

/** Row of `counters`. */
export interface CounterRow {
  workspace_id: string
  name: string
  value: number
}

/** Row of `idempotency_keys`. */
export interface IdempotencyKeyRow {
  workspace_id: string
  key: string
  scope: string
  response: string
  created_at: string
}
