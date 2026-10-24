# `src/` — the app

One React + TypeScript app for every door (Owner, Staff, Shop) and every
platform (web, PWA, Android/iOS, desktop). How it fits together:
[`../ARCHITECTURE.md` §3](../ARCHITECTURE.md#3-frontend-src). Rules for
changing it: [`../CLAUDE.md`](../CLAUDE.md#rules). Each file starts with a
one-line header saying what it is; this list mirrors those headers.

## Entry and platform

| File | What it is |
|---|---|
| `main.tsx` | mounts `<App>`, loads the CSS in order, starts the PWA, native setup and the delivery outbox |
| `api.ts` | the only HTTP client: auth token, `ApiError`, every endpoint, adapters (`adaptOrder`…), delta order sync |
| `i18n.ts` | `t()`, `tn()`, `tMsg()`, the current `lang` (device or saved choice) |
| `i18n-sq.ts` | Albanian, keyed by the English text; `SQ_ACTIVITY` patterns for the activity feed |
| `platform.ts` | where the app runs: browser, installed PWA, Capacitor (`isNative`), Electron (`isDesktop`) |
| `server-policy.ts` | which servers the app may use (https anywhere, plain http only on this computer or the local network) and the Content-Security-Policy the build adds to `index.html` |
| `native.ts` | phone-app-only setup: system bars, Android back button, haptics, splash |
| `native-push.ts` | push registration and "tap opens the order" (`useOrderFromPush`) |
| `pwa.ts` | service worker, "new version" prompt, install prompt |

## `prototype/` — shell, state and helpers

| File | What it is |
|---|---|
| `app.tsx` | `<App>`: sign-in routing, the shared data state, `reload()`, the **Owner** shell and its dashboard/orders screens |
| `app-chrome.tsx` | around every portal: offline banner (and the deliveries that couldn't be sent), pull-to-refresh, error boundary (crash card, reported to the server), the subscription bar (`SubscriptionBanner`), the Owner's "deleted on…" bar (`DeletionBanner`) |
| `runtime.ts` | shared mutable refs every screen can reach: `mzApp.current` (user, `reload`), `toast()` |
| `session.ts` | `GET /me` → the user object; `can()` (does this person hold a permission); `linkFromUrl()` (an email link in the address); saved session and per-user offline cache; `keepOnDevice` (room for an offline delivery or sale on a full phone); `DEMO_MODE` (on only with `VITE_DEMO=1`) |
| `live.ts` | `/pulse` polling, "new work for you" toasts, notifications, app badge (`needsMe`) |
| `error-report.ts` | the app's own crashes → `POST /errors` (once per 5 minutes each, noise skipped); `startErrorReporting` in `main.tsx`, the ErrorBoundary too |
| `outbox.ts` | driver deliveries recorded offline and synced later; refused ones kept with the reason (`unsent`); a full phone answers "not saved" |
| `lazy.ts` | `lazyScreen()`: load screens on first use; reload once after a release |
| `data.tsx` | the offline sample: the Kosovo demo company with two months of dated orders and their invoices (`SEED_INVOICES`, `sampleInvoiceOf`), and the order pipeline (`applyOrderTransition`, `computeOrderTotals`), the pipeline steps (`STAGES`) and `stageLabel` (names Cancelled too) |
| `country.ts` | the workspace's VAT rates, tax-id label and time zone |
| `dispatch.ts` | the driver for a picked order (`chooseDriver`, `planDispatch`), as the server's `dispatch.ts`: the zone's driver, else the least busy |
| `format.ts` | money, numbers, dates, the day in a time zone or on the device (`localDay`), the local calendar day (`dayStart`, `lastDays`), delivery days, initials, accent-free search (`matches`) |
| `csv.ts` | spreadsheet (CSV) parsing for catalog import |
| `order-parse.ts` | WhatsApp/Viber/email text → order lines; shop named in the message |
| `insights.ts` | shops that stopped ordering (`atRiskShops`); shops near their credit limit (`nearCreditLimit`) |
| `margin.ts` | gross margin with VAT left out of both sides (`grossMargin`, `unitMargin`, `netOfVat`), revenue without VAT (`orderNet`, `lineNet`) and the dashboard's healthy / amber cut-offs (`marginHealth`) |
| `stock.ts` | what a shop can order of a product: on hand less reserved (`availableOf`) |
| `barcode.ts` | barcodes: hardware scanners (`useScannerWedge`), camera (`startCameraScan`), `findByCode`, `validEan` |
| `promotions.ts` | volume discount rules (`bestPromo`, `nextPromo`); identical copy of `backend/src/promotions.ts` |
| `shop-prices.ts` | prices agreed with one shop (`linePriceFor`: the best promotion, the shop's rule, the cheaper of the two); identical copy of `backend/src/shop-prices.ts` |
| `empties.ts` | `useEmpties`: crates and kegs each shop holds, `emptiesTotal` |
| `returns.ts` | returns at delivery: the driver's entry (`returnsOf`, `returnsValue`, `overReturned`), what is left to collect at the door (`cashAtDoor`), reasons, the month's `summarize` |
| `van.ts` | van sales on the phone: `priceSale` (as the server prices it), `inVanNow` (sales not sent yet included), `deliveryNoteHtml`, `whyRefused` |
| `features.ts` | which switched parts the server offers (`/health` → features: van sales); `useFeatures()` for menus, off until the server says on |
| `van-queue.ts` | the van kept on the phone (`cacheVan`), `sell` (now, or kept without signal), `flushVanQueue` / `startVanQueue`, the "couldn't be sent" list |
| `sales-book.ts` | the sales and purchase books as CSV rows (`salesBookCsv`, `purchaseBookCsv`) |
| `invoice-print.ts` | printable tax invoice, credit note and account statement (`invoiceHtml`, `creditNoteHtml`, `statementHtml`, `statementCsv`); `printHtml` (iframe on web/desktop, native plugin on phones); `downloadCsv` / `downloadJson` (the share sheet on phones) |
| `receipt-print.ts` | fiscal receipt on 58–80 mm paper, laid out like ATK's examples, with the QR drawn by zxing's writer |
| `improvements.tsx` | toast host, command palette (Ctrl/⌘+K), activity drawer |
| `tweaks-panel.tsx`, `use-tweaks.ts` | the design tweaks panel: dark mode, density, accent colour, sidebar width, assistant button |
| `ui.tsx` | icons and small atoms: `Icon`, `Avatar`, `Pill`, `StagePill` (an order's stage, Cancelled in red), `Pipeline`, `StockBar` |
| `use-escape.ts`, `use-scroll-top.ts` | Escape closes a dialog; a new screen starts at its top |

## `prototype/screens/` — one file per screen or dialog

| File | Who | What it is |
|---|---|---|
| `login.tsx` | all | the three doors, sign-up, server address, demo accounts, "Forgot password?" (`ForgotByEmail`) |
| `platform.tsx` | operator | Platform (only logins in `OPERATOR_EMAILS`): Clients (each company's plan, its invoice, Mark paid, void) and the errors the server and the apps reported |
| `subscription.tsx` | owner | Workspace settings → Magazin subscription: state, the invoice to pay with the IBAN, past invoices; `BillingPill` |
| `terms-gate.tsx` | owner | "I accept" for the Terms and Privacy Policy, once per workspace and version; can't be closed |
| `set-password.tsx` | all | what a link from an email opens (`?link=`): a new password, or an invite's first one, then signed in |
| `employee-shell.tsx` | Staff | the staff portal: task queue for the role's step, Completed, Activity, role tools (manager alerts, team load, finance receivables, warehouse inventory, driver route) |
| `client-portal.tsx` | Shop | the shop portal: cart (delivery day, minimum, repeat), My orders, tracking, invoices, account |
| `client-dashboard.tsx`, `client-catalog.tsx` | Shop | the shop's dashboard (reorder, spend) and catalog (favorites, product drawer) |
| `order-detail.tsx` | all | the order drawer: pipeline, checks, lines, pick list, route, proof of delivery, invoice, timeline |
| `order-cards.tsx` | all | phone layout of order lists; `DeliveryDay` badge (Late) |
| `new-order.tsx` | Owner, Manager, Shop | New order (paste a message) and Change order |
| `standing.tsx` | Owner, Shop | standing orders: `RepeatPicker`, `StandingOrdersList` |
| `promotions.tsx` | Owner | volume discounts: list, pause, the promotion form |
| `shop-prices.tsx` | Owner, Manager | prices per shop: `ShopPricesDialog` (Businesses → Prices), `ShopPricesPanel` (staff portal → Shop prices), `ShopPriceReport` (on Promotions) |
| `cash.tsx` | Driver, Finance, Owner | drivers' door cash: `MyCash` (Hand over), `DriverCash` (count per driver and day, month view) |
| `statement.tsx` | Owner, Finance, Shop | the account statement (kartela): `StatementDialog` with print / PDF, CSV, email |
| `shop-credit.tsx` | Owner, Finance, Shop | money we owe a shop: `ShopCreditDialog` (history, Use on an invoice, Refund), `ShopsInCredit` (Finance → Receivables), `ShopCreditPanel` (the shop's Account) |
| `empties.tsx` | Owner, Manager, Shop | empties per shop: `EmptiesList`, `EmptiesDialog` (count, history) |
| `returns.tsx` | Owner, Manager, Warehouse | returns at delivery: To check (count the truck), Report (the month by reason, product, shop, driver) |
| `van.tsx` | Driver, Owner, Manager, Warehouse | van sales: `MyVan` and `VanSaleDialog` (the driver sells, prints the invoice or the delivery note), `VansScreen` (load a van, count it back) |
| `sales-book.tsx` | Owner, Finance | VAT books: VAT to pay, the sales book, the purchase book (add supplier invoices), CSVs |
| `scanner.tsx` | Owner, Manager, Warehouse, Shop | the scan dialog (camera + code field); `ReceiveStockDialog` |
| `products.tsx`, `product-import.tsx` | Owner, Manager | catalog and product form; CSV import/export |
| `businesses.tsx` | Owner, Manager, Finance | shops, credit, portal logins; each person sees only what their permissions allow |
| `employees.tsx` | Owner | team, invite, reset password |
| `deliveries.tsx`, `route-map.tsx`, `leaflet-map.tsx`, `route-plan.ts` | Owner, Driver | dispatch, the map (Leaflet loaded on first use), route planning |
| `warehouse-layout.ts` | Warehouse | aisles/bays from the catalog, pick walk |
| `invoices.tsx` | Owner, Finance, Shop | invoices, payments, print/PDF, CSV |
| `analytics.tsx` | Owner | revenue, mix, top products/customers |
| `permissions.tsx`, `audit.tsx`, `settings.tsx` | Owner | roles & permissions, audit log, Workspace settings (company, deliveries) |
| `account.tsx` | all | change password, sign out on all devices, delete account (the Owner's workspace 30 days later), Download all data, Reset password / Send invite again buttons |
| `lang-switch.tsx` | all | Shqip / English |
| `demo-tour.tsx` | visitors | the 60-second product tour |
| `shared.tsx` | — | `PageHead`, `Modal`, `FormField`, `DecimalInput`, `FilterChips`, `SearchBox`, `TabBar`, `MobileBar`, `LegalLinks` (Privacy policy · Terms) |

## `styles/`

Plain CSS. `main.tsx` imports the sheets in order, and later sheets override
earlier ones. Put new rules in `styles-responsive.css` (layout, touch sizes,
new components) unless an existing sheet owns that component. The touch-size
block is `@media (pointer: coarse)`.

## Tests

Tests sit next to the code: `<module>.test.ts` or `<screen>.test.tsx`. See
[`../docs/TESTING.md`](../docs/TESTING.md).
