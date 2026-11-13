# Commercial: client readiness, earnings scenarios and first-invoice blockers

2026-11-12. Files read: `docs/features/client-readiness-roadmap/README.md`, `backend/src/routes/billing.ts`, `backend/src/billing.ts` (header, operator and VAT lines only). `research.md` did not exist yet, so the competitor list is my own. I did not re-read `docs/APP-GUIDE.md`, `docs/DEPLOY.md` or `docs/FISCAL.md` in full; the README summarises them.

## Summary

- At Leon's decided prices (€49 / €99 / €199, shops free) a realistic solo-founder path is about 8 paying distributors at 12 months, 20 at 24 and 35 at 36 (base case). That is roughly €3.6k, €11.8k and €22.7k revenue in each year, about €38k in 36 months.
- Conservative is about €13k and optimistic about €88k revenue over 36 months. The "~€80 average per client" is too high for Kosovo's small distributors: with a 70/25/5 plan mix it is about €69; €79 needs 10% of clients above 30 staff.
- Running costs are small (about €15–30 a month for servers, email and domain, plus an accountant). The biggest cost is Leon's own time, so cash break-even is reached with about 3 clients, but paying back his time takes about 2.5 years in the base case.
- Blockers before the first invoice are commercial and legal, not code: a registered company with a bank account, contract/terms and a data-processing agreement, `OPERATOR_*` and SMTP set, a hosted server (not the laptop), and a support promise. Billing itself already works.
- Everything marked "unconfirmed" below is an assumption the orchestrator or Leon should check; no figure here is a decided price.

## Competitors' pricing

Only one local competitor price was confirmed. Others need the product researcher or a manual check.

| Tool | Market | Price | Date checked | Source |
|---|---|---|---|---|
| Klikont Falas | Kosovo (POS, inventory, accounting, ATK fiscal invoices) | €0/month, 1 user, 100 products | 2026-11-12 | [1] |
| Klikont Pro | Kosovo | €49/month, up to 10 users, unlimited products | 2026-11-12 | [1] |
| Klikont Enterprise | Kosovo | custom, API and account manager | 2026-11-12 | [1] |
| Other local tools "€10–49/month" | Kosovo | Leon's note of 2026-10-23, not re-verified | n/a | README |
| Choco, Orderlion, Rekki | DE/AT/UK-EU | prices not confirmed by me | n/a | unconfirmed |

Reading: Klikont Pro is general business software (POS, accounting), not distributor ordering with shop portals, so Magazin's €49 Start sits at the same price as the nearest known local tool. That supports Start but leaves little room to go higher. Markets covered: Kosovo only.

## Market size to reachable clients

- ARBK counts from the README (drinks wholesale 325, mixed food and drink 391, coffee 239, water and soft-drink producers 134) add up to 1,089 active businesses. I could not re-confirm them: ARBK's open data was not reachable, and a third-party mirror (ARBK Atlas) shows a different category, "non-specialized wholesale", at 1,520 registered and 773 (51%) active, undated [2]. Treat 1,089 as unconfirmed and the right order of magnitude.
- Many of these are one-person shops or producers with no delivery pipeline. Assumption: about 30% (about 330) have enough staff and orders to need an order pipeline. Magazin needs at least a manager, a warehouse person and a driver.
- Win rate (assumption, no source): a solo founder selling in person and by demo closes about 1 in 8 to 1 in 15 qualified meetings, with a sales cycle of 1–3 months. Churn assumption: 10% a year (base), 20% (conservative), 7% (optimistic), already netted into the client counts.

Paying clients at the end of each period (net of churn):

| Scenario | 12 months | 24 months | 36 months | Share of about 1,089 at 36 months |
|---|---|---|---|---|
| Conservative | 3 | 8 | 12 | 1.1% |
| Base | 8 | 20 | 35 | 3.2% |
| Optimistic | 15 | 40 | 75 | 6.9% |

Optimistic assumes 1 or more reseller or accountant referrals and a helper doing demos from year 2.

## Revenue per scenario

Plan mix (assumption). Start (≤10 staff) is the normal Kosovo distributor, Biznes needs 11–30 staff and Pro needs 30+, rare locally.

| Scenario | Mix Start / Biznes / Pro | List average per client per month | Net of annual prepay (10 for 12) |
|---|---|---|---|
| Conservative | 80 / 18 / 2 | €61 | about €58 (5% prepay discount effect) |
| Base | 70 / 25 / 5 | €69 | about €65.5 |
| Optimistic | 60 / 30 / 10 | €79 | about €73.5 |

So the earlier "~€80 average" is only reached in the optimistic case.

Revenue by year, using average clients in the year (a straight ramp) times the net average, plus setup fees (average €50 / €75 / €100 on the adds, with 30% waived by prepay). All figures are rounded.

| Scenario | Year 1 | Year 2 | Year 3 | 36-month total |
|---|---|---|---|---|
| Conservative | €1.2k | €4.2k | €7.3k | about €12.7k |
| Base | €3.6k | €11.8k | €22.7k | about €38k |
| Optimistic | €7.8k | €26.4k | €53.9k | about €88k |

Monthly run-rate at month 36: conservative about €700, base about €2,300, optimistic about €5,500.

## Ways to earn from this (options, not decisions)

Plan prices are decided and are not re-priced here.

| Option | Rough value | Evidence and needs | Risk |
|---|---|---|---|
| Paid onboarding and data import (products, shops, opening balances) | €100–300 one-off per client; if 40% of clients buy it: base about €1–2k a year | The README lists "no shop import" as a gap, so Leon does it by hand today. Needs a price list and about 3–6 h of work per client. | Overlaps with setup €0–150; keep one setup price |
| Training (half-day on site) | €100–200 each; Pro already includes it | Leon's own Pro definition; Kosovo habit is in-person. | Eats Leon's selling time |
| Annual prepay, 10 months for 12 (decided) | Cash earlier; brings churn down | Already Leon's decision. | Refund questions: write the rule in the contract |
| Pay-By-Link (Raiffeisen) fee share | Unknown; I could not confirm a fee or whether a bank pays referral income | Approved feature 9. | Legal and regulatory: handling payments for others may need a licence. Do not take a cut without a lawyer; treat the feature as a retention benefit |
| Accountant export (feature 13) | Retention, not direct cash. Optionally a free referral from accountants | Accountants often decide which tool a small distributor uses (assumption). | Needs a Kosovo accounting format; unconfirmed |
| Extra staff bundle, e.g. +€10 for each 5 staff above a plan limit | Small | Fixes the jump from €49 to €99 for an 11-staff client | Complicates plans Leon fixed; only if clients ask |
| Diaspora and EU tier (DE/AT/IT wholesalers) | Possibly €99–199 a month per client, no data found | The README names Choco, Orderlion and Rekki as rivals there; I found no prices. | GDPR papers, e-invoicing, languages and support in another time zone come first: after Kosovo works |
| Suppliers or brands paying to promote products to shops | Unknown | No evidence collected | Could cost distributor trust; do not mix with the free shop promise |

## Costs for Magazin

Until launch Leon spends nothing: lead with free. Monthly fixed costs once live, all excluding VAT unless noted:

| Item | Cost | Free or cheaper option | Status |
|---|---|---|---|
| Server (Hetzner Cloud, shared CPU) | from €5.49 to €5.99 a month, plus 20% for server backups, about €7 total | Keep the laptop only for testing; production on a VPS is a devops blocker | Price confirmed on the vendor page [3]; backup rate from third-party reports [4], unconfirmed on the vendor page. Hetzner raised prices in 2026 [4] |
| Off-site copy of the database | about €3–5 (assumption) | A free cloud bucket tier | Unconfirmed |
| Domain | about €1–2 a month (assumption) | none | Unconfirmed |
| Email sending (SMTP) | €0 on a free tier of an email provider (assumption) | free tier; the code is silent without it | Unconfirmed; the README says SMTP is unset |
| Apple Developer Program | US$99 a year (my general knowledge; the page fetch failed) | Skip iOS at launch: the web app and PWA work | Unconfirmed [5] |
| Google Play | US$25 one-time | Skip at launch; the web app works | Confirmed [6] |
| Windows code signing (desktop) | I could not confirm any price; the Azure signing price page shows blanks [7] | Skip desktop at launch; ship web | Unconfirmed |
| Accountant for Leon's company | about €50–100 a month (assumption) | Do it yourself while turnover is under €30k | Unconfirmed |
| Lawyer to review terms, privacy text, DPA | €300–800 one-off (assumption) | Start from a template, review once | Unconfirmed |
| Company registration | unconfirmed fee; sole trader versus LLC is Leon's choice | n/a | Unconfirmed |
| ATK certification for consumer receipts | not needed for B2B invoices (README: AI 01/2026) | Do not sell consumer receipts | Fee unconfirmed |
| Payment collection | €0: bank transfer; Stripe is not available in Kosovo (README) | n/a | From README |

Fixed total: about €15–30 a month for services, plus an accountant if hired. In my model yearly fixed costs are about €2.0k in year 1 (includes the lawyer and store accounts), €1.6k in year 2 and €1.9–2.5k in year 3. Per client: about €1.5 a month of cash cost (hosting share, email, bank fees; assumption) and the real cost is support time: about 3–6 h in the first month, 0.5 h a month later (assumption).

Leon's own taxes (Kosovo):
- Corporate income tax is 10%. A business with gross income up to €30,000 is exempt from it but pays quarterly tax on gross receipts: 3% on trade and 9% on services, minimum €37.50 (reviewed 2026-08-07) [8]. Software subscriptions are most likely "services" (assumption, confirm with an accountant).
- VAT: registration is required above €30,000 turnover in a calendar year; below it is voluntary [9]. The 18% standard rate applies.
- Magazin's `plan_price` is stored VAT included and `OPERATOR_VAT_RATE` defaults to 0 (`backend/src/billing.ts`). That is fine below €30k. Above it, 18% of the price goes to the state unless prices are quoted ex-VAT: €69 becomes about €58.5 in Leon's pocket.
- Personal income tax is progressive 0% to €3,000 a year, 8% to €5,400, 10% above [10]. Pension 5% employee plus 5% employer on salary [9]. Dividend withholding is unconfirmed: the sources I fetched do not say.
- Moving above €30k loses the simple regime: base case stays below it in 36 months, optimistic crosses it in year 3.

## Profit and break-even

Profit before Leon's own pay, after yearly fixed costs, per-client costs and the tax above. Rounded.

| Scenario | Year 1 | Year 2 | Year 3 | 36-month cumulative | Cash break-even |
|---|---|---|---|---|---|
| Conservative | about -€0.9k | about €2.1k | about €4.5k | about €5.7k | about 3 clients to cover running costs; first positive full year in year 2 |
| Base | about €1.2k | about €8.9k | about €18.2k | about €28k | month 5–6 (about 3 clients plus one-offs) |
| Optimistic | about €5.0k | about €21.7k | about €40k | about €67k | month 3–4 |

Notes: optimistic year 3 pays a part-time support helper of about €6k and crosses the VAT threshold (10% corporate tax then applies instead of 9% gross, and VAT on VAT-inclusive prices cuts revenue by about 15%). Base year 3 also needs a slightly bigger server.

Payback on Leon's time (assumptions: about 800 h in year 1 selling, onboarding and supporting, 700 h a year after; build time already spent is not counted). Valued at €10 an hour, a modest local rate:
- Base: about €1.5 an hour in year 1, about €13 in year 2 and about €26 in year 3; cumulative profit covers his time at about month 30.
- Conservative: never inside 36 months (about €2.5 an hour overall).
- Optimistic: about month 14.

Takeaway: this is a side income or a base to grow, not a salary, until about 25 to 30 clients.

## Commercial blockers before the first invoice

Must exist (these are checks for the product manager):
1. A registered business for Leon with a bank account and IBAN. Without it nothing can be invoiced; `OPERATOR_NAME`, `OPERATOR_ADDRESS`, `OPERATOR_NUI`, `OPERATOR_EMAIL`, `OPERATOR_BANK`, `OPERATOR_IBAN` and `OPERATOR_VAT_RATE` are read from env and are unset today (README, `backend/src/billing.ts`). A tax-valid invoice number and wording for Leon's own sales needs his accountant's check; I did not verify that platform invoices meet ATK rules.
2. Terms of service and an Albanian-language order form, covering the 14-day read-only rule, "data never deleted", refunds on annual prepay and the 30-day workspace deletion.
3. A data-processing agreement and privacy text: the distributor is the controller of its shops' data and Magazin processes it. Needs lawyer review (Kosovo's data protection law; I did not find the exact text, unconfirmed).
4. A production server on a VPS with off-site backups, not a laptop behind a quick tunnel (README findings; owned by devops audit).
5. SMTP working, because reminders and invoices are sent by email.
6. A support channel and a written promise: a phone or WhatsApp number, hours, a first-response target. Start and Biznes best-effort the same business day; Pro same-day (Leon's definition). An SLA with uptime numbers is not advisable on a single VPS: promise effort, not a percentage.
7. Operator routine: someone checks bank transfers and presses "paid"; billing already gives invoices, a 7-day reminder and read-only after 14 days.
8. The staff limits (PR #90) merged, otherwise plans cannot be enforced; and demo mode off by default (PR #88).

Not blockers: Apple and Google accounts (the web app works), desktop signing, ATK certification (B2B only), Stripe.

## Risks

- Price sensitivity: Klikont Pro already offers 10 users for €49 [1]; Start cannot go up and discounts will be asked for.
- One-person bottleneck: more than about 25 clients needs a support helper.
- Trust: a new vendor holds a distributor's whole order book. A free pilot with 2–3 distributors and a data export (PR #88) lower that.
- Legal: privacy text and DPA are unreviewed; payment features can need a licence.
- Tax: crossing €30k changes Leon's regime and may reduce net income by about a sixth if prices stay VAT-inclusive.
- Market evidence: the counts and win rate are assumptions; revisit after the first 10 demos.

## Sources

Checked 2026-11-12 unless noted.
1. Klikont, pricing: https://klikont.com
2. ARBK Atlas (third-party mirror of the ARBK register), non-specialized wholesale: https://arbk.atlas-studio.eu/activity/4641 (found through search, page not opened; figures undated)
3. Hetzner Cloud: https://www.hetzner.com/cloud/
4. Bitdoze, Hetzner price changes and 20% backups: https://www.bitdoze.com/hetzner-cloud-cost-optimized-plans/ (third-party, from search result summary)
5. Apple Developer Program: https://developer.apple.com/programs/ (fee not confirmed; fetch failed)
6. Google Play Console registration fee: https://support.google.com/googleplay/android-developer/answer/6112435
7. Microsoft Artifact Signing pricing: https://azure.microsoft.com/pricing/details/artifact-signing/ (price shown blank)
8. PwC Tax Summaries, Kosovo corporate income tax: https://taxsummaries.pwc.com/kosovo/corporate/taxes-on-corporate-income (reviewed 2026-08-07)
9. PwC Tax Summaries, Kosovo other taxes (VAT, pension): https://taxsummaries.pwc.com/kosovo/corporate/other-taxes (reviewed 2026-08-07)
10. PwC Tax Summaries, Kosovo personal income: https://taxsummaries.pwc.com/kosovo/individual/taxes-on-personal-income (reviewed 2026-08-07)

Average salary context (about €713 gross a month in 2025, secondary report only): https://taxravens.com/en/kosovo/salary (unconfirmed; used only to judge price sensitivity).

## Decisions needed

1. Are the plan prices VAT-inclusive or ex-VAT when Leon sells to a VAT-registered distributor, and when does Leon register for VAT? Options: (a) keep VAT-inclusive and register at €30k; (b) quote ex-VAT now (€49 + VAT); (c) stay under €30k as long as possible. Recommended: (b) wording from day one, because B2B clients recover VAT and Leon's net income does not shrink when he crosses €30k. Prices themselves stay as Leon decided; this only fixes how they are written. The code stores `plan_price` as VAT included, so (b) needs a small billing change.
2. Company form and tax regime for the first year. Options: sole trader under the 3%/9% gross-receipts regime, or an LLC at 10% corporate tax. Recommended: ask the accountant once; the simple regime fits turnover under €30k.
3. Spend before launch. Options: spend nothing and ship web only; or pay for Apple, Google and Windows signing. Recommended: web only, free tiers, until the first paying client; pay only the lawyer review (one-off) because the contract is a blocker. This is Leon's call.
4. First clients: free pilot or paid from day one. Options: 2–3 free 60-day pilots for references; or paid from the start with setup €0 if prepaid a year. Recommended: 2 pilots with a written end date, then paid. Not decided.

## Assumptions

- The ARBK counts from the README are used as is; the 30% fit, win rate, churn, plan mix, setup averages, accountant and lawyer costs and support hours are my assumptions with no source.
- Client counts are net at the end of each period, with a straight ramp inside each year.
- No cost for Leon's own build time so far, and no salary for Leon.
- Domain, SMTP and off-site backup costs are placeholders; Apple's US$99 is from memory.
- Software subscriptions are taxed as "services" at 9% of gross receipts; an accountant must confirm.
- Euro and Kosovo only; no EU diaspora revenue is in the scenarios.

## Handoff

- Verifier: check sources 1, 3, 6, 8, 9 and 10 (fetched). Sources 2, 4, 5, 7 and the salary figure are weak or unconfirmed and are labelled so; the ARBK counts and every cost marked "assumption" have no source by design.
- Product manager: turn section "Commercial blockers" into roadmap items (company and bank, terms and DPA, `OPERATOR_*` and SMTP, support channel, VAT wording in billing, merge PR #88 and #90). Use the base case (8 / 20 / 35 clients) for planning and the break-even of about 3 clients for sizing. Features from "Ways to earn" are options for Leon's review, not requirements.
