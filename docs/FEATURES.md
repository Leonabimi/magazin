# Magazin: every feature and every login

This guide is in plain language. It explains what Magazin does and what each
person who signs in can see and do. It is for owners, their staff, shops and
anyone testing the app. If you are changing the code, read
[`APP-GUIDE.md`](APP-GUIDE.md) instead: it covers each screen with screenshots
and names the files behind it.

- [Part 1: How it works in one minute](#part-1-how-it-works-in-one-minute)
- [Part 2: Every feature](#part-2-every-feature)
- [Part 3: Every login role](#part-3-every-login-role)
- [Part 4: Who can do what (table)](#part-4-who-can-do-what)

---

## Part 1: How it works in one minute

Magazin is for a drinks and food **distributor** (a *magazinë*) and the
**shops** it supplies: markets, cafés, bars, restaurants and hotels.

Everyone uses the same app, on the web, on a phone or on a computer. On the
sign-in screen you pick one of three **doors**:

| Door | Who | What they get |
|---|---|---|
| **Owner** | the person who runs the distributor | everything |
| **Staff** | employees, each with one role: General Manager, Finance, Warehouse or Driver | only the screens their job needs |
| **Client** | a shop that buys from the distributor | its own catalog, orders, deliveries and invoices, and nothing about other shops |

### The order journey

Every order passes through five steps. Each step belongs to one staff role,
and an order reaches that person's **My tasks** list only when it is their turn.

| Step | What happens | Who does it | Their button |
|---|---|---|---|
| 1. **Pending** | the order arrives from a shop, or staff enter it | General Manager | **Approve** |
| 2. **Approved** | the order is checked and accepted | Finance | **Generate invoice** |
| 3. **Picking** | the invoice is issued and the warehouse collects the goods | Warehouse | **Mark picked** |
| 4. **Out for delivery** | the driver has the goods | Driver | **Confirm delivery** |
| 5. **Delivered** | the shop has the goods; payment is tracked | done | |

The Owner can do every step. The shop follows its order live through all five.

### Try it with demo data

The Kosovo demo workspace (**Dardania Pije**) has a login for every role. All
of them use the password **`Dardania-2026`**:

| Door | Email | Who |
|---|---|---|
| Owner | `pronari@dardania-demo.com` | Agron Shala, owner |
| Staff | `menaxheri@dardania-demo.com` | Arben Krasniqi, General Manager |
| Staff | `financa@dardania-demo.com` | Blerta Gashi, Finance |
| Staff | `magazina@dardania-demo.com` | Driton Hoxha, Warehouse |
| Staff | `shoferi@dardania-demo.com`, `shoferi2@dardania-demo.com` | Valon Berisha and Fatos Morina, Drivers |
| Client | `liria@dardania-demo.com` | Market Liria, Prishtinë (Gold) |
| Client | `sheshi@dardania-demo.com` | Kafe Bar Sheshi, Prishtinë (Silver) |
| Client | `teura@dardania-demo.com` | Restorant Te Ura, Prizren (Platinum) |
| Client | `arberia@dardania-demo.com` | Market Arbëria, Pejë (Gold) |
| Client | `bjeshket@dardania-demo.com` | Hotel Bjeshkët, Pejë (Platinum) |
| Client | `napoli@dardania-demo.com` | Pizzeria Napoli, Gjakovë (Silver) |

---

## Part 2: Every feature

Each feature says what it does and who can use it.

### Signing in and your account

- **Three doors.** Owner, Staff or Client, all on one sign-in screen.
- **Create a workspace.** A new distributor signs up through the Owner door.
  On a production server, sign-up can be closed so that only the operator
  creates owners.
- **Forgot password.** No reset emails yet. Staff ask the Owner, who issues a
  temporary password from **Team**. Shops ask their supplier, who issues one
  from **Businesses → Portal logins**. The temporary password is shown once.
- **Change password** and **Delete my account.** Everyone has these. When
  the Owner deletes their account, the whole workspace is deleted too.
- **Language.** Albanian (Shqip) or English. The app follows the device until
  you choose on the sign-in screen, then remembers your choice on that device.
- **Server address.** The phone and desktop apps ask which server to connect
  to, on the sign-in screen.
- **Product tour.** A 60-second guided tour for visitors to the demo.

### Orders

- **Shop orders from the catalog.** A shop adds products to its cart, chooses
  a delivery day and sends the order. It arrives as **Pending**.
- **New order (staff).** The Owner or General Manager enters an order for a
  shop that called in.
- **Paste a message.** Paste an order from WhatsApp, Viber or email, for
  example "20 arka peja, dy raki". Magazin reads the quantities and products in
  Albanian or English, tolerates typos, and uses sizes ("0.5", "1,5L") to pick
  the right product. It marks any line it is unsure of so that a person can
  check it.
- **Change order.** Change lines, delivery day or note. A shop can change its
  own order until it is approved. Staff can change it until it is invoiced.
  Lines already ordered keep their original price.
- **Approval checks.** Before approving, the order shows whether stock is
  available, whether the shop is within its credit limit, whether it has
  overdue invoices and whether its area is covered for delivery.
- **Cancel an order.** The stock it reserved is released. If an invoice was
  already issued, a credit note cancels it.
- **Saved views.** All, Awaiting approval, High priority, In flight, Delivered.
- **Order detail.** One panel per order: the five-step progress bar, lines,
  totals, pick list, route, proof of delivery, invoice and a timeline of
  everything that happened to it.
- **Delivery days, cut-off and minimum.** The Owner sets which weekdays they
  deliver, the daily order cut-off time and a minimum order value. Shops
  choose one of the next delivery days and cannot order below the minimum.
  Staff can promise any day and are not held to the minimum. Open orders past
  their day show **Late**.
- **Standing orders ("Repeat every…").** A shop, or staff on its behalf, turns
  a cart into a repeating order on chosen weekdays. Magazin places it
  automatically as Pending before each delivery day, so the shop can still
  change it before the cut-off. A standing order is limited to the stock
  available and skipped while the shop is on hold. It can be paused, resumed
  or stopped.
- **Order notes.** A shop can leave a note for the supplier. Staff see it on
  the order and the driver sees it on the stop.

### Products and stock

- **Catalog.** Each product has a code (SKU), category, price, VAT rate (18%,
  8% or 0%), minimum stock level ("par"), barcode and picture. Each product
  shows what is in stock and what is reserved for open orders.
- **Import and export.** Load a whole catalog from a spreadsheet (CSV from
  Excel or Google Sheets). Magazin checks every row first and imports nothing
  if any row is wrong. Export writes the same columns.
- **Receive stock.** Record goods arriving from suppliers, by scanning or
  typing the product and entering how many arrived.
- **Low stock.** Products below their par level are flagged for the Manager
  and Warehouse.
- **Barcode scanning.** Works with a USB or Bluetooth scanner, a warehouse
  phone with a built-in scanner, the phone or laptop camera, or by typing the
  code. It is used to receive stock, to tick off a pick list one unit at a time
  (scanning a product that is not in the order warns you at once), and to add
  products to a shop's cart.
- **Pick walk.** The warehouse's pick list is sorted by aisle and bay, with an
  estimate of the walking distance.

### Shops (customers)

- **Businesses.** Every shop the distributor supplies, with its city, contact,
  tax number (NUI), tier, credit limit and current balance.
- **Tiers.** Bronze, Silver, Gold and Platinum. A shop's tier sets its prices
  and which promotions it gets.
- **Credit limit and terms.** How much a shop may owe, and how many days it
  has to pay.
- **Portal logins.** Give a shop's staff their own Client logins and reset
  their passwords.
- **Individual (final consumer).** Mark a customer as a private person; they
  then get a fiscal receipt on delivery (see *Money*).
- **Shops to call.** Regular customers who have stopped ordering (silent for
  twice their usual gap between orders), with the value they would normally
  have ordered. They appear on the Owner's dashboard and in the Manager's
  Alerts.

### Prices and promotions

- **Tier prices.** Each shop sees the prices for its tier.
- **Promotions.** Volume discounts, for example "10 or more cases of Birra
  Peja: 8% off". A promotion applies to one product, a category or the whole
  catalog, and can be limited to some tiers and to a date range. Each order
  line gets its single best promotion; promotions do not add up. Shops see a
  badge on each discounted product, and the cart shows the saving and nudges
  "Add 2 more for −8%". Shops get one push notification when a promotion
  that applies to them starts. Managing promotions takes the "Apply manual
  discounts" permission.

### Delivery

- **Dispatch.** Picked orders waiting for a driver, active routes and
  completed deliveries. **Auto-assign routes** keeps each city together and
  gives it to the driver with the fewest stops.
- **Today's route.** The driver's stops in the best order, on a map, with an
  arrival time for each.
- **Proof of delivery.** At each stop the driver records the shop's signature,
  the cash received, any goods returned and the empty crates collected.
- **Works without signal.** A driver can confirm deliveries offline. They are
  saved on the phone and sent, with the real delivery time, once the phone
  reconnects.
- **Live tracking.** The shop sees its orders that are on the way.

### Returns

- **At the door.** When a shop hands goods back, the driver records how many
  of each line and why: **Damaged**, **Refused by shop**, **Wrong product**
  or **Expired**. Magazin will not accept more returns than were delivered.
- **Credit note at once.** Confirming the delivery issues a credit note for
  the returned lines, so the shop's balance and the cash collected match what
  the shop kept. An order refused in full cancels its invoice.
- **To check.** Back at the warehouse, staff count what came off the truck and
  choose **Back to stock** (refused or wrong goods) or **Write off** (damaged
  or expired goods). A count below the driver's shows as missing.
- **Monthly report.** Value returned, value lost, missing units, and the top
  products, shops and drivers for returns.

### Empties (crates and kegs)

- Mark a product as a **returnable crate or keg** and give it a value.
- Each delivery adds the returnable units to the shop's balance, and the
  driver counts the empties the shop gives back.
- Each shop's card under **Businesses** shows **Empties out** (count and
  value), with a history and a **count** to correct it.
- The shop sees "Empties to give back" under Account.
- Empties are counted, not charged: they never change an invoice.

### Money: invoices, payments and tax

- **Invoices.** One invoice per order, issued at the Finance step and numbered
  `INV-2026-00001` and so on. Once issued, an invoice is **sealed**: the
  seller's and shop's details are frozen into it and it can never be edited or
  deleted.
- **Credit notes.** To cancel or reduce an invoice, Magazin issues a numbered
  credit note (`CN-2026-…`) with the reason.
- **Record payment.** Record what a shop paid, by bank transfer, cash, card,
  cheque or other, with a reference. Each invoice shows outstanding, overdue
  and paid amounts.
- **Print / PDF and email.** Print an invoice or save it as a PDF, on the web,
  desktop and phone. **Email customer** opens your email app with the invoice
  details filled in.
- **CSV export** of the invoice list.
- **Receivables.** Unpaid invoices grouped by age: 0–30, 31–60, 61–90 and
  over 90 days.
- **VAT books.** The month's VAT to pay (VAT on sales minus VAT on purchases),
  the sales book (every invoice and credit note) and the purchase book
  (supplier invoices you type in). Each has totals per VAT rate and a CSV for
  the declaration in ATK's EDI.
- **Fiscal receipts.** For customers marked as individuals, Magazin produces a
  fiscal receipt on delivery, printable on 58–80 mm receipt paper. This is off
  by default. **Test** mode marks every receipt TEST until ATK certifies the
  software. Details: [`FISCAL.md`](FISCAL.md).

### Overview and reports

- **Dashboard (Owner).** Revenue, gross margin, on-time delivery, fill rate,
  days to get paid (DSO) and active shops. A brand-new workspace also gets a
  five-step getting-started checklist.
- **Analytics (Owner).** Revenue trend, sales by category, top products, top
  shops, fulfilment rate, on-time delivery and order accuracy, over 14 days,
  30 days, 90 days or the year to date.
- **Team load (Manager).** How many orders, and how much value, wait at each
  step, so you can see where work is piling up.
- **Alerts (Manager).** Orders waiting for approval, low stock, deliveries
  under way, shops near their credit limit, and shops that stopped ordering.
- **Activity.** A live feed of what happened to orders. Drivers and Warehouse
  see only the part that concerns them.
- **Audit log (Owner).** Who changed what and when, across the whole
  workspace, including warnings and errors.

### Running the business (Owner)

- **Team.** Invite employees, choose each one's role and reset their
  passwords.
- **Roles & permissions.** The 24 permissions and which role has each one
  (see [Part 4](#part-4-who-can-do-what)).
- **Workspace settings.** Company name, tax number, address, phone, billing
  email, IBAN (checked for typos) and invoice footer, all printed on every
  invoice. Also the delivery days, the cut-off and the minimum order.

### Everywhere in the app

- **Phones.** Install it from the browser, or use the Android or iOS app.
  Phones get a bottom tab bar, order lists shown as cards, pull-to-refresh
  and haptics.
- **Desktop app** for Windows, macOS and Linux.
- **Live updates.** Open screens refresh within about 30 seconds of any change.
  New work for you shows as a pop-up, a system notification and a badge on the
  app icon.
- **Push notifications.** When the app is closed, whoever must act next on an
  order is notified on their phone, in their phone's language. Tapping the
  notification opens the order.
- **Offline.** The app opens with your last data when there is no connection,
  shows an offline banner, and keeps the shop's cart even if the app is closed.
- **Search** ignores accents: "uje" finds "Ujë".
- **Command palette.** Press Ctrl+K (⌘K on Mac) to jump anywhere.
- **Appearance.** Dark mode, density, accent colour and sidebar width.

---

## Part 3: Every login role

### Owner

**Who:** the person who runs the distributor. There is one per workspace.

**Menu:** Dashboard · Businesses · Team · Products · Orders · Promotions ·
Dispatch · Returns · Invoices · Analytics, and under "Owner": Roles &
permissions · Audit log · Workspace settings.

**What they do:**
- Everything in Part 2, including every step of the order journey.
- Set up the business: company details, delivery days, cut-off, minimum order.
- Add shops, set their tier and credit, and give them portal logins.
- Invite staff and choose their roles.
- Manage the catalog, prices and promotions.
- See all the money: invoices, payments, receivables, VAT books, margins.
- Read the audit log, and delete the whole workspace.

**Cannot:** nothing is hidden from the Owner. Like everyone else, the Owner
cannot edit or delete an issued invoice; it can only be cancelled with a
credit note.

### General Manager (Staff)

**Who:** runs daily operations and decides which orders go ahead.

**Menu:** My tasks · Completed · Team load · Product catalog · Alerts ·
Returns · Activity.

**What they do:**
- **My tasks:** orders waiting for approval. Check the approval checks and
  press **Approve**, or cancel. High-priority orders are marked.
- A "Needs your attention" strip: approvals waiting, low stock, orders out for
  delivery and shops near their credit limit.
- Enter orders for shops (**New order**, including pasting a message) and
  change them until they are invoiced.
- Manage the catalog and receive stock.
- **Team load** and **Alerts** to see where work is stuck and which shops
  stopped ordering.
- **Returns:** count returned goods and put them back into stock or write
  them off.
- Open any order to see its invoice (read only).

The Manager also holds permissions for assigning drivers, planning routes,
managing promotions, managing team contacts and reading the audit log, but
the screens for those (Dispatch, Promotions, Team, Audit log) are only in the
Owner's menu today.

**Cannot:** issue invoices, record payments, run VAT reports, set credit
limits, issue refunds or credit notes, move stock between warehouses, change
roles or permissions, or change workspace settings.

### Finance (Staff)

**Who:** issues invoices and makes sure shops pay.

**Menu:** My tasks · Completed · Receivables · Activity.

**What they do:**
- **My tasks:** approved orders waiting for an invoice. Press **Generate
  invoice**, which issues the sealed invoice and sends the order to the
  warehouse.
- **Receivables:** unpaid invoices by age (0–30, 31–60, 61–90, over 90 days),
  with **Record payment** on each one.
- Open any order to see its invoice and fiscal receipt, and cancel the
  receipt if needed.

Finance also holds permissions for cancelling invoices with a credit note,
running VAT reports, setting credit limits and reading the audit log, but
those screens (Invoices, VAT books, Businesses, Audit log) are only in the
Owner's menu today.

**Cannot:** approve orders, change products or stock, assign drivers or
deliver, or manage the team.

### Warehouse (Staff)

**Who:** keeps the stock and gets orders ready for the truck.

**Menu:** My tasks · Completed · Inventory · Returns · Activity.

**What they do:**
- **My tasks:** invoiced orders to pick, with the walking distance. Open the
  pick list (sorted by aisle and bay), scan or tick each unit, and press
  **Mark picked**. The order then goes to dispatch.
- **Inventory:** stock levels and par levels; adjust stock, add or edit
  products, and receive deliveries from suppliers (scanning works).
- **Returns:** count what the drivers brought back, then **Back to stock** or
  **Write off**.
- **Activity:** only the events that concern the warehouse.

**Cannot:** see shop finances (balances, credit, invoices, payments) or cost
prices, approve or invoice orders, or manage the team.

### Driver (Staff)

**Who:** delivers the orders.

**Menu:** My tasks · Completed · Today's route · Activity.

**What they do:**
- **My tasks:** today's stops. Each one is done with **Confirm delivery**.
- **Today's route:** the stops in the best order, on a map, with an arrival
  time for each.
- On each stop's **Proof** tab: the shop's signature, the cash received, any
  goods returned (with the reason) and the empty crates collected. The screen
  shows what is left to pay after returns.
- Works without signal: deliveries are saved on the phone and sent later.
- **Activity:** only the events that concern their deliveries.

**Cannot:** see the catalog, stock, prices, shop balances or any finance
data. This is the narrowest role in the app.

### Client (shop)

**Who:** a market, café, bar, restaurant or hotel that buys from the
distributor. One shop can have several logins. Each login sees **only its own
shop**; another shop's data does not exist for it.

**Menu:** Dashboard · Catalog · My orders · Live tracking · Invoices ·
Account.

**What they do:**
- **Dashboard:** spending this month, orders placed, average order, savings
  from its tier, a 12-week spending trend, top categories, its most-ordered
  products, and **Reorder last** to refill the cart in one tap.
- **Catalog:** the supplier's products at its tier price, with promotion
  badges, favourites, search and categories. **Scan** adds products by
  barcode.
- **Cart:** choose a delivery day, see how far the order is from the minimum
  and what promotions save, add a note, and send. **Repeat every…** turns
  the cart into a standing order.
- **My orders:** every order with its live step. The shop can change an order
  until it is approved, and pause, resume or stop standing orders.
- **Live tracking:** orders on the way.
- **Invoices:** its invoices, credit notes and what is still owed. It can
  print them.
- **Account:** company details, credit terms, and the empty crates still to
  give back.
- Push notifications as its orders move, and when a promotion for it starts.

**Cannot:** see other shops, cost prices, stock counts behind the catalog,
the distributor's staff or reports. It cannot approve its own orders or
change invoices.

---

## Part 4: Who can do what

These are the default permissions for each role. Only the Owner can change
roles and permissions.

| Permission | Owner | Manager | Finance | Warehouse | Driver | Client |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| **Inventory** | | | | | | |
| View inventory & catalog | ✓ | ✓ | ✓ | ✓ | | ✓ |
| Create & edit products | ✓ | ✓ | | ✓ | | |
| Receive stock | ✓ | ✓ | | ✓ | | |
| Adjust stock / pick orders | ✓ | | | ✓ | | |
| Transfer between warehouses | ✓ | | | ✓ | | |
| **Orders** | | | | | | |
| View orders | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (own) |
| Create & edit orders | ✓ | ✓ | | | | ✓ (own) |
| Approve & cancel orders | ✓ | ✓ | | | | |
| Issue refunds / credit notes | ✓ | | | | | |
| Apply manual discounts (manage promotions) | ✓ | ✓ | | | | |
| **Finance** | | | | | | |
| View invoices & receivables | ✓ | ✓ | ✓ | | | own invoices |
| Issue & void invoices | ✓ | | ✓ | | | |
| Record payments | ✓ | | ✓ | | | |
| Run VAT reports | ✓ | | ✓ | | | |
| Set credit limits & terms | ✓ | | ✓ | | | |
| **Logistics** | | | | | | |
| View dispatch & deliver orders | ✓ | ✓ | | ✓ | ✓ | |
| Assign drivers | ✓ | ✓ | | | ✓ | |
| Plan & edit routes | ✓ | ✓ | | | | |
| Manage vehicles | ✓ | | | | | |
| **People & Admin** | | | | | | |
| Manage team & contacts | ✓ | ✓ | | | | |
| Manage roles & permissions | ✓ | | | | | |
| View audit log | ✓ | ✓ | ✓ | | | |
| Manage workspace & billing | ✓ | | | | | |
| Manage API keys | ✓ | | | | | |

A few permissions are granted but have no screen of their own yet: moving
stock between warehouses, managing vehicles, API keys, and the staff roles'
access to Dispatch, Promotions, Team, Audit log and VAT books, which only the
Owner's menu shows today. The permission still decides what the server allows.
