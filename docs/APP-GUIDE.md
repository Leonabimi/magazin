# Magazin — App guide (every screen, by role)

A walkthrough of every screen in the app, organized by **who's using it**:
the Owner, each Staff role, and a Client (shop). It shows what the product
does without running it. How the code is built: [`../ARCHITECTURE.md`](../ARCHITECTURE.md).
How to work in the repo: [`../CLAUDE.md`](../CLAUDE.md).

Screenshots live in `docs/screenshots/` and were captured against the live
app with the Playwright script at `e2e/tour-screenshots.spec.js` (see
[Regenerating these screenshots](#regenerating-these-screenshots) below). All
of them show the **Northwind Drinks** demo workspace from the `e2e/`
data-builder — one of the 3 magazines described in `e2e/report/SUMMARY.md`.

For setup/run instructions see [`README.md`](../README.md). This file is about *what each
screen does*, not how to install anything.

## The one-platform, three-doors model

Everyone signs in from the same screen and picks a door:

| ![Login — Owner](screenshots/00-login-owner.png) | ![Login — Staff](screenshots/00-login-staff.png) | ![Login — Client](screenshots/00-login-client.png) |
|---|---|---|

- **Owner** — runs the distribution business: catalog, clients, team, orders, finance, analytics.
- **Staff** — an employee with one of 4 roles (General Manager, Finance, Warehouse, Driver), each seeing only the tools their job needs.
- **Client** — a shop/bar/restaurant that buys from the Owner: browses the catalog, places orders, tracks deliveries, pays invoices.

All three log in against the same backend and the same order pipeline:
`pending → approved → invoiced (picking) → picked (delivery) → delivered`.
Every role above sees a different slice of that one pipeline.

---

## 1. Owner — running the distribution business

Signed in as `owner@northwind.test`. The Owner is the only role with the full
sidebar: 10 day-to-day screens, plus 3 admin-only screens under "Owner".

### Dashboard
![Owner dashboard](screenshots/01-owner-dashboard.png)
Landing screen after sign-in. KPI tiles (revenue without VAT over 30 days against the 30
before, gross margin, orders awaiting approval, receivables with what is
overdue) plus a 5-step "getting started"
checklist for a brand-new workspace (create account → invite team → add
businesses → add products → receive first order). **Shops to call** lists
regular customers who stopped ordering (silent for twice their usual gap
between orders, `src/prototype/insights.ts`) with the value they would have
ordered; the Manager sees the same under Alerts.

**Revenue is shown without VAT** everywhere the Owner sees it: the dashboard tile, chart and
top customers and products, the weekly recap and Analytics. Each order line comes out of the VAT
rate it was sold at (`orderNet` in `src/prototype/margin.ts`; `GET /analytics/dashboard` gives the
same as `revenue_net`), and the labels say "excl. VAT". What is owed or paid keeps its VAT:
invoices, balances, open-order values and cart and order totals. The 30-day chart has one bar per
local calendar day, also on the days the clocks change.

**Only what was sold counts** in revenue and margin: goods the shop gave back at
delivery are left out (10 delivered, 4 returned counts 6), and so is an order
whose invoice was cancelled by a credit note after delivery (`soldLines` in
`src/prototype/margin.ts`; the dashboard API does the same).

**Gross margin** leaves VAT out of both sides. Cost prices are entered
without VAT (what you pay the brewery or supplier), while sale prices and
order lines include it, so each line's sales count without the VAT it was
sold at: margin = (sales without VAT − cost) / sales without VAT. Birra Peja
at €14.40 with 18% VAT is €12.20 without; at a cost of €10.20 that is 16.4%.
A product without a cost price counts at 60% of its price without VAT, and
the tile then says "(est.)". It reads "healthy" from 15% and turns amber
below 8% (`src/prototype/margin.ts`; `GET /analytics/dashboard` gives the
same figure).

### Businesses
![Owner businesses](screenshots/02-owner-businesses.png)
The client roster — every shop/bar/restaurant this magazine supplies. Each
card shows what the shop owes (**Outstanding**). There are no shop tiers and no
credit limits: every shop gets the same deals, and an order is never held back
for what the shop owes. "Add business" is also where a supplier onboards a new client; the
shop's people then get a **client-portal login** from the card's **Portal
logins** button (`POST /businesses/:id/contacts`). A shop you owe money to
shows **Shop credit** on its card: tap it to see why, use it on an invoice or
pay it back (see Shop credit below).

Who does what with shops (the server checks it, the screen shows only what is allowed):

| | Add or remove a shop | Portal logins | Shop details | Payment terms |
|---|---|---|---|---|
| Owner | yes | yes | yes | yes |
| General Manager | yes | yes | yes | read-only, "Set by Finance" |
| Finance | — | — | read-only | yes |

A shop the General Manager adds starts with 30-day terms until Finance
changes them. A portal login needs an email that has no Magazin login yet: an email
already used by another supplier's workspace is refused ("this email already has
a Magazin login — use a different email").

### Team
![Owner team](screenshots/03-owner-team.png)
The employee roster. "Invite employee" creates a login with one of 4 roles
(General Manager, Finance, Warehouse, Driver) — the role determines exactly
which screens that person gets in the Staff portal (see §2). The email must not
have a Magazin login already (one login belongs to one workspace); inviting
someone you removed earlier brings their login back.

The plan sets how many staff logins a company may have (Start 10, Biznes 30,
Pro no limit). Active and invited staff count; the Owner, shop logins and
removed staff don't. When the plan is full, a new invite (or bringing a removed
login back) is refused with "Your plan allows 10 staff logins": remove someone
first or ask for a bigger plan. Nobody is switched off when a plan is smaller
than the team. The Owner sees "7 of 10 staff logins" under **Magazin subscription**.

When the server sends email (`SMTP_URL`, `docs/DEPLOY.md`), the new person gets
an email (Albanian and English) with a link to set their own password. It works
for 7 days. Their card says **Invite sent** until they open it, with **Send
invite again** for a new link. Without email, or when you type a password, you
get a temporary password to pass on, as before. **Businesses → Portal logins**
works the same way for shop logins.

A driver's card shows their **Delivery zones**: the shop cities whose picked
orders go to them (see Dispatch). They can be set when inviting a driver (the
Owner sees **Delivery zones** under the Driver role) or later with **Edit**. Both
list every city a shop is in, and a box takes any other city; accents and
capitals don't matter ("Fushë Kosovë" = "fushe kosove"). A driver
with no zone gets the orders of cities no driver covers. Only the Owner sets
zones.

Only the Owner manages every login. Someone else with the team right (the
General Manager) may create, reset, change or disable only a login whose role's
rights they all hold themselves, and give only such a role: today that is
Manager and Driver logins (and shop logins). Finance (payments, refunds,
cancelling invoices) and Warehouse (stock adjustments) are the Owner's, and
nobody but the Owner touches the Owner (`backend/src/routes/team.ts`).

### Products
![Owner products](screenshots/04-owner-products.png)
The catalog every client sees. Each card shows price, stock on hand, and
units reserved against open orders. "Add product" / clicking a card opens
the product form (SKU, category, price, VAT, par level, image). The **cost
price is without VAT** and the **sale price includes it**; the form's preview
shows the price without VAT, the margin on it, and the stock value at cost.
Editing a product: **Stock on hand** is read-only (use **Receive stock**), **Reorder qty** saves,
and clearing the cost price clears it (the margin then estimates it). The preview's **Case price**
is the price itself for a product sold by the case, carton, box or pallet, and price × units per case
for one sold by the bottle or can. A save the server refuses (a duplicate SKU, say) keeps the form
open with what was typed. Clearing a shop's email in Businesses clears it.
**Import** loads a whole catalog from a CSV (Excel/Sheets, English, Albanian
or Spanish headers; up to 5,000 products at a time; checked first, all-or-nothing, `POST /products/import`),
and **Export** writes the same columns. The template and the export call them
`price incl. vat` and `cost excl. vat` (`çmimi me tvsh`, `kosto pa tvsh`);
files with the older `price` / `cost` headings still import. In the phone app, exports open the share sheet
(`MagazinFiles` plugin).

### Orders
![Owner orders](screenshots/05-owner-orders.png)
Every order across every client, filterable by saved views (All / Awaiting
approval / High priority / In flight / Delivered). **New order** (also on the
Manager's task list) enters an order for a shop taken by phone, or **pasted
from a WhatsApp / Viber / email message**: `src/prototype/order-parse.ts` reads
quantities and product names in Albanian or English ("20 arka peja, dy raki"),
tolerates typos and uses sizes ("0.5", "1,5L") to pick the right product. Lines
it is unsure of are marked for a person to check (`screens/new-order.tsx`).
**Change order** (order detail) edits lines, delivery day and note until the
order is invoiced; a shop can change its own order until it is approved
(`PATCH /orders/:id`: the stock reservation moves by the difference, lines
already ordered keep their price). Clicking a row opens the order detail modal:

![Order detail](screenshots/12-owner-order-detail.png)
Shows the pipeline stepper (Pending → Approved → Picking → Out → Delivered),
customer + order totals, and a pre-flight checklist (stock available, credit
OK, no overdue invoices, delivery zone covered) before the Owner can approve.

### Barcode scanning
Products carry a barcode (EAN/UPC; the Kosovo demo gives each one an in-store
`20…` code). Three ways to read one (`src/prototype/barcode.ts`):
- a USB or Bluetooth scanner, including those built into warehouse phones
  (they type the code and press Enter)
- the camera: the browser's own reader where there is one, else a WebAssembly
  reader the app loads only then
- typing it

Where it is used:
- **Receive stock** (Products, and Warehouse → Inventory): scan each product
  that arrived, enter how many, and it is added to stock.
- **Pick list** (order detail): each scan ticks off one unit, and a product
  that isn't in the order is flagged straight away.
- **Shop catalog → Scan**: each scan adds one to the cart.

The camera is allowed for the app's own pages only (`Permissions-Policy`,
Android `CAMERA`, iOS `NSCameraUsageDescription`, Electron `media`).

### Promotions
Volume discounts: "10+ cases of Birra Peja → 8% off". A promotion targets one
product, a category or the whole catalog, for every shop, optionally between
two dates. Each order line gets its single
best promotion (they don't add up), priced by the server
(`backend/src/promotions.ts`; the app's copy `src/prototype/promotions.ts`
must stay identical, a test checks it). Shops see a badge on each product, the
cart shows the saving and nudges "Add 2 more for −8%", and orders and invoices
show the discount per line. Managing them needs `ord.discount`. When a
promotion goes live, every shop gets a push notification, once.
Below the list, **Special prices this month** shows the discount each shop got
through its own prices (see below).

### Prices per shop
**Businesses → Prices** on a shop's card (the General Manager: **Shop prices**
in the staff portal, with a shop picker) holds the prices agreed with that shop:
a **fixed price** (below the catalog price) or a **% off** for one product, or a
**% off the whole catalog**, each optionally **until** a date. Saving a product
again replaces its price. A product's own price counts while it is below the
catalog price; otherwise the whole-catalog discount applies. Every order for that shop gets them automatically (from its portal, a
phone order, a pasted message or a standing order), and if a promotion is
cheaper, the promotion counts: they never add up (`backend/src/shop-prices.ts`;
the app's copy `src/prototype/shop-prices.ts` must stay identical). The shop
sees **Your price** with the catalog price struck through in its catalog, and the
cart shows the saving (the catalog shows exactly what one unit costs in the
cart, sorts by it, and only badges a deal that beats it); New order shows
**Shop price** on those lines. Orders keep the price they were placed at: when an
order is changed, only the lines whose quantity changed are priced again. Invoices
show the discount per line. A shop never sees another shop's prices, and drivers,
warehouse and finance staff can't read them. Setting them needs `ord.discount` (owner,
General Manager).

### Empties (crates and kegs)
Glass-bottle beer and kegs go out full and come back empty. Mark a product
**Returnable crate or keg** (product form → Flags), with the value of one
crate. Every delivery then adds its returnable units to the shop's balance,
and the driver counts the empties the shop gives back on the **Proof** tab
(this works offline too). Each business card shows **Empties out** (count and
value), and **Empties** opens the balance per product, its history, and a
**count** to correct it (`inv.receive`: owner, managers, warehouse). The shop
sees "Empties to give back" under Account. It is a count, not money: nothing
is added to invoices (`backend/src/empties.ts`).

### Driver cash and the account statement
Cash a driver takes at the door adds up per driver and day. The driver's
**My cash** shows each payment and the total; back at the depot they press
**Hand over**. **Invoices → Driver cash** (Owner) and **Driver cash** (Finance)
list every driver's day: what they took, what they handed over, and a box to
enter what was **counted**, with a note, then **Confirm**. A count below the
total is recorded as a shortfall (red) and kept in the month's view; nothing
else changes. Deliveries confirmed offline count on the day they happened
(`backend/src/cash.ts`).

**Statement** on a shop's card (also by tapping a shop in Finance's
Receivables, and **Account statement** in the shop's own Account) is the
*kartela*: pick the dates (this year by default) and it lists the opening
balance, every invoice, credit note and payment with the balance after each,
the closing balance, and what is unpaid today by age. **Print / PDF**, **Export
CSV** and (staff) **Email** (`backend/src/statement.ts`). A balance below zero
is money you owe the shop, and the statement says so in words (**In credit:
€20.00**). Shop credit used on an invoice is listed for the record without
moving the balance (no money changed hands); credit paid back is a debit.

### Shop credit (money you owe a shop)
When a shop has paid more than it ends up owing, the difference is its **shop
credit** (`backend/src/shop-credit.ts`). It appears when:
- goods it gave back at delivery were already paid for: the part of the
  return's credit note above what was still due;
- a paid invoice is cancelled (**Cancel with credit note**), or a paid order is
  cancelled while still in the warehouse: the invoice is cancelled by a credit
  note as usual, and what was paid becomes credit (the message says how much);
- the driver takes more cash at the door than was due: the Proof tab warns
  "… more than due — goes to the shop's credit", and that cash still counts in
  the driver's day.

It shows on the shop's card in **Businesses**, in Finance's **Receivables**
under **Shops in credit**, on the statement, and in the shop's own **Account**
("Your supplier owes you", with its history). The Owner and Finance can:
- **Use on an invoice**: from the credit dialog, or with **Record payment**:
  when the shop has credit, the dialog says how much and offers **Shop credit ·
  €X** as a method, but the usual method stays chosen: credit is used only when
  Finance picks it (for up to the smaller of the credit and the balance). What
  the clerk chose or typed is never changed afterwards. The invoice is paid,
  but it is not counted as money received (cash count, **Collected**).
- **Refund**: pay it back in cash or by bank transfer, with a reference.
- **Correct**: when the driver typed more cash than they took (1000 for
  100,00), the extra became credit that was never real. **Correct** on that
  "Cash above what was due" line takes it back, up to what is left of it, with a
  reason. The driver's cash for that day drops by the same amount; if Finance
  had already counted it, the count stays and the shortfall shrinks. The
  statement shows **Cash entered by mistake, taken back**, and the shop sees the
  correction (without the reason).

A shop can never use or be paid back more than it has (`NOT_ENOUGH_CREDIT`).

### Returns
Goods a shop gives back at delivery. The driver records them on the stop's
**Proof** tab: for each line, how many came back and why (**Damaged**,
**Refused by shop**, **Wrong product**, **Expired**). The screen shows the
invoice, the returns and what is left to pay, and won't confirm more than was
delivered. Confirming the delivery issues a **credit note** for just those lines
straight away, so the shop's balance and the cash the driver collects match what
the shop kept (an order refused in full cancels its invoice this way). If the
shop had already paid for those goods, what they were worth becomes its shop
credit. This works offline too.

Stock doesn't move yet. **Returns → To check** (Owner, General Manager,
Warehouse) lists what is on its way back: the warehouse counts the truck and
presses **Back to stock** (refused or wrong goods) or **Write off** (damaged or
expired). A count lower than the driver's shows as missing. **Report** sums a
month: value returned, value lost (damaged and expired), missing units, and the
top products, shops and drivers, with every return and its credit note
(`backend/src/returns.ts`). The invoice shows the credit and prints it; the
shop sees the lower balance on its invoices.

### Vans
Van sales: the driver sells from stock in the van instead of delivering orders
placed before (`backend/src/van.ts`).

**Off for now.** Vans and My van appear only on a server started with
`VAN_SALES=on` (`backend/src/features.ts`); without it neither shows and
Roles & permissions doesn't list "Sell from the van".

- **Load a van** (Owner, Warehouse): choose the driver and how much of each
  product. Only what is available can be loaded, and it leaves the warehouse's
  stock, so normal orders can't take it. Loading again the same day adds to the
  same van.
- At the shop the driver sells from **My van** (see Driver). Each sale is an
  order that is delivered and invoiced at once, at the shop's own prices, with
  the cash and empties booked like a delivery. It shows under Orders, Invoices
  and the driver's cash like any other.
- **In the evening** (Owner, General Manager, Warehouse): the van shows
  **Waiting for the count** once the driver is back. Count each product and
  press **Save the count**: what came back goes into stock, and anything short
  is recorded as missing and shown in the activity feed. The driver isn't
  charged for it. A van counted in the last 14 days stays listed with what was
  loaded, sold, brought back and missing.

### Dispatch
![Owner dispatch](screenshots/06-owner-dispatch.png)
Logistics view: orders ready to dispatch, active routes, completed
deliveries, and "Auto-assign routes" to batch-assign drivers. It counts only
the orders that were really assigned, and says how many couldn't be, and why.

Drivers are assigned **by themselves**. When the warehouse marks an order
picked, it goes to the driver whose **delivery zones** (Team) include the
shop's city. With two such drivers, the one with fewer open deliveries gets it.
With none, it goes to the driver with the fewest open deliveries, a tie by name.
Disabled drivers and invited ones who haven't joined are skipped. An order
waits in **Awaiting dispatch** only when no driver is active; "Auto-assign
routes" then uses the same rule.

**Only the Owner** changes a delivery's driver: on an active route card, each
stop has a driver menu. The change is on the order's history ("moved from … to
…"). General Managers and drivers can no longer assign drivers (`log.assign` is
the Owner's).

### Invoices
![Owner invoices](screenshots/07-owner-invoices.png)
One invoice is generated automatically per order at the finance step,
numbered `INV-<year>-00001…` in issue order and **sealed**: the seller's and
shop's details are frozen into it, and it is recorded in the fiscal register.
Cancelling one issues a numbered **credit note** (`CN-<year>-…`) with the reason;
invoices are never edited or deleted. A paid invoice can be cancelled too: what
was paid becomes the shop's credit. What this covers under Kosovo's VAT law,
and what consumer receipts still need from ATK: [`FISCAL.md`](FISCAL.md).
A customer marked **Individual (final consumer)** also gets a fiscal receipt
when its order is delivered. These are off by default; **Test** mode signs
them locally and marks them TEST until the software is certified by ATK. The
order detail shows the receipt, with Print and (Owner/Finance) Cancel.
Tracks outstanding / overdue / collected totals (**Collected** is money
received, not shop credit used) and lets the Owner (or Finance staff) record a
payment against each invoice; an invoice lists its payments, and credit used
shows as **Shop credit**. **Overdue** is the server's rule, the same as on the
dashboard: past its due date with a balance (by the day in Kosovo, so just after
midnight an invoice due yesterday is already late), so a part-paid invoice that is late
counts, sorts with the late ones and reads **Overdue · part-paid**. Record
payment and Cancel with credit note wait while they save, so a double click
books once.

**Undo a payment** booked by mistake (wrong amount, wrong shop, a cheque that
bounced): open the invoice and press **Undo** on that payment, then say why. The
payment stays on the invoice, struck through, with the day and the reason; the
invoice (and the order's "To collect") owes the money again, and shop credit used
for it comes back. The statement gets a **Payment undone** line on the day of the
undo, the activity log says who did it and why, and the shop sees the undo on its
invoice and statement (without the reason). Finance can undo a payment on the day
it was recorded; after that only the Owner can. A driver's door cash can be undone
until Finance counts that driver's day. When Undo isn't offered, the payment says
why: cash on a fiscal receipt (cancel the receipt instead), a day already counted,
or a past day for Finance. A payment on a cancelled invoice can't be undone: it
became shop credit when the invoice was cancelled. Each invoice has
**Print / PDF**: a hidden iframe in browsers and the desktop app, and the native
`MagazinPrint` plugin (Android print service / iOS print sheet) in the phone
app. It also has **Email customer** (`mailto:`). The list exports to CSV.

### VAT books
**Invoices → VAT books** is the month's VAT: what is due (VAT on sales minus VAT
on purchases), the sales book (every invoice and credit note) and the purchase
book (supplier invoices you type in), each with totals per rate and a CSV for
the declaration in ATK's EDI. See [FISCAL.md](FISCAL.md) §2a.

### Analytics
![Owner analytics](screenshots/08-owner-analytics.png)
Revenue, orders, average basket and active customers; the revenue trend,
category mix, top products, top customers, and operations (share delivered,
share cancelled, items per order, share of customers who ordered) over a
selectable window (14d/30d/90d/YTD), all without VAT. Cancelled orders are left out, and so
are goods returned at delivery and orders whose invoice was cancelled after it. Year to date
starts at midnight on 1 January on the device's clock.

### Roles & permissions *(Owner-only)*
![Owner permissions](screenshots/09-owner-permissions.png)
The 24-permission catalog across 5 groups (Inventory, Orders, Finance,
Logistics, People & Admin), with default grants per built-in role. This is
what actually drives what each Staff role can see and do — see
`backend/src/permissions.ts` for the source of truth.

### Audit log *(Owner-only)*
![Owner audit log](screenshots/10-owner-audit.png)
Who did what, when — every mutation across the workspace.

### Workspace settings *(Owner-only)*
![Owner settings](screenshots/11-owner-settings.png)
The supplier's company details: legal name, tax ID (NIF/VAT), address,
phone, billing email, IBAN and an invoice footer. They head every invoice,
on screen and printed, next to the customer's tax ID and address (Businesses
→ edit). `GET/PATCH /workspace` (`routes/workspace.ts`). Editing needs
`adm.billing`, and IBANs are checksum-validated. **Deliveries** sets the
weekdays the supplier delivers, the daily order cut-off and a minimum order
(`backend/src/delivery.ts`, read in the workspace's time zone). Each order
carries a `delivery_date`: shops choose one of the next delivery days at
checkout, staff may promise any day from today, and a shop's cart can't go
below the minimum (staff orders can). Open orders past their day show **Late**. **Your data →
Download all data** saves everything in the workspace as one file (JSON): products, shops, orders,
invoices, payments, stock and the activity log (`GET /workspace/export`), to keep or to take to
another program. *(The screenshot predates the real screen.)*

### Terms and privacy
The first time the Owner signs in (or when the texts change), a dialog asks
them to read the **Terms of service** and the **Privacy policy** and tick
**I accept** for the company; it can't be closed without accepting. Signing up
has the same tick box. Both pages are public at `/privacy` and `/terms`
(Albanian, then English), linked from the sign-in screen and from **Change
password** for every role.

### Your account (every role)
**Change password** (the lock next to your name; on phones, in the side menu)
also has **Sign out on all devices**: after one more tap, every phone and
computer signed in as you has to sign in again, this one too. Use it for a lost
phone or a shared computer. Plain **Sign out** ends the session on the server
too, so a copy of it stops working. **Delete my account…** closes a staff or
shop login at once: the name, email and phone are removed, and the orders and
invoices they handled stay with the company without their name. For the Owner it
deletes the whole workspace **30 days later**: until then everything works as
before and nothing is invoiced, and a red bar shows the date with **Download all
data** and **Keep the workspace**.

### Magazin subscription
**Workspace settings → Magazin subscription** shows the monthly price, the free
trial or how far it is paid, and the invoice to pay with the IBAN (print or
save it as PDF), plus past invoices. A week before an invoice is due, the
Owner sees a reminder bar and gets an email; the day after, a warning. If it is
still unpaid 14 days after the due date, the workspace becomes **read-only**:
everyone can still see and download everything, but no orders or changes are
saved (the server answers `SUBSCRIPTION_LOCKED`) until the payment is recorded.
Staff and shops see a bar saying so. Nothing is ever deleted for a late payment.
A company without a price is free.

### Platform (only for whoever runs the server)
Logins named in `OPERATOR_EMAILS` see **Platform** at the bottom of the
sidebar. **Clients** lists every company with its plan and state (free, trial,
paid, due soon, overdue, read-only), its owner, how many staff, shops and
orders it has, and the open invoice: **Print**, **Mark paid** when the bank
transfer arrives, or **Plan** to set the monthly price (VAT included), the staff logins it
allows (the **Start**, **Biznes** and **Pro** buttons fill both; empty means no
limit), the end of the free trial, how far it is paid, a private note, or void an invoice
issued by mistake (with a reason). **Errors** lists every crash on the server and in the apps (web,
phones, desktop): what broke, how many times, when last, for which company and
login, with the technical details. The same error is one line with a count.
`ALERT_EMAIL` gets an email at most once an hour per error. **Mark fixed** hides
an error until it happens again. Anyone else gets 404 for these pages.

---

## 2. Staff — 4 roles, 4 different jobs

Everyone signs in through the same "Staff" door with their own work email
and password. **Forgot password?** emails a link (valid 30 minutes) to set a
new one when the server sends email; otherwise it says who can reset it. The
link opens a "Set a new password" screen and then signs them in. Shops and the
Owner use the same link. What they see next depends entirely on
their **role**, defined by `ROLE_GRANTS` in `backend/src/permissions.ts` and
rendered by `src/prototype/screens/employee-shell.tsx`. Every staff role
shares the same shell shape — a task queue that maps to *one step* of the
order pipeline, a Completed tab, and an Activity feed — with 1-2 extra
screens specific to the job.

| Role | Order-pipeline step they own | Action button |
|---|---|---|
| General Manager | pending → approved | "Approve" |
| Finance | approved → picking | "Generate invoice" |
| Warehouse | picking → delivery | "Mark picked" |
| Driver | delivery → delivered | "Confirm delivery" |

A step button sends its step once, however often it is pressed. If someone else
moved the order on first, the app says "This order has already moved on." and
reloads. The sidebar's **Today's progress** counts the role's step done today
(the workspace's day, Kosovo time) against what still waits. The order's
**Invoice** tab (Finance, General Manager) shows the order's real invoice, or
"No invoice yet"; it never makes up a number.

### General Manager
Signed in as `marc@northwind.test`.

![Manager tasks](screenshots/20-manager-tasks.png)
**My tasks** — orders awaiting approval, plus a "Needs your attention" strip
(pending approvals, low stock, out-for-delivery) unique to this role. An
order's drawer also has **Cancel order** until the order leaves the
warehouse (its reserved stock is released).

![Manager team load](screenshots/21-manager-team-load.png)
**Team load** — live order count and value per pipeline stage, so a manager
can see where the backlog is building.

![Manager catalog](screenshots/22-manager-catalog.png)
**Product catalog** — the same product management screen the Owner has
(`inv.edit` grant), for managers who also handle purchasing.

![Manager alerts](screenshots/23-manager-alerts.png)
**Alerts** — operational signals: approval backlogs, stock nearing par,
shops that stopped ordering, route status.

**Businesses** — the Owner's Businesses screen: add and remove shops, edit their
details, give their people portal logins. The payment terms are read-only
here ("Set by Finance").

![Manager completed](screenshots/24-manager-completed.png)
**Completed** — orders this manager has already approved.

![Manager activity](screenshots/25-manager-activity.png)
**Activity** — a chronological feed of pipeline events across the workspace.

### Finance
Signed in as `pau@northwind.test`.

![Finance tasks](screenshots/30-finance-tasks.png)
**My tasks** — approved orders waiting to be invoiced.

![Finance receivables](screenshots/31-finance-receivables.png)
**Receivables** — AR aging buckets (0–30 / 31–60 / 61–90 / 90+ days), this
role's reason for existing (`fin.invoice`, `fin.payment`, `fin.vat`,
`fin.credit` grants). Tapping a shop opens its account statement. Below,
**Shops in credit** lists the shops you owe money to; **Open** shows the credit
and its history, with **Use on an invoice** and **Refund**.

**Driver cash** — count each driver's cash against what they took at the door
(see Owner → Driver cash and the account statement).

**Businesses** — the shops, where Finance sets each one's payment terms and
opens its statement. The other details, adding and removing
shops and their portal logins stay with the Owner and General Manager.

![Finance completed](screenshots/32-finance-completed.png) ![Finance activity](screenshots/33-finance-activity.png)

### Warehouse
Signed in as `nadia@northwind.test`.

![Warehouse tasks](screenshots/40-warehouse-tasks.png)
**My tasks** — orders to pick. Each opens a pick list in shelf order, so the
picker walks the warehouse once.

![Warehouse inventory](screenshots/41-warehouse-inventory.png)
**Inventory** — stock against par levels, lowest first, and **Receive stock**
for deliveries from suppliers (`inv.receive`). Stock only goes down through
picking: there is one warehouse, and no count or write-off screen yet.
Warehouse staff add and edit products without purchase prices: the cost, the
margin and the stock value at cost are the Owner's, the General Manager's and
Finance's. Their export and import template have no cost column, and a file of
theirs with costs in it is refused. In an order, they (and drivers) see the
shop's name, address and phone, but not its balance or terms.

**Returns** — goods drivers brought back: count them, and refused goods go
back into stock (see Owner → Returns). The General Manager has it too.

**Vans** — load a driver's van in the morning and count it when it comes back
(see Owner → Vans). The General Manager sees the vans and counts them, but
doesn't load them.

![Warehouse completed](screenshots/42-warehouse-completed.png) ![Warehouse activity](screenshots/43-warehouse-activity.png)

### Driver
Signed in as `ismael@northwind.test`.

![Driver tasks](screenshots/50-driver-tasks.png)
**My tasks** — stops for today's route, each a "Confirm delivery" away from
done.

![Driver route](screenshots/51-driver-route.png)
**Today's route** — the shortest loop from the warehouse through today's stops,
on a map with the total distance and time, and a Call and a Directions button per
stop. Drivers are the narrowest role in the system (`ord.view`, `log.view`
and `log.van` only: no finance or inventory at all). Their stops are given to
them by zone (Owner → Dispatch); they can't take or pass on a delivery. On each stop's **Proof** tab
the driver records the signature, cash received, goods the shop gives back
(see Owner → Returns) and the empty crates it returns (each order line says
whether it is a crate or keg, so this works without the catalog). It shows what is still
to collect (after any payment in advance and the returns); cash typed above
that is flagged before confirming, because it becomes the shop's credit.
Without signal, **Confirm delivery** keeps the delivery on the phone and sends
it when the signal is back. A phone too full to keep it says so and leaves the
delivery open with what was typed: it never says "saved" when it wasn't.

**My cash** — the cash taken at the door today, payment by payment, and
**Hand over** at the end of the day.

**My van** — what the warehouse loaded, what is sold and what is still in the
van. **Sell**: choose the shop and how many of each product; the app shows the
shop's own price (agreed prices and promotions) and the total. Enter the cash
taken, or **Paid in full**, or **Pay later**. A shop already over its credit
limit gets a warning on pay later (the driver never sees the amounts). Count
the empties it gives back. **Confirm sale** issues the invoice at once; **Print
invoice** prints it or saves it as a PDF to send. The day's van sales are listed
with their invoices, and the cash is in **My cash**.

Without signal the sale still works: the app keeps it on the phone, prices it
the same way, and prints a **delivery note** for the shop (not a tax invoice).
When the signal is back the sale is sent, and its invoice is issued then, with
the day of the sale as the date of supply. A sale the server refuses (the van
was already counted, or there wasn't that much in it) stays on the phone with
the reason and the cash to hand to Finance. **Back at the warehouse** ends the
day: the warehouse then counts the van (see Owner → Vans).

![Driver completed](screenshots/52-driver-completed.png) ![Driver activity](screenshots/53-driver-activity.png)

---

## 3. Client portal — the shop's side of the door

Signed in as `client+c-005@nw.test` (the login for **[NW] Brew & Co**, a
bar). A client only ever sees *their own* business — everything
here is scoped to the signed-in company (`backend` enforces this
server-side; see the tenant-isolation checks in
`e2e/report/SUMMARY.md`).

![Client dashboard](screenshots/60-client-dashboard.png)
**Dashboard** — spend this month, orders placed, average basket,
savings, a 12-week spend trend, and top categories. Cancelled orders are not counted in
any of them (they stay in Recent orders, marked **Cancelled**). **Time to reorder** counts the
days from the dates the orders were placed.

![Client catalog](screenshots/61-client-catalog.png)
**Catalog** — the supplier's products at this shop's prices (its own price, if
agreed, shown as **Your price**), add to cart. Stock shown is what the shop can order
(on hand less reserved), and a deal starting or ending today follows the shop's own calendar day,
as in the cart. A cart may hold everything that is available. Tapping a product opens its
details from the right: price, stock (in stock / low / out of stock), how it is
sold, the shop's own history with it, and more from the same category, with a
quantity stepper and **Add to cart**. The
cart offers the next delivery days and shows how far the order is from the
supplier's minimum. The cart is kept on the phone; a product the supplier has
since taken out of the catalog shows as **No longer in the catalog** with a
**Remove** button, and the order waits until it is removed. **Repeat every…** turns the cart into a **standing order**
(`backend/src/routes/standing.ts`): the server checks every 5 minutes and
places a pending order whenever the next delivery day is one of its weekdays
(once per day, capped at available stock, skipped for shops on hold), so the
shop can still change it before the cut-off. Standing orders are listed at the
top of **My orders** (pause / resume / stop) and on the Owner's Orders screen;
staff can set one up from **New order**.

![Client orders](screenshots/62-client-orders.png)
**My orders** — every order this business has placed, with live stage; a cancelled one says
**Cancelled** in red.

![Client tracking](screenshots/63-client-tracking.png)
**Live tracking** — orders currently out for delivery (empty state shown
here — nothing was in transit at the moment of the tour).

![Client invoices](screenshots/64-client-invoices.png)
**Invoices** — invoices issued against this business's delivered orders.

![Client account](screenshots/65-client-account.png)
**Account** — company profile, contact details, credit terms, and the
**Account statement** (kartela) to view, print or export. When the supplier owes
the shop money, **Your credit** shows how much and why; it is used on the next
invoice or paid back.

---

## 4. On phones — installed web app and native Android / iOS app

The same app runs as an installable web app (PWA) and as a Capacitor native
app (`android/`, `ios/`). The full guide is [`docs/MOBILE.md`](MOBILE.md). What changes on a phone:

- **Bottom tab bar** (`TabBar` in `screens/shared.tsx`): every portal's main
  destinations. "More" opens the side drawer. Badges appear only for counts
  that need action.
- **Order lists become cards** (`screens/order-cards.tsx`, `.only-phone` /
  `.only-wide`), with the role's next step as a full-width button.
- **Sessions persist** (`session.ts`): the app opens into the workspace with
  the last-synced data, even offline, and **pull to refresh** reloads it.
- **Open apps stay current** (`live.ts`): every 30 s the app asks `GET /pulse` for
  a version stamp and reloads only when it changed. New orders waiting on this
  person (by role) get a toast, a system notification when the window is in the
  background, and an app-icon badge. Phones pause polling in the background.
- **Closed apps get push notifications** (`backend/src/push.ts`, `src/native-push.ts`):
  whoever acts next on an order is notified (Firebase on Android, APNs on iPhone),
  in their phone's language. Tapping one opens the order. Shops also hear about a new
  promotion once, when it goes live. It is off until the server has
  `FCM_SERVICE_ACCOUNT` / `APNS_*`; see `docs/MOBILE.md`.
- **The shop's cart survives the app closing**, and the cart has a note for the supplier.
  Staff see it on order cards and driver stops.
- **Drivers can confirm deliveries without signal** (`outbox.ts`), or while the
  server can't be reached. The delivery waits on the phone and syncs with its real
  time when the connection is back, under the driver who recorded it. If the
  server refuses it for good (someone else delivered or cancelled the order
  meanwhile, or another refusal), it is not thrown away: the driver gets a red
  message naming the order and the cash to hand to Finance ("ORD-30157 was
  already delivered by someone else. The €20.00 you collected wasn't recorded:
  hand it to Finance."), and the top banner reads "1 delivery couldn't be
  sent". Tapping it lists each one (order, shop, cash, returns, empties, reason)
  with **Done** to clear it once handed over. The same happens when an online
  delivery with cash, returns or empties is refused because the order already
  moved on.
- **Native-only** (`native.ts`): edge-to-edge system bars, Android back
  closes the top sheet or drawer, haptics, splash screen.
- **Server address** is set on the sign-in screen in the phone app
  (`api.setServer`). Web builds call same-origin `/api`. In the Android
  emulator, `localhost` is retried as `10.0.2.2`, the host computer.
  Addresses need `https://`. Plain `http://` is accepted only for a server on
  the same computer or the local network (10.x, 172.16–31.x, 192.168.x).
  Anything else gets "Use an https:// address…" before anything is sent
  (`src/server-policy.ts`). Store builds refuse plain http altogether; a dev
  build allows it for testing (docs/MOBILE.md).

For each release tag (`v*`), or when started by hand, CI builds an installable
APK (signed for the store when the release key is set up, otherwise a debug
build named `TEST-BUILD`) and runs the app on an **Android emulator** (`e2e/android-smoke.mjs`),
driving the real WebView. Device screenshots are uploaded as an artifact.
The same emulator test runs locally (docs/TESTING.md).

## 5. On computers — desktop app (Windows, macOS, Linux)

`desktop/` wraps the same web build in Electron. The full guide is
[`docs/DESKTOP.md`](DESKTOP.md). In short:

- `desktop/main.js` serves `desktop/web/` (a copy of `dist/`) from the secure scheme
  `app://magazin/`, so the app opens offline. The backend's CORS always allows that origin.
- `desktop/preload.cjs` exposes `window.magazinDesktop`. `isDesktop()` / `isApp()` in
  `src/platform.ts` make the sign-in screen ask for the server, as on phones.
- The window size is remembered, only one instance runs, and links open outside the app. The menu has
  Ctrl/⌘+K (search; an order found there opens on Orders), refresh and zoom.
- CI (`.github/workflows/desktop.yml`) builds `.exe`, `.dmg`, `.AppImage` and `.deb`, and runs
  `e2e/desktop-smoke.mjs` against the packaged Linux app under xvfb.

## 6. Languages — Albanian (shqip) and English

Customers are in Kosovo, so the app speaks Albanian and English. Screens write
English and wrap it in `t()` from `src/i18n.ts` (`tr()` in `app.tsx`, where `t`
is the tweaks object; `tn(n, "1 order", "{n} orders")` for counts). The
Albanian is in `src/i18n-sq.ts`, keyed by the English text. A missing entry shows English.

- The language follows the device until someone picks **Shqip / English** on
  the sign-in screen (remembered per device).
- Money and dates in Albanian are built into `format.ts` (`1.234,50 €`,
  "6 tet 2026"), because not every web view ships Albanian locale data.
- Activity-feed entries are stored in English by the server. `tMsg()` shows
  them in Albanian through `SQ_ACTIVITY` patterns.
- Push notifications use the phone's language too (`TEXT` in `backend/src/push.ts`).
- Orders pasted from WhatsApp or Viber are read in Albanian or English
  (`order-parse.ts`).
- `node scripts/i18n-check.mjs` lists every `t()` text without Albanian. Run it after adding UI text. Lint forbids naming a local variable
  `t`, because it would hide the translator.
- Kosovo specifics (VAT 18/8/0, NUI, EUR) live in `backend/src/countries.ts`.
- Amounts use `eur()` / `eur0()` and times use `hm()` from `format.ts`. Never build `€` by
  hand. Price fields use `DecimalInput` (`shared.tsx`), which accepts "16,80".
- Search boxes use `matches()` from `format.ts`. It ignores case and accents ("uje"
  finds "Ujë"), and every typed word may match a different field.

## Checking every screen at every size

See [`TESTING.md`](TESTING.md#browser-checks): `e2e/responsive-audit.mjs` opens
every screen for every role at five sizes, in Chromium or Safari's engine.

## Regenerating these screenshots

The whole tour is one Playwright spec, `e2e/tour-screenshots.spec.js`. It
signs in as the Owner, each of the 4 staff roles, and one client (all
Northwind Drinks accounts from `e2e/report/SUMMARY.md`), clicks through
every nav item, and screenshots it to `docs/screenshots/`. It's **read-only**
against the demo data — it never resets the DB — so it's safe to re-run any
time the app changes and the guide above needs fresh pictures.

```sh
# 1. both servers running (see README.md)
cd backend && npm run dev      # http://localhost:3001
npm run dev                    # http://localhost:5173 (repo root)

# 2. demo data must exist — only needed once
cd e2e && npm run seed:data

# 3. run the tour (KEEP_DB=1 is what keeps it read-only / non-destructive)
cd e2e && KEEP_DB=1 npx playwright test tour-screenshots.spec.js --reporter=list
```

If a screen's layout changes enough that a nav label or CSS class no longer
matches (`.sb-item` for the Owner sidebar, `.port-nav-item` for the
Staff/Client sidebars — see `navTo()` in the spec), update the spec's
selectors before re-running.
