# Testing Magazin: logins and what to try

This is the page to send to the people testing the app. It covers the Kosovo
demo company, **Dardania Pije sh.p.k.**, a drinks distributor in Prishtinë
that `npm run demo:kosovo` builds (see the end of this page).

**Every login uses the password `Dardania-2026`.** On the sign-in screen,
pick the right tab first: **Owner**, **Staff** or **Shop**.

## Logins

| Who | Email | Tab | Their job in the app |
|---|---|---|---|
| Agron Shala, owner | `pronari@dardania-demo.com` | Owner | sees everything: dashboard, reports, settings, team |
| Arben Krasniqi, general manager | `menaxheri@dardania-demo.com` | Staff | approves new orders |
| Blerta Gashi, finance | `financa@dardania-demo.com` | Staff | issues invoices, records payments, confirms drivers' cash |
| Driton Hoxha, warehouse | `magazina@dardania-demo.com` | Staff | picks and packs orders, checks goods that come back |
| Valon Berisha, driver | `shoferi@dardania-demo.com` | Staff | delivers, takes cash, collects empty crates |
| Fatos Morina, driver | `shoferi2@dardania-demo.com` | Staff | the second driver |
| Market Liria, Prishtinë | `liria@dardania-demo.com` | Shop | orders from the shop portal |
| Kafe Bar Sheshi, Prishtinë | `sheshi@dardania-demo.com` | Shop | 〃 |
| Restorant Te Ura, Prizren | `teura@dardania-demo.com` | Shop | 〃 (has a special wine price) |
| Market Arbëria, Pejë | `arberia@dardania-demo.com` | Shop | 〃 |
| Hotel Bjeshkët, Pejë | `bjeshket@dardania-demo.com` | Shop | 〃 (gets 5% off everything) |
| Pizzeria Napoli, Gjakovë | `napoli@dardania-demo.com` | Shop | 〃 |
| Kafe Diamond, Ferizaj | `diamond@dardania-demo.com` | Shop | 〃 (late paying its invoices) |
| Market Ylli, Gjilan | `ylli@dardania-demo.com` | Shop | 〃 |
| Mini Market Besa, Mitrovicë | `besa@dardania-demo.com` | Shop | 〃 (pays half at a time) |
| Restorant Lisi, Fushë Kosovë | `lisi@dardania-demo.com` | Shop | 〃 (stopped ordering a month ago) |

Four more customers (Market Rinia, Kafe Lounge Zana, Supermarket Dukagjini,
Restorant Kulla) order by phone and have no login.

## How an order moves

Every order passes five steps, and each step belongs to one person:

```
New (pending) → Approved → Invoiced, being picked → Out for delivery → Delivered
   manager         finance        warehouse              driver
```

Everyone shares the same orders. Testers working at the same time will see
each other's changes, so tell each other who is playing which role.

## What is waiting when the demo is fresh

Right after a rebuild there is a fixed set of work at every step. Testers use
it up as they go, so this list is only true until someone acts on it.

| Login | Finds waiting | Try |
|---|---|---|
| **Manager** (`menaxheri@`) | 5 new orders: Market Liria, Kafe Bar Sheshi, **Hotel Bjeshkët (urgent, for a wedding)**, Kafe Diamond (has overdue invoices), Market Ylli | approve some; cancel one; change a quantity before approving |
| **Finance** (`financa@`) | 3 approved orders to invoice (Market Arbëria, Hotel Bjeshkët, Kafe Lounge Zana) · €97.80 cash Valon collected yesterday, to confirm · overdue invoices, mostly Kafe Diamond's | issue an invoice and open the PDF; record a payment; count the drivers' cash (**Driver cash**); look at the VAT book and purchase invoices |
| **Warehouse** (`magazina@`) | 3 orders to pick (Mini Market Besa, Restorant Te Ura, Restorant Kulla) · 2 cases of damaged apple juice Market Ylli sent back yesterday · low stock: Birra Peja Dark, Ice tea; **Lëng dredhëze is sold out** | pick an order (try the barcode scanner); check the returned goods; receive new stock |
| **Driver Valon** (`shoferi@`) | 2 deliveries: Market Liria (Prishtinë), Market Rinia (Vushtrri) | open a stop and use its **Proof** tab: who received it, cash taken, empty crates back, a damaged item returned |
| **Driver Fatos** (`shoferi2@`) | 1 delivery: Pizzeria Napoli (Gjakovë) | deliver it |
| **Owner** (`pronari@`) | the whole picture, plus one order out of the warehouse with **no driver** (Supermarket Dukagjini) | assign a driver; read the dashboard and analytics; add a product, a shop or a team member |
| **A shop** (e.g. `liria@`) | its catalog with its prices and discounts, its orders and invoices | place an order; repeat a past one; see the weekly standing order (Market Liria, Mon and Thu) |

## What is in the data

- **4 months of history**: about 200 orders, one to three every day except
  Sunday. Most are delivered and paid. A few had goods returned (each with a
  credit note) and a few were cancelled.
- **35 products** across beer, water, juice, soft drinks, wine, spirits,
  coffee and tea, snacks and groceries, at 18% VAT (milk, sugar, oil and flour
  at 8%). Glass-bottle beer and kegs carry a deposit, so the empties count
  shows something.
- **Discounts**: 8% on Birra Peja 0.5L × 20 from 10 cases; 5% on water from
  20 cases; 2% for Gold and Platinum shops; Hotel Bjeshkët's 5% on everything;
  Restorant Te Ura's fixed price on the Vranac red wine.
- **Purchase invoices** from four suppliers, for the purchase book and the VAT
  return.

## Starting over

When the data gets messy, rebuild it. The logins stay the same (same emails,
same password); only the data is new. On the server that runs the test copy:

```sh
cd backend && npm run demo:kosovo:reset
```

Or with Docker, see [DEPLOY.md](DEPLOY.md) (*Demo data for testers*).
Anyone signed in is signed out and signs in again with the same password.
