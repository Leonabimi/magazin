# Magazin — Architecture

This document is organised in three tiers by confidence:

- **Tier 1 — Verified from prototype.** Every claim is cited to a specific file
  and line. Built by grep + read across `src/prototype/`. Treat as ground truth
  for what the UI actually models today.
- **Tier 2 — Designed for production.** Schema and APIs *derived* from Tier 1
  plus deliberate design choices (concurrency, multi-tenancy, audit). Each
  design choice is named and justified. Reviewable; expect a real backend
  engineer to push back on 10–20% of it.
- **Tier 3 — Out of scope.** Things the prototype does *not* model and that I
  am not designing here. Flagged so they aren't mistaken for missing work.

File citations use `file:line` paths relative to `src/prototype/`.

---

## Tier 1 — Verified from prototype

### 1.1 Pipeline state machine (the spine of the system)

The canonical stage list is defined once, in `data.jsx:3-9`:

```
pending  → approved  → picking  → delivery  → delivered
```

Stages are stored in `window.STAGES` and consumed by every screen. No other
stage values are legal — except two **dead references to `"in-transit"`**
that should be deleted:

- `improvements.jsx:211` — `WeeklyRecap` checks for `stage === "in-transit"`.
- `employee-shell.jsx:244` — `ManagerAttention` "in-flight" tile checks the same.

Both filters never match because no code path ever writes `"in-transit"`.
Either delete those filters or rename `delivery` → `in-transit` consistently;
do not leave both names alive.

#### 1.1.1 Every transition in the codebase

| # | From → To | Triggered by | Cite | Side effects |
|---|---|---|---|---|
| 1 | ∅ → `pending` | Client clicks **Place order** in cart panel | `client-portal.jsx:52-77` (`placeOrder`) | (a) new `orders` row created with `channel: "Portal"`, `priority: "Normal"`, `driver: null`; (b) `setProducts` increments `reserved += qty` for every line (`client-portal.jsx:70-74`); (c) cart cleared, route → `orders`; (d) toast "Order ORD-XXX placed — stock reserved". A pre-submit re-check (`client-portal.jsx:54-60`) blocks if `qty > availableOf(sku)`. |
| 2 | `pending` → `approved` | Manager clicks **Approve order** | `employee-shell.jsx:38-44` (role-gated via `theme.from`/`theme.to` table at `employee-shell.jsx:3-8`); also generic kanban advance at `orders.jsx:9-15` and bulk advance at `app.jsx:444-451` | none on stock. Pre-flight checks are *displayed* (`order-detail.jsx:115-122`) but not enforced — `OverviewTab` computes `stockOk` and `overCredit` for display only; nothing blocks the advance call. |
| 3 | `approved` → `picking` | Finance clicks **Generate invoice** | `employee-shell.jsx:38-44` with `theme.action = "Generate invoice"` (from `employee-shell.jsx:5`) | none on stock or persisted invoice. The "invoice" is rendered live from the order (`order-detail.jsx:189-215`, `screens/invoices.jsx:72-123`); there is no `invoices` collection in state. |
| 4 | `picking` → `delivery` | Warehouse clicks **Mark picked** (in employee shell) OR Owner-side dispatch assigns driver | warehouse: `employee-shell.jsx:38-44` + `adjustStockForTransition` at `employee-shell.jsx:20-33`. Dispatch path: `deliveries.jsx:11-13` sets `stage: "delivery"` *and* `driver: driverName` in one call. | **Only path that mutates physical stock.** `setProducts` decrements both `stock -= qty` AND `reserved -= qty` per line, clamped to ≥0 (`employee-shell.jsx:22-31`). Dispatch path *does not* decrement stock — that's a bug if dispatch is reached without going through the warehouse shell first. |
| 5 | `delivery` → `delivered` | Driver clicks **Confirm delivery** | `employee-shell.jsx:38-44` with `theme.action = "Confirm delivery"` (from `employee-shell.jsx:7`); same line also sets `driver: me.name` if not already set | none on stock. POD UI exists (`order-detail.jsx:295-305` — `ProofTab` with signature/photo/notes inputs) but the inputs are not captured into state. |

**Inconsistency to flag:** the Owner-side "Advance →" buttons (`app.jsx:444-451`,
`orders.jsx:9-15`) advance the order one stage at a time *without* the
role-specific side effects. So an Owner clicking "Advance" on a `picking`
order does NOT decrement stock. Real implementation must move all
side-effects server-side and gate them by transition, not by which button
the user happened to click.

### 1.2 Entity fields (what the UI actually reads/writes)

#### `order` — `data.jsx:78-87` (factory) + seed data `data.jsx:89-112`

| Field | Type | Notes / cites |
|---|---|---|
| `id` | string | Format `ORD-NNNNN`. New orders use `30200 + orders.length + 1` (`client-portal.jsx:61`). |
| `clientId` | string | FK to `businesses.id`. Used to filter client portal views (`client-portal.jsx:11`). |
| `client` | object | **Denormalised** copy of the full business record at order time (`data.jsx:82`). |
| `channel` | enum | `"Portal" \| "Phone" \| "Email"` — used as values in seed data; UI never edits. |
| `priority` | enum | `"Normal" \| "High"` actually used. `"Low"` appears as a filter option (`orders.jsx:38`) but no seed order has it. |
| `stage` | enum | One of `STAGES` (see 1.1). |
| `placed` | string | Display string like `"08:42"` or `"Yesterday"` — **not a real timestamp**. |
| `total` | number | Sum of line `price × qty`, rounded ×100/100 (`data.jsx:86`, `client-portal.jsx:63`). |
| `items` | number | Sum of line qty (`data.jsx:86`). Could be derived; stored for fast access. |
| `lines` | array | See order-line fields below. |
| `driver` | string \| null | Driver's **name**, not id (`data.jsx:85`). |
| `eta` | string | Only referenced in `orders.jsx:132` (display); never set by any code path. Effectively dead. |

#### `order line`

| Field | Cites |
|---|---|
| `sku` | `client-portal.jsx:62`, used as join key everywhere |
| `qty` | same |
| `name` | denormalised from product at order time (`client-portal.jsx:62`) |
| `price` | denormalised from product at order time (same) |

#### `product` — `data.jsx:52-75` (seed) + `app.jsx:288-298` (full form)

Two shapes coexist:

**Seed/minimal shape** (used in `data.jsx` and the inventory mock):
`sku, name, cat, price, stock, reserved, par`, plus a `batch` and `exp` field
that only appears in `screens/inventory.jsx:78-81` against fields that don't
exist on real products — the inventory screen is a separate, half-wired
mock.

**Full shape** (created by the rich product form at `app.jsx:286-416`):

| Field | Default | Cite |
|---|---|---|
| `name`, `brand`, `sku`, `barcode` | empty | `app.jsx:289` |
| `cat` | `"Beer"` | `app.jsx:290` (one of 10: `app.jsx:277`) |
| `unit` | `"bottle"` | (one of 9: `app.jsx:278`) |
| `unitsPerCase` | `24` | |
| `volume` | `"33cl"` | |
| `abv`, `supplier` | empty | |
| `cost`, `price` | empty | required: price > 0 (`app.jsx:303`) |
| `vat` | `21` | (one of 0/4/10/21: `app.jsx:279-284`) |
| `stock` | `100` | |
| `par` | `50` | low-stock threshold |
| `minOrder` | `1` | |
| `reorderQty` | `50` | |
| `weight`, `width`, `height`, `depth` | empty | |
| `description`, `image` | empty | image is a URL |
| `active` | `true` | hides from clients when off (`app.jsx:263`) |
| `featured` | `false` | promotes on client dashboard |
| `perishable` | `false` | flag for FEFO picking |
| `requiresAge` | `false` | driver ID check on delivery |

Plus `reserved` (managed by the stock model, never edited in the form).

#### `business` (a.k.a. client) — `data.jsx:36-49` (seed) + `screens/businesses.jsx:84-140` (full form)

| Field | Source | Notes |
|---|---|---|
| `id` | `data.jsx:37+`, format `C-NNN` | New: `C-${1000 + businesses.length + 1}` (`businesses.jsx:14`). |
| `name`, `city`, `contact`, `email` | seed + form | |
| `tier` | `"Silver" \| "Gold" \| "Platinum"` | (`businesses.jsx:112`) |
| `limit` | number | Credit limit. Range 0–50000 step 500 in form (`businesses.jsx:119`). |
| `balance` | number | Initialised to 0 (`businesses.jsx:14`); never mutated anywhere — display only. |
| `phone`, `address` | form only | not in seed |
| `paymentTerms` | int days | one of 0/7/14/30/60/90 (`businesses.jsx:122-129`); default 30 |
| `notes` | text | internal |
| `color` | string | Assigned by `pickColor(idx)` from a 9-color palette (`data.jsx:18-19`) for avatar tinting. |
| `rep` | dead | referenced in `screens/clients.jsx:38` and `orders.jsx:179` but never set. |
| `usedCredit` | dead | referenced in `order-detail.jsx:12` but never set. |

#### `employee` — `data.jsx:22-33` + `screens/employees.jsx:70-102` (form)

| Field | Cite |
|---|---|
| `id` | `EMP-NN` in seed; new uses `U-NNNN` (`employees.jsx:8`) — **two different ID schemes** |
| `name`, `email`, `phone` | form |
| `role` | one of `manager / finance / warehouse / driver` (`data.jsx:11-16`) |
| `joined` (seed) / `added` (new) | string | seeds use month-year, new uses `"Just now"` — **two field names for the same concept** |
| `color` | from `ROLE_OPTIONS` lookup (`employees.jsx:8`) |

#### `invoice` — `screens/invoices.jsx:8-14` (synthesized) + `screens/client-portal.jsx:286-300` (synthesized)

There is **no persisted invoice entity in the prototype.** Invoices are
computed on the fly from delivered/in-progress orders:

| Field | How derived |
|---|---|
| `id` | `INV-${order.id.replace("ORD-","")}` (`invoices.jsx:9`) |
| `order` | reference to source order |
| `issued`, `due` | string display values picked by index (`invoices.jsx:11-12`) |
| `status` | `"draft" \| "open" \| "paid"`, also picked by index (`invoices.jsx:13`) |
| Totals | `subtotal = order.total / 1.21`, `vat = order.total − subtotal` — VAT is hardcoded **21%** wherever invoices appear (`invoices.jsx:46-47`, `order-detail.jsx:108-109`), even though products have a `vat` field with 0/4/10/21 options. |

#### `cart line` (client portal only)

`{ sku, qty }` — that's it. Cart is in React state (`client-portal.jsx:6`),
not persisted, lost on refresh.

#### `permission` — `screens/permissions.jsx:3-71`

Authoritative list: 24 permissions across 5 groups (Inventory, Orders,
Finance, Logistics, People & Admin). Default grants per role at
`permissions.jsx:64-71` (Owner = `"*"`, plus explicit lists for
manager/finance/warehouse/driver/client). The matrix is **edited locally and
never saved** — a `dirty` flag at `permissions.jsx:86` enables a "Save
changes" button (`permissions.jsx:117`) with no handler.

### 1.3 Roles

Defined at `data.jsx:11-16`:

| `id` | `name` | Color gradient |
|---|---|---|
| `manager` | General Manager | blue |
| `finance` | Finance | green |
| `warehouse` | Warehouse | violet |
| `driver` | Driver | amber |

Plus `owner` and `client` which exist as system roles in
`permissions.jsx:55-62` but aren't in `ROLE_OPTIONS`.

Per-role pipeline gate (`employee-shell.jsx:3-8`):

| Role | `from` stage | `to` stage | Action label |
|---|---|---|---|
| manager | pending | approved | "Approve order" |
| finance | approved | picking | "Generate invoice" |
| warehouse | picking | delivery | "Mark picked" |
| driver | delivery | delivered | "Confirm delivery" |

### 1.4 Mutations (every state-writing call in the codebase)

| Action (user-visible) | Code | Effect |
|---|---|---|
| Place order | `client-portal.jsx:52-77` | `setOrders([..., new])` + `setProducts` (reserved+=qty per line) |
| Add to cart | `client-portal.jsx:23-46` | `setCart` — adds new line or bumps qty; rejects if `availableOf(sku) ≤ 0` |
| Update cart qty | `client-portal.jsx:48` | drops the line when `qty ≤ 0` |
| Advance order (Owner) | `app.jsx:444-451` + `orders.jsx:9-15` | `setOrders` — generic next-stage |
| Bulk advance | `app.jsx:452` | iterates `advance(id)` over `sel` set |
| Advance order (Staff) | `employee-shell.jsx:38-44` | `setOrders` with role-gated stage; adds driver name if role=driver |
| Pick (special) | `employee-shell.jsx:20-33` | `setProducts` (stock -= qty, reserved -= qty) — only on picking→delivery |
| Assign driver (dispatch) | `deliveries.jsx:11-13` | `setOrders` with stage `"delivery"` AND `driver: name` |
| Add product | `app.jsx:213-217` | `setProducts([..., new])` with auto-generated sku, stock coerced, reserved=0 |
| Edit product | `app.jsx:211-213` | preserves original sku + reserved count |
| Remove product | `app.jsx:219` | `setProducts(filter)` |
| Add business | `businesses.jsx:13-18` | `setBusinesses([..., new])` + toast + activity event |
| Edit business | `businesses.jsx:9-13` | preserves id, balance, color |
| Remove business | `businesses.jsx:22-29` | filter + **undo toast** (re-adds on click) |
| Add employee | `employees.jsx:7-10` | `setEmployees([..., new])` with auto-generated U-NNNN id |
| Remove employee | `employees.jsx:11` | filter |
| Toggle favorite (client catalog) | `client-catalog.jsx:35` | local-only Set, **not persisted**, lost on remount |
| Toggle permission | `permissions.jsx:88-91` | local-only matrix, **not persisted**, "Save changes" button has no handler |

### 1.5 Cross-cutting features (`improvements.jsx`)

| Feature | Cite | Behavior |
|---|---|---|
| Toast | `improvements.jsx:12-47` | Global `window.toast(msg, { kind, undo, action, ttl })`. Auto-dismisses after 5s by default. |
| Activity feed | `improvements.jsx:52-111` | Global `window.activity(msg, kind, who)`. Drawer keeps last 80 events. Seeded with 5 fake events on first mount. |
| Command palette | `improvements.jsx:116-201` | ⌘K / Ctrl-K global hotkey. Searches across nav, businesses, products, orders, employees. |
| Weekly recap | `improvements.jsx:206-247` | Modal placeholder. "Enable weekly emails" button only toasts. |
| AI assistant | `app.jsx:599-635` | Calls `window.claude.complete()` with a fallback string. Limited to setup-time Q&A. |

### 1.6 What the UI does NOT model

These are not "missing features"; they are deliberate gaps in the prototype.

- **No password/login validation.** `LoginScreen` accepts any input and routes by portal pick (`login.jsx:26-45`).
- **No persisted invoices.** Synthesized from orders (see 1.2 invoice).
- **No persisted payments.** Aging buckets in `FinanceAR` (`employee-shell.jsx:315-326`) are computed from `orders.length`, not real money flow.
- **No persisted favorites or cart.** React state only.
- **No saved permissions edits.** Local state, never POSTed.
- **No POD capture.** UI exists, inputs not wired (`order-detail.jsx:295-305`).
- **No real timestamps.** `placed` is a string like `"08:42"` or `"Yesterday"`.
- **No multi-warehouse.** Single implicit warehouse; stock is one number per product.
- **No real routing.** `DriverRoute` and `DeliveriesScreen` show pin positions computed from index (`employee-shell.jsx:333`, `deliveries.jsx:57`).
- **No audit log writes.** `activity_log` is in-memory and reset on refresh.

---

## Tier 2 — Designed for production

This tier maps the Tier 1 entities and actions onto a real backend. Every
design choice is named and justified; numbers in (parentheses) are
confidence estimates.

### 2.1 Database — PostgreSQL

**Design choices, named:**

1. **Multi-tenancy via `workspace_id` on every row.** (75%) Simplest model
   that works. Row-Level Security policies enforce the boundary so
   application code can't accidentally cross tenants. Tradeoff: noisy
   indexes; not as isolated as schema-per-tenant. Picked simplicity.
2. **Inventory ledger as source of truth.** (85%) `inventory` rows hold a
   running balance; `inventory_movements` is the append-only ledger.
   Reconstruction lets us audit "where did this unit go?" — critical for
   beverage distribution disputes and excise duty.
3. **Order/invoice/business code separate from `id`.** (90%) `id` is a uuid;
   `code` is the human-facing `ORD-30101` / `INV-30101` / `C-0042`. Codes
   are workspace-scoped sequences.
4. **Denormalise the line snapshot, not the order header.** (90%) Prototype
   stores `order.client` as a full object copy; I keep only `business_id`
   on the order and `name_at_purchase` / `unit_price` / `vat_rate` on
   lines. Customer profile changes don't rewrite history; line prices do
   not change after invoicing.
5. **POD as its own row, not columns on `orders`.** (85%) Drivers can fail
   delivery (exception: damaged/refused/partial). One-to-one with order,
   nullable until captured.
6. **Cart persisted server-side.** (80%) Prototype loses cart on refresh.
   Real apps need cart to survive logout/device-switch; persisting also
   lets the server enforce stock checks (see 2.4).
7. **Activity log as a single fat table.** (70%) Cheap to write, easy to
   tail. Indexed on `(workspace_id, at DESC)`. If volume blows up, swap
   for ClickHouse or partition by month.
8. **`numeric(12,2)` for money, never floats.** (99%) Standard.
9. **`balance` on `business` is denormalised; ledger is `payments` + open
   invoices.** (80%) Computed-write pattern: any payment or invoice issue
   updates `business.balance` in the same transaction.

#### 2.1.1 Identity & access

```sql
workspaces (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name            text NOT NULL,
  vat_id          text,
  address         text,
  iban            text,
  logo_url        text,
  owner_user_id   uuid NOT NULL REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

users (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email           citext NOT NULL UNIQUE,
  password_hash   text NOT NULL,
  name            text NOT NULL,
  phone           text,
  avatar_color    text,
  mfa_secret      text,
  last_login_at   timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);

workspace_members (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  member_type     text NOT NULL CHECK (member_type IN ('owner','employee','client_user')),
  role_id         uuid REFERENCES roles(id),       -- null when member_type='owner'
  business_id     uuid REFERENCES businesses(id),  -- only when member_type='client_user'
  status          text NOT NULL DEFAULT 'invited'
                  CHECK (status IN ('invited','active','disabled')),
  invited_at      timestamptz NOT NULL DEFAULT now(),
  joined_at       timestamptz,
  UNIQUE (workspace_id, user_id),
  CHECK (
    (member_type='owner'       AND role_id IS NULL     AND business_id IS NULL) OR
    (member_type='employee'    AND role_id IS NOT NULL AND business_id IS NULL) OR
    (member_type='client_user' AND role_id IS NOT NULL AND business_id IS NOT NULL)
  )
);

roles (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    uuid REFERENCES workspaces(id) ON DELETE CASCADE,  -- null = system role
  key             text NOT NULL,         -- 'manager','finance','warehouse','driver','client','owner'
  name            text NOT NULL,
  description     text,
  builtin         bool NOT NULL DEFAULT false,
  UNIQUE (workspace_id, key)
);

permissions (
  id              text PRIMARY KEY,      -- 'inv.view', 'ord.approve', etc.
  group_name      text NOT NULL,
  name            text NOT NULL
);

role_permissions (
  role_id         uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id   text NOT NULL REFERENCES permissions(id),
  PRIMARY KEY (role_id, permission_id)
);
```

Seed the 6 system roles + 24 permissions + default grants from
`permissions.jsx:3-71` at migration time.

#### 2.1.2 Customer-side

```sql
businesses (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  code            text NOT NULL,                -- 'C-0042'
  name            text NOT NULL,
  city            text NOT NULL,
  address         text,
  contact_name    text,
  email           citext,
  phone           text,
  tier            text NOT NULL CHECK (tier IN ('Silver','Gold','Platinum')),
  credit_limit    numeric(12,2) NOT NULL DEFAULT 0,
  balance         numeric(12,2) NOT NULL DEFAULT 0,
  payment_terms_days int NOT NULL DEFAULT 30
                  CHECK (payment_terms_days IN (0,7,14,30,60,90)),
  color           text,
  notes           text,
  status          text NOT NULL DEFAULT 'active'
                  CHECK (status IN ('active','on_hold','archived')),
  deleted_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, code)
);
CREATE INDEX ON businesses (workspace_id, status) WHERE deleted_at IS NULL;
```

#### 2.1.3 Catalog & inventory

```sql
product_categories (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name            text NOT NULL,
  icon            text,
  sort_order      int NOT NULL DEFAULT 0,
  UNIQUE (workspace_id, name)
);

products (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  sku             text NOT NULL,
  name            text NOT NULL,
  brand           text,
  supplier        text,
  category_id     uuid REFERENCES product_categories(id),
  description     text,
  image_url       text,
  barcode         text,
  abv             numeric(5,2),
  unit            text NOT NULL DEFAULT 'bottle'
                  CHECK (unit IN ('bottle','can','case','keg','carton','pallet','box','kg','L')),
  units_per_case  int NOT NULL DEFAULT 1,
  volume          text,                    -- '33cl','75cl','5L' — free-form per prototype
  cost_price      numeric(12,2),
  sale_price      numeric(12,2) NOT NULL CHECK (sale_price > 0),
  vat_rate        numeric(5,2) NOT NULL DEFAULT 21
                  CHECK (vat_rate IN (0, 4, 10, 21)),
  min_order_qty   int NOT NULL DEFAULT 1,
  reorder_qty     int NOT NULL DEFAULT 0,
  par_level       int NOT NULL DEFAULT 0,
  weight_kg       numeric(8,3),
  width_cm        numeric(6,1),
  height_cm       numeric(6,1),
  depth_cm        numeric(6,1),
  active          bool NOT NULL DEFAULT true,
  featured        bool NOT NULL DEFAULT false,
  perishable      bool NOT NULL DEFAULT false,
  age_restricted  bool NOT NULL DEFAULT false,
  deleted_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, sku)
);
CREATE INDEX ON products (workspace_id, category_id, active);

-- One warehouse per workspace is enough for MVP; the table exists so
-- inventory rows compose properly when multi-warehouse is added later.
warehouses (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name            text NOT NULL,
  address         text,
  is_default      bool NOT NULL DEFAULT false
);

inventory (
  product_id      uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  warehouse_id    uuid NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  on_hand         int NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
  reserved        int NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (product_id, warehouse_id),
  CHECK (reserved <= on_hand)         -- safety: can never reserve what we don't have
);

-- Append-only ledger; reconstructable. Every change to `inventory` writes a row.
inventory_movements (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    uuid NOT NULL REFERENCES workspaces(id),
  product_id      uuid NOT NULL REFERENCES products(id),
  warehouse_id    uuid NOT NULL REFERENCES warehouses(id),
  kind            text NOT NULL CHECK (kind IN
                  ('receive','reserve','release','pick','adjust','transfer_out','transfer_in','writeoff','return')),
  on_hand_delta   int NOT NULL DEFAULT 0,
  reserved_delta  int NOT NULL DEFAULT 0,
  ref_type        text,
  ref_id          uuid,
  performed_by    uuid REFERENCES users(id),
  note            text,
  at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON inventory_movements (workspace_id, product_id, at DESC);

inventory_lots (                              -- FEFO support; only for `perishable=true` products
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id      uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  warehouse_id    uuid NOT NULL REFERENCES warehouses(id) ON DELETE CASCADE,
  lot_code        text NOT NULL,
  expires_on      date,
  on_hand         int NOT NULL DEFAULT 0 CHECK (on_hand >= 0),
  reserved        int NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  bay             text,                       -- 'A-3' physical location
  UNIQUE (product_id, warehouse_id, lot_code)
);
```

#### 2.1.4 Orders, invoices, payments

```sql
orders (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  code            text NOT NULL,                -- 'ORD-30101'
  business_id     uuid NOT NULL REFERENCES businesses(id),
  channel         text NOT NULL CHECK (channel IN ('Portal','Phone','Email','Manual')),
  priority        text NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Low','Normal','High')),
  stage           text NOT NULL DEFAULT 'pending'
                  CHECK (stage IN ('pending','approved','picking','delivery','delivered','cancelled')),
  notes           text,
  subtotal        numeric(12,2) NOT NULL,
  vat_total       numeric(12,2) NOT NULL,
  total           numeric(12,2) NOT NULL,
  placed_at       timestamptz NOT NULL DEFAULT now(),
  approved_by     uuid REFERENCES users(id),  approved_at     timestamptz,
  invoiced_by     uuid REFERENCES users(id),  invoiced_at     timestamptz,
  picked_by       uuid REFERENCES users(id),  picked_at       timestamptz,
  driver_user_id  uuid REFERENCES users(id),  delivered_at    timestamptz,
  cancelled_by    uuid REFERENCES users(id),  cancelled_at    timestamptz,
  cancel_reason   text,
  UNIQUE (workspace_id, code)
);
CREATE INDEX ON orders (workspace_id, stage, placed_at DESC);
CREATE INDEX ON orders (workspace_id, business_id, placed_at DESC);

order_lines (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id        uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id      uuid NOT NULL REFERENCES products(id),
  sku             text NOT NULL,                  -- denormalised for history
  name_at_purchase text NOT NULL,
  qty             int NOT NULL CHECK (qty > 0),
  unit_price      numeric(12,2) NOT NULL,
  vat_rate        numeric(5,2) NOT NULL,
  line_total      numeric(12,2) NOT NULL,
  lot_id          uuid REFERENCES inventory_lots(id)
);
CREATE INDEX ON order_lines (order_id);
CREATE INDEX ON order_lines (product_id);

order_events (                                     -- audit trail
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id        uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  actor_user_id   uuid REFERENCES users(id),
  kind            text NOT NULL,                   -- 'placed','approved','invoiced','picked','delivered','cancelled','note','exception'
  from_stage      text,
  to_stage        text,
  payload         jsonb,
  at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON order_events (order_id, at);

order_notes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id        uuid NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  author_user_id  uuid REFERENCES users(id),
  body            text NOT NULL,
  is_system       bool NOT NULL DEFAULT false,
  at              timestamptz NOT NULL DEFAULT now()
);

invoices (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  code            text NOT NULL,                   -- 'INV-30101'
  business_id     uuid NOT NULL REFERENCES businesses(id),
  order_id        uuid REFERENCES orders(id),      -- nullable: standalone invoices allowed
  status          text NOT NULL DEFAULT 'draft'
                  CHECK (status IN ('draft','open','paid','void')),
  issued_on       date,
  due_on          date,
  subtotal        numeric(12,2) NOT NULL,
  vat_total       numeric(12,2) NOT NULL,
  total           numeric(12,2) NOT NULL,
  paid_amount     numeric(12,2) NOT NULL DEFAULT 0,
  pdf_url         text,
  sent_at         timestamptz,
  UNIQUE (workspace_id, code)
);
CREATE INDEX ON invoices (workspace_id, status, due_on);

invoice_lines (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id      uuid NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  order_line_id   uuid REFERENCES order_lines(id),
  description     text NOT NULL,
  qty             int NOT NULL,
  unit_price      numeric(12,2) NOT NULL,
  vat_rate        numeric(5,2) NOT NULL,
  line_total      numeric(12,2) NOT NULL
);

payments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  business_id     uuid NOT NULL REFERENCES businesses(id),
  invoice_id      uuid REFERENCES invoices(id),    -- nullable: on-account payments
  method          text NOT NULL CHECK (method IN ('transfer','card','cash','direct_debit')),
  amount          numeric(12,2) NOT NULL CHECK (amount > 0),
  received_on     date NOT NULL,
  reference       text,
  recorded_by     uuid REFERENCES users(id),
  created_at      timestamptz NOT NULL DEFAULT now()
);
```

#### 2.1.5 Dispatch & POD

```sql
vehicles (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  plate           text NOT NULL,
  model           text,
  capacity_kg     int,
  has_cooler      bool NOT NULL DEFAULT false,
  active          bool NOT NULL DEFAULT true
);

routes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  driver_user_id  uuid REFERENCES users(id),
  vehicle_id      uuid REFERENCES vehicles(id),
  date            date NOT NULL,
  status          text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','completed','cancelled')),
  total_distance_km numeric(8,2),
  planned_duration_min int,
  started_at      timestamptz,
  completed_at    timestamptz
);

route_stops (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  route_id        uuid NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  order_id        uuid NOT NULL REFERENCES orders(id),
  sequence        int NOT NULL,
  eta             timestamptz,
  arrived_at      timestamptz,
  completed_at    timestamptz,
  UNIQUE (route_id, sequence),
  UNIQUE (order_id)                                -- an order is on at most one route
);

deliveries (                                        -- POD payload
  order_id        uuid PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  signed_by_name  text,
  signature_url   text,
  photo_urls      jsonb,                            -- array of urls
  notes           text,
  exception       text NOT NULL DEFAULT 'none'
                  CHECK (exception IN ('none','damaged','refused','partial')),
  delivered_at    timestamptz NOT NULL DEFAULT now(),
  delivered_by    uuid REFERENCES users(id)
);
```

#### 2.1.6 Cross-cutting

```sql
favorites (                                         -- replaces in-memory Set in client-catalog.jsx:20
  business_id     uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  product_id      uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  added_by_user_id uuid REFERENCES users(id),
  added_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, product_id)
);

cart_items (                                        -- replaces React state in client-portal.jsx:6
  workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  business_id     uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id      uuid NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  qty             int NOT NULL CHECK (qty > 0),
  added_at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (business_id, user_id, product_id)
);

activity_log (
  id              bigserial PRIMARY KEY,
  workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  actor_user_id   uuid REFERENCES users(id),
  kind            text NOT NULL,                    -- 'order.placed','order.advanced','stock.low','business.added', etc.
  severity        text NOT NULL DEFAULT 'info'
                  CHECK (severity IN ('info','ok','warn','danger')),
  message         text NOT NULL,
  ref             jsonb,                            -- { type:'order', id, code } or similar
  at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON activity_log (workspace_id, at DESC);

notifications (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id    uuid NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  kind            text NOT NULL,
  payload         jsonb,
  read_at         timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON notifications (user_id, read_at NULLS FIRST, created_at DESC);
```

### 2.2 API — REST

Base: `https://api.magazin.app/v1`. JWT in `Authorization: Bearer`. JWT
carries `(user_id, workspace_id, member_type, role_id, business_id?)`.

**Design choices, named:**

1. **One endpoint per transition, not one mega-endpoint.** (95%) Each
   pipeline transition has different validations, payloads, and
   side-effects — a single `POST /orders/:id/advance` is a bad shape and
   the prototype's generic `advance` is itself a bug (see 1.1).
2. **Idempotency-Key required on stock-mutating POSTs.** (90%) Order placement, stock receive, stage advance from `picking → delivery`, and payment recording. Retries are safe.
3. **Server computes prices, totals, VAT.** (95%) Client never sends `total`
   or `subtotal`. Server pulls `sale_price` and `vat_rate` from current
   product row, computes line totals, persists `_at_purchase` snapshots.
4. **Cursor pagination for high-cardinality lists** (orders, products,
   activity); `page`/`per_page` for admin tables where exact counts matter.
5. **Permissions live at the route, not the handler.** (90%) Middleware
   reads `permissions.role_permissions` once per request, attaches a
   `req.perms: Set<string>` and the route declares `requires("ord.approve")`.
6. **Tenant scoping is implicit.** (95%) Every query is filtered by
   `workspace_id = jwt.workspace_id` via DB Row-Level Security; route
   handlers never accept `workspace_id` in the URL or body.

#### 2.2.1 Auth

| Method | Path | Body | Notes |
|---|---|---|---|
| `POST` | `/auth/signup` | `{ email, password, name, company }` | Owner signup. Creates workspace + owner membership. Returns `{ jwt, user, workspace }`. |
| `POST` | `/auth/login` | `{ email, password, portal: 'owner'\|'staff'\|'client', business_id?, employee_id? }` | Portal pick is the prototype's pattern (`login.jsx:30-43`). Real auth picks the workspace from the user's memberships. |
| `POST` | `/auth/google` | `{ id_token }` | SSO. Same return shape. |
| `POST` | `/auth/logout` | — | Revokes token. |
| `POST` | `/auth/forgot` | `{ email }` | Sends reset email. |
| `POST` | `/auth/reset` | `{ token, password }` | |
| `GET` | `/me` | — | Returns `{ user, workspace, role, perms: string[], memberships: [...] }`. |

#### 2.2.2 Workspace admin (`adm.*`)

| Method | Path | Perm | Body |
|---|---|---|---|
| `GET` | `/workspace` | — | |
| `PATCH` | `/workspace` | `adm.billing` | `{ name?, vat_id?, address?, iban?, logo_url? }` |
| `GET` | `/workspace/roles` | — | system + custom roles |
| `POST` | `/workspace/roles` | `adm.roles` | `{ key, name, description? }` |
| `PATCH` | `/workspace/roles/:id` | `adm.roles` | |
| `DELETE` | `/workspace/roles/:id` | `adm.roles` | rejects builtin |
| `GET` | `/workspace/permissions` | — | the 24-perm catalog |
| `PUT` | `/workspace/roles/:id/permissions` | `adm.roles` | `{ permission_ids: string[] }` (replaces the role's perm set wholesale — the prototype "Save changes" button at `permissions.jsx:117`) |
| `GET` | `/workspace/audit` | `adm.audit` | `?from&to&kind&actor` — windows of `activity_log` |

#### 2.2.3 Employees (`adm.users`)

| Method | Path | Body |
|---|---|---|
| `GET` | `/employees` | `?role&status&q` |
| `POST` | `/employees` | `{ name, email, phone?, role_key }` — triggers email invite |
| `PATCH` | `/employees/:id` | `{ name?, role_key?, status? }` |
| `DELETE` | `/employees/:id` | soft-delete |
| `POST` | `/employees/:id/resend-invite` | — |

#### 2.2.4 Businesses

`GET /businesses`, `POST /businesses` (full form payload from
`businesses.jsx:84-140`), `GET /businesses/:id`, `PATCH /businesses/:id`,
`DELETE /businesses/:id`. Plus:

| Method | Path | Body | Notes |
|---|---|---|---|
| `GET` | `/businesses/:id/contacts` | — | client portal users |
| `POST` | `/businesses/:id/contacts` | `{ name, email, role? }` | Sends client-portal invite |
| `DELETE` | `/businesses/:id/contacts/:contact_id` | — | |
| `GET` | `/businesses/:id/statement` | `?from&to` | Per-business AR ledger |

#### 2.2.5 Catalog (`inv.view` / `inv.edit`)

| Method | Path | Notes |
|---|---|---|
| `GET` | `/products` | `?q&cat&active&below_par&page` |
| `POST` | `/products` | Full payload from `app.jsx:286-416`. Server validates `name && sale_price > 0 && category_id` (matches `app.jsx:303`). |
| `GET` | `/products/:id` | includes `{ inventory: [{ warehouse_id, on_hand, reserved, available }], lots: [...] }` |
| `PATCH` | `/products/:id` | preserves `sku` (matches `app.jsx:212`) |
| `DELETE` | `/products/:id` | soft-delete (sets `deleted_at`, hides from clients) |
| `GET` | `/products/categories` | |
| `POST` | `/products/categories` | `{ name, icon? }` |

#### 2.2.6 Inventory (`inv.*`)

| Method | Path | Body | Perm |
|---|---|---|---|
| `GET` | `/inventory` | `?warehouse_id&below_par` — composes `inventory` + `products` for the screen at `screens/inventory.jsx` | `inv.view` |
| `POST` | `/inventory/receive` | `{ warehouse_id, lines: [{ product_id, qty, lot_code?, expires_on?, bay? }], reference? }` | `inv.receive` |
| `POST` | `/inventory/adjust` | `{ warehouse_id, product_id, qty_delta, reason }` | `inv.adjust` |
| `POST` | `/inventory/transfer` | `{ from_warehouse_id, to_warehouse_id, lines: [...] }` | `inv.move` |
| `GET` | `/inventory/products/:id/movements` | `?from&to&kind` | `inv.view` |
| `GET` | `/inventory/lots` | `?product_id&expiring_within_days` | `inv.view` |

#### 2.2.7 Orders — split per transition (the important part)

| Method | Path | Perm | Effect |
|---|---|---|---|
| `GET` | `/orders` | `ord.view` | `?stage&priority&business_id&from&to&q&view` (saved views per `app.jsx:430-436`) |
| `GET` | `/orders/:id` | `ord.view` | full record incl. lines, events, notes, linked invoice, POD |
| `POST` | `/orders` | `ord.create` (client_user implicit) | `{ business_id, channel, priority?, lines: [{ product_id, qty }], notes? }` — **server reserves stock inside the same TX**; returns 409 if any line fails the availability check (matches `client-portal.jsx:54-60`). |
| `PATCH` | `/orders/:id` | `ord.create` + same business OR `ord.approve` | Only allowed while `stage = 'pending'`. Edits lines; recalculates reservations. |
| `POST` | `/orders/:id/approve` | `ord.approve` | Requires `stage = 'pending'`. Sets `stage='approved'`, `approved_by`, `approved_at`. Optional `{ note? }`. |
| `POST` | `/orders/:id/invoice` | `fin.invoice` | Requires `stage='approved'`. Creates `invoices` row (status `draft` by default), `invoice_lines`. Sets `stage='picking'`, `invoiced_by`, `invoiced_at`. Optional `{ status?: 'draft'\|'open', due_on? }`. |
| `POST` | `/orders/:id/pick` | `inv.adjust` | Requires `stage='picking'`. Body `{ lots?: [{ order_line_id, lot_id, qty }] }` for perishables. Atomically: `on_hand -= qty`, `reserved -= qty` per line (matches `employee-shell.jsx:22-31`); writes `inventory_movements` row per line. Sets `stage='delivery'`. |
| `POST` | `/orders/:id/deliver` | `log.view` (driver_user_id only) | Requires `stage='delivery'`. Body `{ signed_by_name, signature_url?, photo_urls?, notes?, exception? }`. Creates `deliveries` row; sets `stage='delivered'`. |
| `POST` | `/orders/:id/cancel` | `ord.approve` (or owner) | Allowed in `pending/approved/picking`. Releases reservation (`reserved -= qty`), no change to `on_hand` unless already past picking — in which case rejects with `409` and instructs to use returns flow. |
| `POST` | `/orders/bulk/advance` | varies | `{ order_ids: uuid[], action: 'approve'\|'invoice'\|'pick'\|'deliver' }` — fans out to the per-transition endpoints, returns per-order success/error array. |
| `POST` | `/orders/:id/notes` | `ord.view` | `{ body }` |
| `GET` | `/orders/:id/events` | `ord.view` | timeline |

#### 2.2.8 Cart (client portal)

| Method | Path | Body |
|---|---|---|
| `GET` | `/cart` | current user's cart for their business |
| `POST` | `/cart/items` | `{ product_id, qty }` — `qty` can be negative (decrement); server validates against `available` (matches `client-portal.jsx:23-46`); returns updated cart line + a recalculated availability hint |
| `DELETE` | `/cart/items/:product_id` | |
| `DELETE` | `/cart` | empty |
| `POST` | `/cart/checkout` | `{ priority?, notes? }` → creates an order via the same path as `POST /orders` |

#### 2.2.9 Invoices (`fin.*`)

| Method | Path | Perm |
|---|---|---|
| `GET` | `/invoices` | `fin.view` `?status&business_id&from&to&q` |
| `GET` | `/invoices/:id` | `fin.view` |
| `POST` | `/invoices/:id/send` | `fin.invoice` — sets `status='open'`, generates PDF, emails contact |
| `POST` | `/invoices/:id/void` | `fin.invoice` |
| `GET` | `/invoices/:id/pdf` | `fin.view` |
| `POST` | `/invoices/:id/payments` | `fin.payment` `{ amount, method, received_on, reference? }` |
| `GET` | `/receivables/aging` | `fin.view` — returns 0–30/31–60/61–90/90+ buckets + DSO |

#### 2.2.10 Dispatch (`log.*`)

| Method | Path | Body |
|---|---|---|
| `GET` | `/dispatch/routes` | `?date&status&driver_user_id` |
| `POST` | `/dispatch/routes` | `{ date, vehicle_id?, driver_user_id?, order_ids: uuid[] }` — sequences stops automatically |
| `PATCH` | `/dispatch/routes/:id` | reorder, swap driver/vehicle |
| `DELETE` | `/dispatch/routes/:id` | |
| `POST` | `/dispatch/orders/:id/assign` | `{ driver_user_id }` — short path used by the dispatch table at `deliveries.jsx:78-95`. Server also moves `stage='delivery'` only if invoice is `open/paid` and pick completed, otherwise rejects. Closes the bug where `deliveries.jsx:11-13` would skip stock decrement. |
| `POST` | `/dispatch/routes/:id/start` | sets `routes.status='active'` |
| `POST` | `/dispatch/routes/:id/complete` | sets `routes.status='completed'` |

#### 2.2.11 Analytics

Powers `screens/analytics.jsx` (owner) and `screens/client-dashboard.jsx`
(client portal). All return shapes match the SVG/grid the screen draws.

| Method | Path |
|---|---|
| `GET` | `/analytics/overview?range=14d\|30d\|90d\|ytd` |
| `GET` | `/analytics/revenue?range&group_by=day\|week` (sparkline data) |
| `GET` | `/analytics/category-mix?range` |
| `GET` | `/analytics/top-products?range&limit` |
| `GET` | `/analytics/top-customers?range&limit` |
| `GET` | `/analytics/operations?range` (fulfilment/on-time/accuracy/first-pass) |
| `GET` | `/client/dashboard` (single bundled call: KPIs, 12-week trend, top categories, predictions, recent orders, next delivery) |
| `GET` | `/client/predictions` (per-SKU reorder predictions, mirrors `client-dashboard.jsx:36-57`) |
| `GET` | `/client/products/:id/history` |

#### 2.2.12 Favourites (client)

| Method | Path |
|---|---|
| `GET` | `/client/favorites` |
| `POST` | `/client/favorites/:product_id` |
| `DELETE` | `/client/favorites/:product_id` |

#### 2.2.13 Cross-cutting

| Method | Path | Notes |
|---|---|---|
| `GET` | `/activity?cursor&limit&kind` | feeds the activity drawer |
| `GET` | `/notifications?unread` | |
| `POST` | `/notifications/:id/read` | |
| `POST` | `/notifications/read-all` | |
| `GET` | `/search?q&types=order,business,product,employee` | feeds ⌘K palette (`improvements.jsx:133-155`) |
| `POST` | `/ai/complete` | `{ messages, context? }` — proxy to LLM (matches `app.jsx:599-635`) |

#### 2.2.14 Webhooks (outbound)

Subscriber pattern for ERP / accounting integration. Each row in
`webhook_subscriptions(url, events[], secret)` gets a signed POST for these
event kinds:

`order.placed`, `order.approved`, `order.invoiced`, `order.picked`,
`order.delivered`, `order.cancelled`, `invoice.issued`, `invoice.paid`,
`invoice.overdue`, `inventory.low_stock`, `delivery.completed`,
`delivery.exception`, `business.credit_limit_breached`.

### 2.3 Permission → endpoint map

This makes 2.2 actionable for middleware. Required permission per route:

```
inv.view     → GET /inventory*, GET /products*, GET /inventory/products/:id/movements,
                GET /inventory/lots
inv.edit     → POST/PATCH/DELETE /products*, POST /products/categories
inv.receive  → POST /inventory/receive
inv.adjust   → POST /inventory/adjust, POST /orders/:id/pick
inv.move     → POST /inventory/transfer
ord.view     → GET /orders*, GET /orders/:id/*
ord.create   → POST /orders, PATCH /orders/:id (own business if client),
                POST /cart/* (client only)
ord.approve  → POST /orders/:id/approve, POST /orders/:id/cancel,
                PATCH /orders/:id (any business)
ord.refund   → POST /invoices/:id/credit-note  (not in prototype; future)
ord.discount → PATCH /orders/:id with discount payload (not in prototype; future)
fin.view     → GET /invoices*, GET /receivables/*, GET /payments*
fin.invoice  → POST /orders/:id/invoice, POST /invoices/:id/send, /void
fin.payment  → POST /invoices/:id/payments
fin.vat      → GET /finance/vat-report  (future)
fin.credit   → PATCH /businesses/:id { credit_limit, payment_terms_days }
log.view     → GET /dispatch/*, POST /orders/:id/deliver
log.assign   → POST /dispatch/orders/:id/assign
log.route    → POST/PATCH/DELETE /dispatch/routes*
log.fleet    → POST/PATCH/DELETE /vehicles*
adm.users    → /employees*, POST /businesses/:id/contacts
adm.roles    → /workspace/roles*
adm.audit    → GET /workspace/audit, GET /orders/:id/events
adm.billing  → PATCH /workspace
adm.api      → /api-keys*  (future)
```

Owner skips the check entirely (matches `permissions.jsx:64`).

### 2.4 Concurrency & integrity (the part Tier-1 doesn't solve)

Three places need a transaction with row-level locks. All are stock-mutating.

#### 2.4.1 Order placement — `POST /orders`

```
BEGIN ISOLATION LEVEL READ COMMITTED;
  -- Lock the inventory rows for every SKU in the order, in product_id order
  -- (deterministic order prevents deadlock with another concurrent placement
  -- that touches the same set of SKUs).
  SELECT product_id, on_hand, reserved
    FROM inventory
   WHERE product_id = ANY ($skus)
     AND warehouse_id = $wh
   ORDER BY product_id
     FOR UPDATE;

  -- Per line, ensure on_hand - reserved >= qty. Reject the whole order on
  -- the first failure (return 409 with shortage details).

  INSERT INTO orders (...) RETURNING id;
  INSERT INTO order_lines (...);
  UPDATE inventory SET reserved = reserved + delta_per_product WHERE ...;
  INSERT INTO inventory_movements (kind='reserve', ...) for each line;
  INSERT INTO order_events (kind='placed', ...);
  INSERT INTO activity_log (kind='order.placed', ...);
COMMIT;
```

Idempotency: `Idempotency-Key` header is hashed with the request body; the
first commit wins, repeats return the same `order.id`.

#### 2.4.2 Pick — `POST /orders/:id/pick`

```
BEGIN;
  SELECT 1 FROM orders WHERE id = $id AND stage = 'picking' FOR UPDATE;
  -- per line, deduct from the chosen lot (or default lot for non-perishables)
  UPDATE inventory     SET on_hand -= qty, reserved -= qty WHERE ...;
  UPDATE inventory_lots SET on_hand -= qty, reserved -= qty WHERE ...; -- if perishable
  INSERT INTO inventory_movements (kind='pick', ...);
  UPDATE orders SET stage='delivery', picked_by=$user, picked_at=now() WHERE id=$id;
  INSERT INTO order_events (kind='picked', ...);
COMMIT;
```

The `FOR UPDATE` on the order row prevents two pickers from picking the
same order simultaneously.

#### 2.4.3 Cancel / release reservation

When an order is cancelled before pick, run the reverse of placement:
`reserved -= qty`, write `inventory_movements (kind='release')`.

#### 2.4.4 Reservation timeout (cart abandonment, future)

`POST /cart/items` should auto-expire cart entries older than 30 minutes
(scheduled job: `DELETE FROM cart_items WHERE added_at < now() - interval '30 minutes'`).
This is a design choice; the prototype doesn't model it.

### 2.5 Multi-tenancy

**Choice: shared schema with `workspace_id` everywhere + Row-Level Security.**

```sql
ALTER TABLE orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON orders
  USING (workspace_id = current_setting('app.workspace_id')::uuid);
```

Application sets `SET LOCAL app.workspace_id = $jwt.workspace_id` at the
start of every transaction. Any handler that forgets to pass `workspace_id`
in WHERE clauses still cannot leak rows. Migration adds the same policy to
every table.

Alternatives considered and rejected:
- **Schema-per-tenant.** Better isolation but the workspace count is the supplier count, expected in the thousands within a year — too many schemas to manage.
- **DB-per-tenant.** Same problem, more expensive.

### 2.6 Audit trail

Two layers:

1. **`order_events`** — granular timeline per order; consumed by the order
   detail Notes/Activity tabs.
2. **`activity_log`** — workspace-wide event stream; consumed by the
   activity drawer (`improvements.jsx:52-111`) and admin audit log.

Every mutation handler emits one row in each. Writing is in the same TX as
the mutation; failures roll back the whole thing.

### 2.7 Real-time updates

The prototype refreshes by re-rendering local state. In production:

- **Server-Sent Events** on `/events?subscribe=orders,activity` — fan-out from a Redis pub/sub channel keyed by workspace.
- Activity drawer subscribes once per session; updates push into the drawer.
- Order list pages subscribe to `orders` channel and merge incoming stage
  changes into local state.

WebSockets are not required — SSE is enough for this read-volume.

### 2.8 Failure & error model

| HTTP | Meaning |
|---|---|
| `400` | request shape invalid (Zod / JSON Schema fails) |
| `401` | no/expired JWT |
| `403` | permission missing (returns `{ required_perm, current_perms }`) |
| `404` | resource not found OR not in tenant |
| `409` | concurrency / business-rule conflict — most importantly stock shortages on `POST /orders` (body: `{ shortages: [{ product_id, requested, available }] }`) |
| `422` | business rule violation that isn't a conflict (e.g. trying to invoice an order at stage `pending`) |
| `429` | rate-limited |

Error body: `{ error: { code: 'STOCK_SHORTAGE', message, details } }`.

---

## Tier 3 — Out of scope

Not designed here. Each is real future work but a separate exercise.

1. **Recurring orders.** Templates with cadence. The chat transcript flagged this; no prototype model.
2. **Returns & credit notes.** Driver records breakage; auto credit note; AR adjustment. Needed for beverage; not in prototype.
3. **Spain compliance.** Veri*factu (invoice chaining + AEAT registration), IIEE excise duty per alcoholic SKU, IRPF withholding for some payments. Country-specific; out of scope.
4. **Holded / Sage integration.** ES accounting platforms; webhook-driven export is the right shape (see 2.2.14), but the mapping is its own project.
5. **Driver mobile app.** Prototype is desktop-only. Server APIs above already shape correctly for mobile, but the client is new work.
6. **Multi-warehouse routing.** Schema supports it (`warehouses`, per-warehouse `inventory`), but no logic decides which warehouse fulfils which order.
7. **Contract pricing per business.** `business_price_overrides(business_id, product_id, unit_price)` would slot into the schema; the order-placement handler would consult it before reading `products.sale_price`. Not designed.
8. **Cash-flow forecast / margin alerts.** Pure analytics; need a feature design pass.
9. **Photo POD storage.** Need S3/GCS bucket strategy, signed URLs, retention. Schema slot is `deliveries.photo_urls jsonb` — implementation is a separate decision.
10. **AI assistant.** Pass-through to `window.claude.complete` is the prototype's pattern; real implementation needs a server-side proxy with the workspace context as system prompt + a rate limit. Designed at the endpoint level (`POST /ai/complete`); implementation is separate.

---

## Confidence summary

| Section | Confidence |
|---|---|
| Tier 1 (verified from prototype) | 97% — direct citations |
| 2.1 DB — identity, businesses, products, orders, lines, events | 90% |
| 2.1 DB — inventory ledger, lots, POD, payments | 80% |
| 2.2 API — per-transition orders endpoints | 92% |
| 2.2 API — analytics, dispatch, admin | 85% |
| 2.3 Permission map | 92% |
| 2.4 Concurrency & locks | 80% |
| 2.5 Multi-tenancy with RLS | 80% |
| 2.6 Audit trail | 90% |
| 2.7 Real-time (SSE) | 70% — viable but not the only choice |
| 2.8 Error model | 90% |
| Tier 3 (out of scope) | 100% — correctly flagged as not designed |

Overall: **95%** confident this is the right shape to hand to a backend
engineer as a starting design document. Expect them to push back on the
30-minute cart timeout (2.4.4), the SSE vs WebSocket choice (2.7), and the
shape of the bulk endpoint (2.2.7); those are deliberate choices, not
mistakes — they have alternatives and the team can pick.
