// permissions.ts — the permission catalog + default grants per role.
// 25 permissions in 5 groups; the app reads them from GET /roles (screens/permissions.tsx shows them).

export const PERMISSIONS = [
  { id: 'inv.view', group: 'Inventory', name: 'View inventory & catalog' },
  { id: 'inv.edit', group: 'Inventory', name: 'Create & edit products' },
  { id: 'inv.receive', group: 'Inventory', name: 'Receive stock' },
  { id: 'inv.adjust', group: 'Inventory', name: 'Adjust stock / pick orders' },
  { id: 'inv.move', group: 'Inventory', name: 'Transfer between warehouses' },

  { id: 'ord.view', group: 'Orders', name: 'View orders' },
  { id: 'ord.create', group: 'Orders', name: 'Create & edit orders' },
  { id: 'ord.approve', group: 'Orders', name: 'Approve & cancel orders' },
  { id: 'ord.refund', group: 'Orders', name: 'Issue refunds / credit notes' },
  { id: 'ord.discount', group: 'Orders', name: 'Apply manual discounts' },

  { id: 'fin.view', group: 'Finance', name: 'View invoices & receivables' },
  { id: 'fin.invoice', group: 'Finance', name: 'Issue & void invoices' },
  { id: 'fin.payment', group: 'Finance', name: 'Record payments' },
  { id: 'fin.vat', group: 'Finance', name: 'Run VAT reports' },
  { id: 'fin.credit', group: 'Finance', name: 'Set credit limits & terms' },

  { id: 'log.view', group: 'Logistics', name: 'View dispatch & deliver orders' },
  { id: 'log.assign', group: 'Logistics', name: 'Assign drivers' },
  { id: 'log.route', group: 'Logistics', name: 'Plan & edit routes' },
  { id: 'log.fleet', group: 'Logistics', name: 'Manage vehicles' },
  { id: 'log.van', group: 'Logistics', name: 'Sell from the van' },

  { id: 'adm.users', group: 'People & Admin', name: 'Manage team & contacts' },
  { id: 'adm.roles', group: 'People & Admin', name: 'Manage roles & permissions' },
  { id: 'adm.audit', group: 'People & Admin', name: 'View audit log' },
  { id: 'adm.billing', group: 'People & Admin', name: 'Manage workspace & billing' },
  { id: 'adm.api', group: 'People & Admin', name: 'Manage API keys' },
] as const

export type Perm = (typeof PERMISSIONS)[number]['id']
export type RoleKey = 'owner' | 'manager' | 'finance' | 'warehouse' | 'driver' | 'client'

const ALL: Perm[] = PERMISSIONS.map((p) => p.id)

export const ROLE_GRANTS: Record<RoleKey, readonly Perm[]> = {
  owner: ALL,
  manager: [
    'inv.view', 'inv.edit', 'inv.receive',
    'ord.view', 'ord.create', 'ord.approve', 'ord.discount',
    'fin.view',
    'log.view', 'log.assign', 'log.route', 'log.van',
    'adm.users', 'adm.audit',
  ],
  finance: [
    'inv.view',
    'ord.view',
    'fin.view', 'fin.invoice', 'fin.payment', 'fin.vat', 'fin.credit',
    'adm.audit',
  ],
  warehouse: [
    'inv.view', 'inv.edit', 'inv.receive', 'inv.adjust', 'inv.move',
    'ord.view',
    'log.view',
  ],
  driver: [
    'ord.view',
    'log.view', 'log.assign', 'log.van',
  ],
  client: [
    'inv.view',
    'ord.view', 'ord.create',
  ],
}

export const ROLE_NAMES: Record<RoleKey, string> = {
  owner: 'Owner',
  manager: 'General Manager',
  finance: 'Finance',
  warehouse: 'Warehouse',
  driver: 'Driver',
  client: 'Client',
}

export const isRoleKey = (k: unknown): k is RoleKey => typeof k === 'string' && k in ROLE_GRANTS

export function permsFor(roleKey: string | null | undefined): Set<Perm> {
  return new Set(isRoleKey(roleKey) ? ROLE_GRANTS[roleKey] : [])
}

export function rolesCatalog() {
  return (Object.keys(ROLE_GRANTS) as RoleKey[]).map((key) => ({
    key,
    name: ROLE_NAMES[key],
    builtin: true,
    permissions: ROLE_GRANTS[key],
  }))
}
