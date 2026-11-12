-- Magazin API — SQLite schema
-- Single-file relational store. Multi-tenant ready: every business row carries
-- workspace_id. One implicit warehouse per workspace; stock lives on `products`.

PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS workspaces (
  id           TEXT PRIMARY KEY,
  name         TEXT NOT NULL,
  vat_id       TEXT,
  address      TEXT,
  iban         TEXT,
  phone        TEXT,
  email        TEXT,
  invoice_note TEXT,          -- printed at the foot of every invoice (registry details, bank terms)
  country      TEXT NOT NULL DEFAULT 'XK',  -- VAT rates + tax id label (countries.ts)
  delivery_days TEXT NOT NULL DEFAULT '1,2,3,4,5,6',  -- ISO weekdays (1 = Mon) it delivers (delivery.ts)
  order_cutoff TEXT NOT NULL DEFAULT '16:00',       -- orders after this local time miss the next delivery day
  min_order    REAL NOT NULL DEFAULT 0,             -- smallest order total a shop may place; 0 = none
  vat_number   TEXT,         -- VAT registration number (Nr. TVSH), separate from the NUI in vat_id
  fiscal_mode  TEXT NOT NULL DEFAULT 'off',  -- consumer receipts: off | test | atk (fiscal-receipts.ts)
  fiscal_unit  TEXT,         -- ATK unit (business unit) number
  fiscal_pos   TEXT,         -- ATK POS number
  fiscal_key   TEXT,         -- test-mode signing key (never sent to the app)
  exempt_note  TEXT,         -- legal basis printed on invoices with 0% VAT lines (VAT law Art. 45 §1.11)
  terms_version     TEXT,    -- the Terms + Privacy Policy version the Owner accepted (legal.ts)
  terms_accepted_at TEXT,
  terms_accepted_by TEXT,
  plan_price    REAL NOT NULL DEFAULT 0,  -- Magazin's monthly price for this distributor, VAT incl.; 0 = free (billing.ts)
  trial_ends_on TEXT,                     -- last day of the free trial
  paid_until    TEXT,                     -- last day already paid for
  billing_note  TEXT,                     -- the operator's own note
  staff_limit   INTEGER,                  -- staff logins the plan allows (active + invited); NULL = no limit
  deletion_requested_at TEXT,             -- the Owner asked to delete it: gone 30 days later unless cancelled (workspace-data.ts)
  deletion_requested_by TEXT,
  owner_user_id TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL,
  phone         TEXT,
  avatar_color  TEXT,
  last_login_at TEXT,
  token_version INTEGER NOT NULL DEFAULT 0,  -- bumped on password change/reset; older tokens are refused
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS workspace_members (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  member_type  TEXT NOT NULL CHECK (member_type IN ('owner','employee','client_user')),
  role_key     TEXT,                         -- manager|finance|warehouse|driver|client|owner
  business_id  TEXT REFERENCES businesses(id) ON DELETE SET NULL,
  status       TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('invited','active','disabled')),
  phone        TEXT,
  zones        TEXT,                         -- a driver's delivery zones: JSON list of shop cities (dispatch.ts)
  invited_at   TEXT NOT NULL DEFAULT (datetime('now')),
  joined_at    TEXT,
  UNIQUE (workspace_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_members_ws ON workspace_members (workspace_id, member_type, status);

-- Sessions ended by "Sign out" (POST /auth/logout): the token's id until the
-- token would have expired anyway (expires_at, Unix seconds). auth.ts refuses them.
CREATE TABLE IF NOT EXISTS revoked_tokens (
  jti        TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

-- One-time links in emails (auth-links.ts): "Forgot password?" and invites.
-- Only a SHA-256 of the token is kept; a link works once, until expires_at.
CREATE TABLE IF NOT EXISTS auth_links (
  id         TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  purpose    TEXT NOT NULL CHECK (purpose IN ('reset','invite')),
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  member_id  TEXT REFERENCES workspace_members(id) ON DELETE CASCADE,   -- invite: the membership it opens
  expires_at TEXT NOT NULL,
  used_at    TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_auth_links_user ON auth_links (user_id, purpose);

-- Magazin's own monthly invoices to each distributor (billing.ts). The
-- operator's records: no foreign key, so deleting a workspace keeps them, with
-- the buyer frozen in buyer_json. Never deleted; a mistake is voided with a reason.
CREATE TABLE IF NOT EXISTS platform_invoices (
  id          TEXT PRIMARY KEY,
  number      TEXT NOT NULL UNIQUE,        -- MZ-<year>-NNNN
  workspace_id TEXT NOT NULL,
  buyer_json  TEXT NOT NULL,
  period_from TEXT NOT NULL,
  period_to   TEXT NOT NULL,
  amount      REAL NOT NULL,               -- VAT included
  vat_rate    REAL NOT NULL DEFAULT 0,
  issued_on   TEXT NOT NULL,
  due_on      TEXT NOT NULL,
  status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','paid','void')),
  paid_on     TEXT,
  void_reason TEXT,
  reminded_on TEXT,                        -- the "overdue" email went out
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_platform_inv_ws ON platform_invoices (workspace_id, status);

-- Crashes on the server and in the apps (errors.ts), for whoever runs this
-- server. One row per distinct error (fingerprint), with a count. Kept 90 days.
CREATE TABLE IF NOT EXISTS error_reports (
  id           TEXT PRIMARY KEY,
  fingerprint  TEXT NOT NULL UNIQUE,
  source       TEXT NOT NULL CHECK (source IN ('server','app')),
  message      TEXT NOT NULL,
  stack        TEXT,
  path         TEXT,                     -- server: method + route; app: the screen
  workspace_id TEXT REFERENCES workspaces(id) ON DELETE SET NULL,
  user_id      TEXT REFERENCES users(id) ON DELETE SET NULL,
  user_agent   TEXT,
  version      TEXT,                     -- the app build (its bundle hash)
  count        INTEGER NOT NULL DEFAULT 1,
  first_at     TEXT NOT NULL,
  last_at      TEXT NOT NULL,
  emailed_at   TEXT,                     -- last alert to ALERT_EMAIL (at most hourly)
  resolved_at  TEXT                      -- "Mark fixed"; cleared when it happens again
);
CREATE INDEX IF NOT EXISTS idx_errors_last ON error_reports (resolved_at, last_at);

CREATE TABLE IF NOT EXISTS businesses (
  id                 TEXT PRIMARY KEY,
  workspace_id       TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  code               TEXT NOT NULL,
  name               TEXT NOT NULL,
  city               TEXT NOT NULL DEFAULT '',
  address            TEXT,
  vat_id             TEXT,     -- customer's tax id (NUI / NIF), printed on their invoices
  vat_number         TEXT,     -- customer's VAT registration number (Nr. TVSH), if VAT-registered
  kind               TEXT NOT NULL DEFAULT 'business',  -- 'consumer' = an individual: deliveries get a fiscal receipt
  contact_name       TEXT,
  email              TEXT,
  phone              TEXT,
  tier               TEXT NOT NULL DEFAULT 'Silver',
  credit_limit       REAL NOT NULL DEFAULT 0,
  balance            REAL NOT NULL DEFAULT 0,
  payment_terms_days INTEGER NOT NULL DEFAULT 30,
  color              TEXT,
  notes              TEXT,
  status             TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','on_hold','archived')),
  deleted_at         TEXT,
  created_at         TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at         TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (workspace_id, code)
);
CREATE INDEX IF NOT EXISTS idx_biz_ws ON businesses (workspace_id, status);

CREATE TABLE IF NOT EXISTS products (
  id             TEXT PRIMARY KEY,
  workspace_id   TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  sku            TEXT NOT NULL,
  name           TEXT NOT NULL,
  brand          TEXT,
  supplier       TEXT,
  category       TEXT DEFAULT 'Other',
  description    TEXT,
  image_url      TEXT,
  barcode        TEXT,
  abv            REAL,
  unit           TEXT NOT NULL DEFAULT 'bottle',
  units_per_case INTEGER NOT NULL DEFAULT 1,
  volume         TEXT,
  cost_price     REAL,
  sale_price     REAL NOT NULL,
  vat_rate       REAL NOT NULL DEFAULT 21,
  min_order_qty  INTEGER NOT NULL DEFAULT 1,
  reorder_qty    INTEGER NOT NULL DEFAULT 0,
  par_level      INTEGER NOT NULL DEFAULT 0,
  weight_kg      REAL,
  width_cm       REAL,
  height_cm      REAL,
  depth_cm       REAL,
  active         INTEGER NOT NULL DEFAULT 1,
  featured       INTEGER NOT NULL DEFAULT 0,
  perishable     INTEGER NOT NULL DEFAULT 0,
  age_restricted INTEGER NOT NULL DEFAULT 0,
  returnable     INTEGER NOT NULL DEFAULT 0,   -- comes in a crate/keg the shop gives back (empties.ts)
  deposit        REAL NOT NULL DEFAULT 0,      -- value of that crate/keg, for what a shop's empties are worth
  on_hand        INTEGER NOT NULL DEFAULT 0,
  reserved       INTEGER NOT NULL DEFAULT 0,
  deleted_at     TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (workspace_id, sku)
);
CREATE INDEX IF NOT EXISTS idx_prod_ws ON products (workspace_id, active);

CREATE TABLE IF NOT EXISTS inventory_movements (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  product_id    TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('receive','reserve','release','pick','adjust','writeoff','return')),
  on_hand_delta INTEGER NOT NULL DEFAULT 0,
  reserved_delta INTEGER NOT NULL DEFAULT 0,
  ref_type      TEXT,
  ref_id        TEXT,
  performed_by  TEXT REFERENCES users(id),
  note          TEXT,
  at            TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_mov_prod ON inventory_movements (workspace_id, product_id, at);

CREATE TABLE IF NOT EXISTS orders (
  id             TEXT PRIMARY KEY,
  workspace_id   TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  code           TEXT NOT NULL,
  business_id    TEXT NOT NULL REFERENCES businesses(id),
  channel        TEXT NOT NULL DEFAULT 'Portal' CHECK (channel IN ('Portal','Phone','Email','Manual')),
  priority       TEXT NOT NULL DEFAULT 'Normal' CHECK (priority IN ('Low','Normal','High')),
  stage          TEXT NOT NULL DEFAULT 'pending'
                 CHECK (stage IN ('pending','approved','picking','delivery','delivered','cancelled')),
  notes          TEXT,
  subtotal       REAL NOT NULL DEFAULT 0,
  vat_total      REAL NOT NULL DEFAULT 0,
  total          REAL NOT NULL DEFAULT 0,
  placed_at      TEXT NOT NULL DEFAULT (datetime('now')),
  approved_by    TEXT REFERENCES users(id),  approved_at  TEXT,
  invoiced_by    TEXT REFERENCES users(id),  invoiced_at  TEXT,
  picked_by      TEXT REFERENCES users(id),  picked_at    TEXT,
  driver_user_id TEXT REFERENCES users(id),  delivered_at TEXT,
  cancelled_by   TEXT REFERENCES users(id),  cancelled_at TEXT,
  cancel_reason  TEXT,
  delivery_date  TEXT,          -- YYYY-MM-DD the shop expects it (delivery.ts)
  standing_order_id TEXT,       -- set when a standing order created it (routes/standing.ts)
  van_load_id    TEXT,          -- a sale from this van load (van.ts): delivered and invoiced at once
  UNIQUE (workspace_id, code)
);
CREATE INDEX IF NOT EXISTS idx_ord_ws ON orders (workspace_id, stage, placed_at);
CREATE INDEX IF NOT EXISTS idx_ord_biz ON orders (workspace_id, business_id, placed_at);

CREATE TABLE IF NOT EXISTS order_lines (
  id               TEXT PRIMARY KEY,
  order_id         TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id       TEXT NOT NULL REFERENCES products(id),
  sku              TEXT NOT NULL,
  name_at_purchase TEXT NOT NULL,
  qty              INTEGER NOT NULL CHECK (qty > 0),
  unit_price       REAL NOT NULL,
  vat_rate         REAL NOT NULL DEFAULT 21,
  line_total       REAL NOT NULL,
  list_price       REAL,                 -- catalog price before a promotion (NULL on old rows = unit_price)
  discount_pct     REAL NOT NULL DEFAULT 0,
  promotion_id     TEXT,                 -- the promotion that set the discount, if any
  shop_price_id    TEXT                  -- or the shop's own price (shop_prices), if that was cheaper
);
CREATE INDEX IF NOT EXISTS idx_lines_ord ON order_lines (order_id);

CREATE TABLE IF NOT EXISTS order_events (
  id            TEXT PRIMARY KEY,
  order_id      TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  actor_user_id TEXT REFERENCES users(id),
  kind          TEXT NOT NULL,
  from_stage    TEXT,
  to_stage      TEXT,
  payload       TEXT,
  at            TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_events_ord ON order_events (order_id, at);
CREATE INDEX IF NOT EXISTS idx_events_at ON order_events (at);  -- GET /orders?since=

CREATE TABLE IF NOT EXISTS invoices (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  code         TEXT NOT NULL,
  business_id  TEXT NOT NULL REFERENCES businesses(id),
  order_id     TEXT REFERENCES orders(id),
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('draft','open','paid','void')),
  issue_date   TEXT,
  due_date     TEXT,
  subtotal     REAL NOT NULL DEFAULT 0,
  vat_total    REAL NOT NULL DEFAULT 0,
  total        REAL NOT NULL DEFAULT 0,
  amount_paid  REAL NOT NULL DEFAULT 0,
  amount_credited REAL NOT NULL DEFAULT 0, -- returns credited by credit notes (returns.ts); due = total − paid − credited
  supply_date  TEXT,          -- date of supply when it differs from the issue date
  seller_json  TEXT,          -- seller and buyer frozen at issue (fiscal-docs.ts)
  buyer_json   TEXT,
  hash         TEXT,          -- its entry in fiscal_journal; NULL = issued before the register
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (workspace_id, code)
);
CREATE INDEX IF NOT EXISTS idx_inv_ws ON invoices (workspace_id, status);

CREATE TABLE IF NOT EXISTS payments (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  invoice_id   TEXT REFERENCES invoices(id),
  business_id  TEXT NOT NULL REFERENCES businesses(id),
  method       TEXT NOT NULL DEFAULT 'transfer',
  amount       REAL NOT NULL CHECK (amount > 0),
  received_on  TEXT NOT NULL DEFAULT (date('now')),
  reference    TEXT,
  recorded_by  TEXT REFERENCES users(id),
  order_id     TEXT REFERENCES orders(id), -- set when a driver collected it at the door (cash.ts)
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  -- Undone (payments.ts → undoPayment): booked by mistake. The row stays; it no longer counts.
  undone_at    TEXT,
  undone_on    TEXT,                       -- the workspace's own day of the undo (the statement's line)
  undone_by    TEXT REFERENCES users(id),
  undo_reason  TEXT
);

CREATE TABLE IF NOT EXISTS deliveries (
  order_id       TEXT PRIMARY KEY REFERENCES orders(id) ON DELETE CASCADE,
  signed_by_name TEXT,
  notes          TEXT,
  exception      TEXT NOT NULL DEFAULT 'none' CHECK (exception IN ('none','damaged','refused','partial')),
  delivered_at   TEXT NOT NULL DEFAULT (datetime('now')),
  delivered_by   TEXT REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS activity_log (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  actor_user_id TEXT REFERENCES users(id),
  actor_name    TEXT,
  kind          TEXT NOT NULL,
  severity      TEXT NOT NULL DEFAULT 'info' CHECK (severity IN ('info','ok','warning','error','critical')),
  message       TEXT NOT NULL,
  ref           TEXT,
  at            TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_activity_ws ON activity_log (workspace_id, at);

CREATE TABLE IF NOT EXISTS counters (
  workspace_id TEXT NOT NULL,
  name         TEXT NOT NULL,
  value        INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (workspace_id, name)
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  workspace_id TEXT NOT NULL,
  key          TEXT NOT NULL,
  scope        TEXT NOT NULL,
  response     TEXT NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (workspace_id, key, scope)
);

-- Phones that get notifications while the app is closed (push.ts).
CREATE TABLE IF NOT EXISTS push_devices (
  token        TEXT PRIMARY KEY,
  user_id      TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  platform     TEXT NOT NULL CHECK (platform IN ('android','ios')),
  lang         TEXT NOT NULL DEFAULT 'en',
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_push_user ON push_devices (workspace_id, user_id);

-- Standing orders: "every Monday and Thursday, these lines" (routes/standing.ts).
-- The runner places a pending order when the next delivery day is one of
-- `days`, so the shop can still change it before the cut-off.
CREATE TABLE IF NOT EXISTS standing_orders (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  business_id  TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  days         TEXT NOT NULL,              -- ISO weekdays of delivery, "1,4"
  lines        TEXT NOT NULL,              -- JSON [{ "productId": "…", "qty": 3 }]
  notes        TEXT,
  active       INTEGER NOT NULL DEFAULT 1,
  created_by   TEXT REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_standing_ws ON standing_orders (workspace_id, active);

-- One row per delivery day a standing order was handled for, so it runs once.
CREATE TABLE IF NOT EXISTS standing_order_runs (
  standing_order_id TEXT NOT NULL REFERENCES standing_orders(id) ON DELETE CASCADE,
  delivery_date     TEXT NOT NULL,
  order_id          TEXT REFERENCES orders(id) ON DELETE SET NULL,
  status            TEXT NOT NULL CHECK (status IN ('placed','partial','skipped')),
  detail            TEXT,
  at                TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (standing_order_id, delivery_date)
);

-- Volume discounts (promotions.ts): a product, a category or the whole
-- catalog; "min_qty or more → discount_pct off"; optional tiers and dates.
CREATE TABLE IF NOT EXISTS promotions (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name         TEXT NOT NULL,
  product_id   TEXT REFERENCES products(id) ON DELETE CASCADE,
  category     TEXT,
  min_qty      INTEGER NOT NULL DEFAULT 1,
  discount_pct REAL NOT NULL CHECK (discount_pct > 0 AND discount_pct <= 90),
  tiers        TEXT NOT NULL DEFAULT '',   -- "Gold,Platinum"; empty = every shop
  starts_on    TEXT,
  ends_on      TEXT,
  active       INTEGER NOT NULL DEFAULT 1,
  announced_at TEXT,                       -- pushed to the shops (push.ts), once
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_promos_ws ON promotions (workspace_id, active);

-- Credit notes: the only way to correct or cancel an issued invoice
-- (fiscal-docs.ts). Parties and lines are frozen copies of the invoice's.
CREATE TABLE IF NOT EXISTS credit_notes (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  code         TEXT NOT NULL,                -- CN-2026-00001
  invoice_id   TEXT NOT NULL REFERENCES invoices(id),
  business_id  TEXT NOT NULL REFERENCES businesses(id),
  issue_date   TEXT NOT NULL,
  reason       TEXT NOT NULL,
  subtotal     REAL NOT NULL,
  vat_total    REAL NOT NULL,
  total        REAL NOT NULL,
  lines_json   TEXT NOT NULL,
  seller_json  TEXT NOT NULL,
  buyer_json   TEXT NOT NULL,
  hash         TEXT,
  kind         TEXT NOT NULL DEFAULT 'cancel', -- 'cancel' = the whole invoice; 'return' = goods given back at delivery
  created_by   TEXT REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (workspace_id, code)
);

-- The register of issued fiscal documents: append-only, hash-chained
-- (fiscal-docs.ts → seal / verifyJournal). The triggers make the database
-- itself refuse to change or remove an entry.
CREATE TABLE IF NOT EXISTS fiscal_journal (
  seq          INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  doc_type     TEXT NOT NULL CHECK (doc_type IN ('invoice','credit_note','receipt')),
  doc_id       TEXT NOT NULL,
  code         TEXT NOT NULL,
  hash         TEXT NOT NULL,
  prev_hash    TEXT NOT NULL,
  at           TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_journal_ws ON fiscal_journal (workspace_id, seq);
CREATE TRIGGER IF NOT EXISTS fiscal_journal_no_update BEFORE UPDATE ON fiscal_journal
  BEGIN SELECT RAISE(ABORT, 'the fiscal register is append-only'); END;
CREATE TRIGGER IF NOT EXISTS fiscal_journal_no_delete BEFORE DELETE ON fiscal_journal
  WHEN (SELECT COUNT(*) FROM workspaces WHERE id = OLD.workspace_id) > 0
  BEGIN SELECT RAISE(ABORT, 'the fiscal register is append-only'); END;

-- Fiscal receipts for sales to final consumers (fiscal-receipts.ts). Sealed in
-- fiscal_journal like invoices; never edited: a cancellation receipt cancels one.
CREATE TABLE IF NOT EXISTS fiscal_receipts (
  id             TEXT PRIMARY KEY,
  workspace_id   TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  order_id       TEXT REFERENCES orders(id),
  business_id    TEXT REFERENCES businesses(id),
  kind           TEXT NOT NULL CHECK (kind IN ('regular','cancellation')),
  ref_receipt_id TEXT REFERENCES fiscal_receipts(id),
  cancelled_by   TEXT,
  number         INTEGER NOT NULL,             -- running number (FR-00000001)
  daily_no       INTEGER NOT NULL,             -- receipt number of the day
  issued_at      TEXT NOT NULL,                -- local time, YYYY-MM-DDTHH:MM:SS
  payload_json   TEXT NOT NULL,                -- the receipt as issued
  total          REAL NOT NULL,
  mode           TEXT NOT NULL CHECK (mode IN ('test','atk')),
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','fiscalized')),
  nuikf          TEXT,                         -- ATK's unique receipt number (TEST-… in test mode)
  qr             TEXT,
  signature      TEXT,
  attempts       INTEGER NOT NULL DEFAULT 0,
  last_error     TEXT,
  fiscalized_at  TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (workspace_id, number)
);
CREATE INDEX IF NOT EXISTS idx_receipts_ws ON fiscal_receipts (workspace_id, status);

-- Returnable packaging (empties.ts): crates and kegs a shop holds. One row per
-- change: +qty delivered full, -qty given back empty, +/- a counted correction.
-- A shop's balance per product is the sum; rows are never edited.
CREATE TABLE IF NOT EXISTS empties_movements (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  business_id  TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  product_id   TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  order_id     TEXT REFERENCES orders(id) ON DELETE SET NULL,
  kind         TEXT NOT NULL CHECK (kind IN ('delivered','returned','adjusted')),
  qty          INTEGER NOT NULL,
  note         TEXT,
  performed_by TEXT REFERENCES users(id),
  at           TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_empties_biz ON empties_movements (workspace_id, business_id, product_id);

-- Purchase invoices from suppliers, for the purchase book (purchase-book.ts):
-- typed in from the supplier's invoice; VAT per rate as on that invoice.
CREATE TABLE IF NOT EXISTS purchase_invoices (
  id            TEXT PRIMARY KEY,
  workspace_id  TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  supplier      TEXT NOT NULL,
  supplier_nui  TEXT,
  supplier_vat  TEXT,
  number        TEXT NOT NULL,
  issue_date    TEXT NOT NULL,
  rates_json    TEXT NOT NULL,              -- {"18": {"net": 100, "vat": 18}, ...}
  net           REAL NOT NULL,
  vat           REAL NOT NULL,
  total         REAL NOT NULL,
  note          TEXT,
  created_by    TEXT REFERENCES users(id),
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  deleted_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_purchases_ws ON purchase_invoices (workspace_id, issue_date);

-- Goods the shop gave back at delivery (returns.ts): the driver records them,
-- a credit note covers them at once, and the warehouse checks what arrived
-- (received_at). Refused or wrong goods go back into stock; damaged or
-- expired ones are a loss.
CREATE TABLE IF NOT EXISTS order_returns (
  id             TEXT PRIMARY KEY,
  workspace_id   TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  order_id       TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  business_id    TEXT NOT NULL REFERENCES businesses(id),
  product_id     TEXT NOT NULL REFERENCES products(id),
  sku            TEXT NOT NULL,
  name           TEXT NOT NULL,
  qty            INTEGER NOT NULL CHECK (qty > 0),
  unit_price     REAL NOT NULL,             -- VAT-inclusive, as on the order line
  reason         TEXT NOT NULL CHECK (reason IN ('damaged','refused','wrong','expired')),
  credit_note_id TEXT REFERENCES credit_notes(id),
  recorded_by    TEXT REFERENCES users(id),
  recorded_at    TEXT NOT NULL DEFAULT (datetime('now')),
  received_qty   INTEGER,                   -- what the warehouse counted; NULL = not checked yet
  received_by    TEXT REFERENCES users(id),
  received_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_returns_ws ON order_returns (workspace_id, received_at, recorded_at);
CREATE INDEX IF NOT EXISTS idx_returns_order ON order_returns (order_id);

-- Prices agreed with one shop (shop-prices.ts): a fixed price or a percent off
-- for one product, or a percent off the whole catalog (product_id NULL),
-- optionally until ends_on. Orders record which one priced a line
-- (order_lines.shop_price_id).
CREATE TABLE IF NOT EXISTS shop_prices (
  id           TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  business_id  TEXT NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  product_id   TEXT REFERENCES products(id) ON DELETE CASCADE,
  kind         TEXT NOT NULL CHECK (kind IN ('price','pct')),
  value        REAL NOT NULL CHECK (value > 0),
  ends_on      TEXT,
  created_by   TEXT REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_shop_prices_one ON shop_prices (workspace_id, business_id, COALESCE(product_id, ''));

-- A driver's cash for one day (cash.ts): the cash payments they took at the
-- door (payments.order_id), handed over (declared) and counted by Finance.
-- A count below what was expected is recorded as the difference; nothing else.
CREATE TABLE IF NOT EXISTS cash_handovers (
  id             TEXT PRIMARY KEY,
  workspace_id   TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  driver_user_id TEXT NOT NULL REFERENCES users(id),
  day            TEXT NOT NULL,              -- YYYY-MM-DD, the payments' received_on
  declared       REAL,                       -- what the driver's phone showed at Hand over
  declared_at    TEXT,
  expected       REAL,                       -- what the payments added up to when counted
  counted        REAL,
  difference     REAL,                       -- counted − expected (negative = short)
  note           TEXT,
  confirmed_by   TEXT REFERENCES users(id),
  confirmed_at   TEXT,
  UNIQUE (workspace_id, driver_user_id, day)
);

-- Shop credit (shop-credit.ts): money the distributor owes a shop. One row per
-- movement, never changed or removed (the triggers below refuse it; deleting
-- the whole workspace removes them with it). A positive amount is credit the
-- shop gains: goods it gave back after it had paid (return), a paid invoice
-- cancelled (cancel), cash taken at the door above what was due (overpaid,
-- with that cash payment). A negative amount is credit used on an invoice
-- (applied, with its 'credit' payment) or paid back (refund, cash or transfer).
-- A 'credit' payment that is undone gives its credit back (unapplied, positive,
-- with that payment). A shop's available credit is the sum, and it never goes below 0.
CREATE TABLE IF NOT EXISTS shop_credits (
  id             TEXT PRIMARY KEY,
  workspace_id   TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  business_id    TEXT NOT NULL REFERENCES businesses(id),
  amount         REAL NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('return','cancel','overpaid','applied','refund','correction','unapplied')),
  invoice_id     TEXT REFERENCES invoices(id),
  credit_note_id TEXT REFERENCES credit_notes(id),
  payment_id     TEXT REFERENCES payments(id),   -- overpaid: the door-cash payment; correction: the same one, taken back; applied/unapplied: the 'credit' payment
  method         TEXT CHECK (method IN ('cash','transfer')),   -- how a refund was paid
  reference      TEXT,
  note           TEXT,
  on_date        TEXT NOT NULL,             -- the workspace's own day, like payments.received_on
  created_by     TEXT REFERENCES users(id),
  created_at     TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK ((kind IN ('return','cancel','overpaid','unapplied') AND amount > 0) OR (kind IN ('applied','refund','correction') AND amount < 0))
);
CREATE INDEX IF NOT EXISTS idx_shop_credits_biz ON shop_credits (workspace_id, business_id);
CREATE TRIGGER IF NOT EXISTS shop_credits_no_update BEFORE UPDATE ON shop_credits
  BEGIN SELECT RAISE(ABORT, 'shop credit is append-only'); END;
CREATE TRIGGER IF NOT EXISTS shop_credits_no_delete BEFORE DELETE ON shop_credits
  WHEN (SELECT COUNT(*) FROM workspaces WHERE id = OLD.workspace_id) > 0
  BEGIN SELECT RAISE(ABORT, 'shop credit is append-only'); END;

-- Van sales (van.ts): stock the warehouse loads into a driver's van, not for any
-- order. Loading takes it out of the warehouse (on_hand, a 'pick' movement with
-- ref_type 'van'); the driver sells from it (orders.van_load_id); in the evening
-- the warehouse counts what came back (`counted`, a 'return' movement). In the
-- van now = qty − sold − counted; after the count that is what is missing.
-- One load per driver is open (or back, waiting for the count) at a time.
CREATE TABLE IF NOT EXISTS van_loads (
  id             TEXT PRIMARY KEY,
  workspace_id   TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  driver_user_id TEXT NOT NULL REFERENCES users(id),
  status         TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','back','checked')),
  loaded_by      TEXT REFERENCES users(id),
  loaded_at      TEXT NOT NULL DEFAULT (datetime('now')),
  back_at        TEXT,                        -- the driver pressed "Back at the warehouse"
  checked_by     TEXT REFERENCES users(id),
  checked_at     TEXT                         -- the warehouse counted what came back
);
CREATE INDEX IF NOT EXISTS idx_van_loads_ws ON van_loads (workspace_id, driver_user_id, status);
CREATE TABLE IF NOT EXISTS van_load_lines (
  id         TEXT PRIMARY KEY,
  load_id    TEXT NOT NULL REFERENCES van_loads(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  qty        INTEGER NOT NULL CHECK (qty > 0),   -- loaded (top-ups add to it)
  counted    INTEGER CHECK (counted >= 0),       -- came back, counted by the warehouse
  UNIQUE (load_id, product_id)
);

-- An order has one invoice: the delivery, a cancel and the order list find it
-- by order; an invoice's payments are read for its page and the shop credit used.
CREATE INDEX IF NOT EXISTS idx_inv_order ON invoices (order_id);
CREATE INDEX IF NOT EXISTS idx_pay_invoice ON payments (invoice_id);
