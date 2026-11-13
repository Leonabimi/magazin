# Testing

There are four layers. Each catches a different kind of mistake. CI runs the
first three on every push and PR (`.github/workflows/ci.yml`, about 2 minutes); the
browser checks run on demand, and the Android and desktop workflows run them for
release tags (`v*`) or when started by hand, to stay within GitHub's free minutes.
Before merging app changes, run `e2e/android-smoke.mjs` and `e2e/desktop-smoke.mjs`
locally (see below).

| Layer | Runs | Catches | Where |
|---|---|---|---|
| API | `cd backend && npm test` | wrong data, missing permission checks, tenant leaks, stock and money mistakes | `backend/test/*.test.ts` |
| App logic | `npm test` | formatting, parsing, sync, offline queue, API client behavior | `src/**/<module>.test.ts` |
| App screens | `npm test` | a screen that crashes, a flow that sends the wrong request | `src/**/*.test.tsx` (jsdom) |
| Browser | `e2e/*.mjs` against a running app | layout at real sizes, real browsers, the desktop and Android shells | `e2e/` |
| Full flow | `cd e2e && npm run flow` (starts its own servers) | a whole day of work through the real UI, every role, from an empty database: the numbers stay right end to end | `e2e/flow/` |

Coverage gates (CI fails below them, so raise them as tests are added):

| Suite | Lines | Statements | Functions | Branches | Configured in |
|---|---|---|---|---|---|
| API (`npm run test:coverage` in `backend/`) | 99 | 98 | 98 | 93 | `backend/vitest.config.ts` |
| App (`npm run test:coverage`) | 94 | 90 | 83 | 85 | `vite.config.js` |

At the time of writing (2026-11-04) the unit tests alone cover 99.8% of the API's
lines (93% of branch paths) and 95% of the app's (86%; 89% measured without the
React Compiler). Together with the full flow (`npm run flow:coverage`) both reach
100% of lines. The API's hand-run scripts (`demo-kosovo`, `create-owner`, `seed`…)
are excluded.

## API tests (`backend/test/`)

- Each file builds the real app in-process (`buildApp()` + `app.inject()`).
- They run against their own database, `backend/data/magazin-test.db`, so no
  server is needed and dev data is never touched.
- `fixture.ts` resets it to the Spanish "Leon Distribució" workspace (password
  `demo1234`). Files run one at a time because they share it.

| File | Covers |
|---|---|
| `api.test.ts` | every endpoint; the full pipeline place → approve → invoice → pick → assign → deliver, cancel; stock, idempotency, CRUD, payments |
| `tenancy.test.ts` | workspace A can't see or touch B (404); token forgery; shops can't see each other |
| `staff-scope.test.ts` | Warehouse and Drivers: no purchase price or shop credit terms in any reply they can read; no setting a cost (create, edit even unchanged, import); Owner, Manager and Finance keep both |
| `security.test.ts` | attacks as real logins: a shop on another shop's orders, lists, statement or Idempotency-Key; client-sent prices; bad quantities; forged tokens; staff above their role; the sign-in lockout with a forged X-Forwarded-For; SQL-ish ids; `__proto__`; security headers |
| `server-shell.test.ts` | the HTTP shell: broken JSON and other client errors in the `{ error }` envelope, unknown paths, the CORS allow-list (phone and desktop apps always allowed), HSTS only over https behind a trusted proxy, the built web app at `/` (its caching and CSP) |
| `errors.test.ts` | crashes kept for the operator and emailed at most hourly, those outside any request too (an uncaught one then restarts the server), the app's own reports, who may read them, 90-day pruning |
| `no-body.test.ts` | every write endpoint sent no body, an id that names nothing, a real id, and bodies that are not an object: never a 500, always an error code |
| `orders-edges.test.ts`, `auth-edges.test.ts`, `input-edges.test.ts`, `team-business-edges.test.ts`, `money-edges.test.ts`, `small-edges.test.ts` | each endpoint with what people leave out or get wrong: company fields too long, no shop, a date that isn't one, lines at zero, a product taken off sale, empty sign-ups and sign-ins, catalog import rows, van loads and sales, standing orders, invites, portal logins, paying a paid invoice, cancelling twice, purchase invoices, empties counts, a second cash handover |
| `fiscal-edges.test.ts` | the fiscal register reporting a missing document and a chain broken by hand; an invoice from an older database still cancelled by a credit note; receipts stop when the workspace leaves Kosovo |
| `push-transport.test.ts` | one notification through Firebase and Apple (stood in, throwaway keys): sent, the app gone, try later; Firebase's sign-in kept for the hour and a failed one reported |
| `ratelimit.test.ts` | the sign-in lockout: 8 failures per address and login, cleared by a success, ended with its 15 minutes; a long list of failures drops the stale ones |
| `config.test.ts` | settings read at start-up: a weak `JWT_SECRET` stops a production server (a warning in development); push on for the platforms whose keys are set (a message for one without keys is not tried), keys as file paths, a broken service account turns Android off |
| `backup.test.ts` | database copies: complete and readable, only the newest `BACKUP_KEEP` kept, `npm run backup` as a command, the daily schedule logs a failure instead of crashing |
| `integrity.test.ts` | a workspace built through the API runs every money and stock flow, then `integrity.ts` finds stock, balances, payments, tenancy and the fiscal register consistent; the checker catches broken data |
| `delivery.test.ts` | delivery days, cut-off in the workspace time zone, shop vs staff dates, minimum order, settings validation |
| `edit.test.ts` | changing an order: reservation deltas, kept prices, who may edit when; no cancel once out for delivery |
| `standing.test.ts` | standing orders: once per delivery day, short stock, shop on hold, paused, validation, isolation |
| `promotions.test.ts` | volume discounts: best-one-wins, for every shop (old tiers ignored), dates, "add N more", order and invoice prices, re-pricing on change, what a shop sees, validation, permissions; the app's copy of the rules is identical |
| `fiscal.test.ts` | invoice numbers without gaps, frozen parties, credit notes (void and cancel), the register detects changes and refuses edits, shops see only their own credit notes |
| `receipts.test.ts` | consumer receipts: VAT letters, ATK fields, signature verifies, numbering, cancellation, the register, ATK mode refused, isolation |
| `cash.test.ts` | cash collected at the door becomes a payment |
| `purchases.test.ts` | the purchase book: checks, duplicates, removal; VAT to pay = sales VAT − purchase VAT; only `fin.vat` |
| `sales-book.test.ts` | the sales book: VAT split per rate, credit notes negative, totals, month/range validation, only `fin.vat` |
| `margin.test.ts` | the dashboard's gross margin on prices without VAT: 18%, 8% and 0% lines at the rate they were sold at, products without a cost, cancelled orders; shops refused, other workspaces apart |
| `empties.test.ts` | crates and kegs: deliveries add, the driver's count of returned empties takes away, counted corrections, history, permissions, shops see only their own |
| `account.test.ts` | deleting an account: the owner's removes the workspace; staff/shop logins are anonymised, and so is a login another company's records still name (the deletion goes through); an owner who also works elsewhere is disabled there |
| `passwords.test.ts` | Argon2id hashing, legacy bcrypt logins upgraded on sign-in |
| `signup.test.ts` | closed sign-up on production servers |
| `push.test.ts` | who gets notified for each pipeline step, in which language; promotions announced once, to every shop, on their start date |
| `shop-credit.test.ts` | shop credit: prepaid returns, a paid order cancelled, a paid invoice voided, cash above what was due (and the driver's day), credit used and paid back, the statement's running balance through it all, refusals (amount, role, other shop or workspace), the ledger can't be changed |
| `credit-correction.test.ts` | door cash entered by mistake: the credit, the driver's day and its count, the statement, what may be corrected and by whom, the shop's view, an old ledger rebuilt |
| `undo-payment.test.ts` | undoing a payment: the invoice, order, shop balance, statement, events and activity; the same-day rule (Finance) and the Owner; shop credit given back; door cash until the day is counted; refused on a fiscal receipt, a cancelled invoice, twice, without a reason, for the wrong role or workspace; the shop's view; `db:check` still agrees afterwards (undone payments don't count as paid) |

**Writing one.** Copy the `api()` / `login()` helpers from an existing file.
Call `reseed()` in `beforeAll` and `afterAll`. For every new endpoint, test:
- the happy path
- the stock or money effect (read the row back from `db`)
- a role that must be refused (403)
- another shop or workspace that must not see it (404)

## App tests (`src/`)

- Vitest uses the Vite config, so imports and the React Compiler behave as in the build.
- Logic tests run in Node. A file that needs a DOM starts with
  `// @vitest-environment jsdom`.
- `fetch` is always faked (`vi.stubGlobal('fetch', …)`) or the API is spied
  (`vi.spyOn(api, 'placeOrder')`). No test needs a server.

| File | Covers |
|---|---|
| `api.test.ts` | headers, `ApiError`, offline (`status 0`), session-ended on 401, idempotency key, server address, adapters, delta order sync |
| `i18n.sq.test.ts` | Albanian translations, counts, activity entries, `1.234,50 €`, Albanian dates, switching language |
| `prototype/format.test.ts` | money, dates, `dayLabel`, names, accent-free search |
| `prototype/order-parse.test.ts` | WhatsApp/Viber messages → order lines |
| `prototype/insights.test.ts` | shops that stopped ordering |
| `prototype/margin.test.ts` | gross margin without VAT: VAT taken out, one product's margin, the dashboard figure and its cut-offs |
| `prototype/csv.test.ts`, `data.test.ts`, `outbox.test.ts` | catalog import, demo pipeline/VAT (and the sample's orders never in the future, even just after midnight), offline deliveries |
| `prototype/screens/route-plan.test.ts`, `warehouse-layout.test.ts` | delivery routes, pick walk |
| `prototype/screens.smoke.test.tsx` | **every screen for every role** opens without a crash or React error, plus every order-detail tab and the Owner's main dialogs (uses the offline demo data) |
| `prototype/screens.sparse.test.tsx` | every screen of every role again, with the sample's optional details taken away (no contact, email, limit, notes, driver, cost, par…): nothing may crash or log an error |
| `prototype/screens/statement.test.tsx` | the account statement: an empty period, dates the wrong way round, a load or print that fails, credit used, Email only with an address |
| `prototype/screens/order-detail-states.test.tsx` | the order drawer: discounts, short stock, a product no longer in the catalog, ticking pick lines, a shop with no city, a cancelled order's timeline, a receipt not yet reported whose print fails, a cancel called off |
| `prototype/screens/new-order-states.test.tsx` | New order: a message with no products, a best guess to check, a line set back to no product, the same product twice, the server's answers, a change to an order whose product left the catalog, leaving mid-load |
| `prototype/screens/products-states.test.tsx` | Products: an empty catalog offline and live, a bookmarked table view, out / low / OK, pictures and inactive ones, a category renamed while filtered, refusals with no reason, the offline sample |
| `prototype/screens/login-states.test.tsx` | sign-in: sign-up closed, each door's heading and forgot-password help, a workspace with defaults, too many attempts, the offline demo, the phone app's server address (Android emulator, none answering, saved), a reset link that can't be sent |
| `prototype/screens/platform-states.test.tsx` | the operator's Platform: each kind of client, search by name or email, Plan opened and closed, Print, a free plan, errors with some details, refusals with no reason |
| `prototype/screens/settings-states.test.tsx` | Workspace settings: a new workspace's defaults, leaving mid-load, a save offline or refused, Spain → Kosovo, the fiscal register (intact, changed, refused), receipt settings |
| `prototype/screens/employees-states.test.tsx` | Team: a temporary password from an empty or full team, an invite email not sent, refusals with no reason, an unknown role, a driver's zones (none, unticked, no cities, Owner only) |
| `prototype/screens/businesses-states.test.tsx` | Businesses: no shops yet, tiers, search and Clear, each sort, credit near and over the warning lines, empties held, Portal logins (statuses, a password shown once, an invite, refusals) |
| `prototype/screens/staff-states.test.tsx`, `invoice-states.test.tsx` | the staff portal and the Invoices screen in their less usual states: alerts, filters, stock levels, late invoices, credit payments, cancels that leave credit, credit notes, undone payments, failed prints |
| `prototype/screens/new-order.test.tsx` | New order from a pasted message; Change order (staff and shop); volume discount pricing |
| `prototype/invoice-print.test.ts` | the printed invoice and credit note carry what VAT law Art. 45 requires; text people typed prints as text, never as markup |
| `prototype/receipt-print.test.ts` | the printed receipt has ATK's fields, TEST / OFFLINE / CANCELLATION; text prints as text |
| `server-policy.test.ts` | server addresses (plain http only for local ones), the Content-Security-Policy, and where the build puts it |
| `prototype/screens/login.test.tsx` | the sign-in screen's server address: public http refused before anything is sent; local http and https tried; the server row in the apps; a production server that can't be reached (or no connection at all) said so |
| `prototype/screens/permissions.test.tsx` | Roles & permissions: a role opened by click or keyboard, permission counts, the policy exported as JSON, no server / load failure |
| `prototype/screens/leaflet-map.test.tsx` | shop names on the delivery map show as text, never as HTML |
| `prototype/barcode.test.ts` | check digits, code → product (barcode, SKU, UPC vs EAN), scanner keystrokes vs typing, the camera with the browser's own detector (each code once, unreadable frames skipped, stop) |
| `prototype/screens/scanner.test.tsx` | scan to pick (hardware scanner and dialog), receive stock |
| `prototype/screens/empties.test.tsx` | the empties list and the count dialog |
| `prototype/screens/demo-tour.test.tsx` | the product tour: plays and pauses, steps by button, step bar and keys, the way out in demo and production builds; the spotlight on a computer and a phone |
| `prototype/sales-book.test.ts` | the sales and purchase book CSV columns and rows |
| `prototype/screens/promotions.test.tsx` | the Owner's Promotions screen: list, pause, create (exact payload, price example), edit a whole-catalog one (opens as the whole catalog) |
| `prototype/screens/products.test.tsx` | the product form: cost without VAT, sale price with VAT, the margin preview |
| `prototype/screens/product-import.test.tsx` | catalog export and template without the cost column for Warehouse; a file with costs stopped before it is sent; files too big, without SKU or rows; over 50 wrong rows; an import turned down, refused, or done |
| `prototype/app-live.test.tsx` | the whole app against a stand-in server: the tour signs in to the demo account, a return from the background after a minute reloads, the Owner's refused step and cancel |
| `prototype/screens/refusals.test.tsx` | what the smaller dialogs say when the server refuses: a shop's special price, an empties count, a return checked back, stock received by scanning |
| `prototype/screens/account.test.tsx` | Send invite again and Reset password on a person's row: asked first, the temporary password shown once, refusals in words |
| `prototype/screens/sales-book.test.tsx` | the VAT books: a supplier invoice added to and removed from the purchase book, refusals keep what was typed |
| `prototype/screens/print-and-audit.test.tsx` | Magazin's own invoice printed from Subscription (the phone app's print dialog); the audit log closed before it loads |
| `prototype/screens/dispatch.test.tsx` | Dispatch: a driver picked for a waiting order, on the device and through the server (an order that moved on meanwhile is reported); Auto-assign with no driver, nothing waiting, a driver with no login, several at once; a stop moved to another driver; Completed |
| `prototype/live.test.ts` | who an open order waits on, by role; what is new announced as a toast, and as a system notification when the app is behind (a click brings it forward) |
| `prototype/screens/delivery-ui.test.tsx` | Workspace settings → Deliveries, the Late badge, standing orders list |
| `prototype/screens/invoices.test.tsx` | Invoices: overdue follows the server, a double press cancels once; undoing a payment (the button only where allowed, why not otherwise, a reason required, once, the refusal in words); payments from a phone card and refusals |
| `prototype/screens/shop-credit.test.tsx` | Record payment offering the shop's credit, the credit dialog (use on an invoice, refund), the shop's Account panel, a statement in credit; correcting door cash entered by mistake; every kind of movement, refusals with no reason |
| `prototype/app-chrome.test.tsx` | the offline banner (no signal; deliveries the server refused, listed until done, then the button again), Install the app (browser prompt, iPhone help), the crash screen (reported, try again, reload), pull to refresh, the subscription banners |
| `prototype/lazy.test.ts` | a screen whose file is gone after a release reloads the app once (not offline, not in a loop); idle-time preloading |
| `pwa.test.ts` | the web app's service worker: an update reloads once (not on the first visit), a new version offered with Reload; installing through the browser's prompt or iPhone's Add to Home Screen, nothing inside the apps |
| `native.test.ts`, `native-push.test.ts` | the phone app with Capacitor's plugins stood in: platform hooks, status bar, keyboard, splash, haptics, Android's back button closing the top sheet; push asked for only when the server can reach that platform, Android's channel, the token with the language, a tapped notification opening its order, the token forgotten at sign-out |
| `prototype/command-palette.test.tsx`, `improvements.test.tsx` | Ctrl/⌘+K: an order opens on Orders, a shop goes to Businesses, accent-free search, arrows/Enter/Escape; toasts with Undo or an action; the activity feed live and offline; the Owner's weekly recap |
| `prototype/owner-dashboard.test.tsx` | the Owner's dashboard: revenue without VAT, the 30-day chart across a clock change, low stock of the offline sample |
| `prototype/tweaks-panel.test.tsx` | the appearance panel: opened and closed by the host, every control's value and its accessible name, dragging inside the window, the slide-deck rail switch |

**Writing one.**
- For pure logic, import the function and assert.
- For a screen, render it with `@testing-library/react`, then:
  - drive it the way a person would (`fireEvent.change` / `click` on labels and
    button names, not CSS classes, where you can);
  - assert on what it **sends** (`expect(spy).toHaveBeenCalledWith(...)`) and
    on what it **shows**.
- A new nav screen is picked up by the smoke test automatically.

## The full flow (`e2e/flow/`)

`cd e2e && npm run flow` builds a Kosovo distributor from an empty database
through the real UI and runs a day of its work with every role: sign-up,
settings, the team by invite email, catalog and CSV import, shops and their
logins, promotions and prices per shop, shop and staff orders, the whole
pipeline (offline delivery included), payments, VAT books, returns, empties,
van sales, reports, Albanian, phones, accounts, a second company that must see
nothing, the operator's billing, push notifications, the camera scanner,
printing, the corners that coverage found untouched (a session ended
elsewhere, a checkout the server refuses, the app with no server, the tour),
and finally `npm run db:check`. It starts its
own mail sink, API (fresh `backend/data/e2e-flow.db`) and web app on spare
ports; about 15 minutes. Push notifications are on in that API, to throwaway
keys: `e2e/flow/push-sink.mjs` answers Firebase and Apple and records every
message, so who is told what is checked too. `npm run flow:webkit` runs it in
Safari's engine. `npm run flow:coverage` measures which lines of the app and
the API the run executed and adds the unit tests' coverage, listing the files
with the most lines nothing ran: the place to look for the next test. What each
spec covers: [`e2e/README.md`](../e2e/README.md#full-flow-run-flow).
Run it before a release, and after changing a flow that touches money or stock.

## Browser checks (`e2e/`)

All of these need the app running. Most use the Kosovo demo data
(`cd backend && npm run demo:kosovo`).

```sh
cd e2e
WEB_URL=http://localhost:5173 node golden-path.mjs                      # one order through every role (places a real order)
WEB_URL=http://localhost:5173 node responsive-audit.mjs                 # 6 roles × 5 sizes (360 → 1920 px)
ONLY=phone,tablet ROLES=owner,client node responsive-audit.mjs          # a subset
node shot.mjs driver "My cash" phone                                    # one screen, one role, one size → report/shots/
BROWSER=webkit node responsive-audit.mjs                                # Safari's engine (iPhone/iPad)
MZ_API=http://localhost:3001 node desktop-smoke.mjs                      # the Electron app (needs desktop/web, fixture data)
MZ_DESKTOP_BIN=../desktop/release/linux-unpacked/magazin node desktop-smoke.mjs   # the packaged app (CI), see docs/DESKTOP.md
node android-smoke.mjs                                                  # the Android app on an emulator (CI)
KEEP_DB=1 npx playwright test tour-screenshots.spec.js                  # refresh docs/screenshots
```

- `golden-path.mjs` prints PASS or FAIL for each of its 7 steps and exits
  non-zero on any failure, page error or server error. Run it before merging
  a change to the order flow.
- `responsive-audit.mjs` reports, per screen:
  - sideways scrolling, with the elements that cause it;
  - JavaScript errors and failed API calls;
  - touch targets under 32 px (a checkbox in a label counts as its label).
- Screenshots land in `e2e/report/responsive/` (not committed). Expect 0
  problems before merging layout changes.

**The desktop and Android apps on your own computer.**
- Desktop: `cd desktop && npm ci && npm run web`, an API with the fixture
  (`DATABASE_PATH=data/x.db node test/fixture.ts`, then the server), and
  `MZ_API=… node desktop-smoke.mjs`. Without a screen to use (or to keep its
  windows off yours), give it its own display: `Xvfb :99 &` then
  `DISPLAY=:99 MZ_DESKTOP_ARGS=--no-sandbox node desktop-smoke.mjs`
  (no sudo: `apt-get download xvfb && dpkg -x xvfb_*.deb x` and run
  `x/usr/bin/Xvfb`).
- Android: build the APK as CI does, pointed at your API on the host
  (`VITE_API_URL=http://10.0.2.2:3001 VITE_DEMO=1 MZ_DEV_HTTP=1 npm run build &&
  MZ_DEV_HTTP=1 npx cap sync android && cd android && ./gradlew assembleDebug`),
  start an emulator (`emulator -avd <name> -no-window -gpu swiftshader_indirect`),
  `adb install -r` the APK, then `node android-smoke.mjs`. It clears the app's
  data first and switches the app to English if the phone isn't.
- Both sign in as the fixture's Owner and accept the Terms when asked.

WebKit needs its system libraries (`sudo npx playwright install-deps`).
Without sudo:
1. Set `PLAYWRIGHT_SKIP_VALIDATE_HOST_REQUIREMENTS=1`.
2. Unpack each missing `.so` (`apt-get download <pkg> && dpkg -x`) into
   `~/.cache/ms-playwright/webkit-*/minibrowser-wpe/sys/lib`.
