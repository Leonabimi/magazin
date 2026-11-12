# Verification: client-readiness-roadmap

2026-11-12. Files checked: `research.md`, `commercial.md`, `devops.md` (outside-world facts only: hosting, backup storage, monitors, store and signing fees). `README.md` read for context; Leon's plan prices are decisions, not checked. `docs/FISCAL.md` read for the B2B fiscal rule. Every source below was opened on 2026-11-12 unless the row says otherwise.

## Summary

- 55 claims checked: **28 confirmed, 16 partly, 6 unsupported, 3 wrong, 2 could not check.**
- **Wrong:** commercial.md's ARBK mirror link (`activity/4641`) is textiles, not non-specialised wholesale. research.md says the README's counts use a different classification from its own mirror figures, but the README's 391 is the same code (4639). research.md's Ordermentum "A$108 per user" contradicts Ordermentum's own price page.
- **Changes to recommendations:** (1) Klikont advertises "Porosi online B2B" (online B2B orders) for retail and wholesale, so "Magazin is ahead on a shop portal" is not proven against Klikont. The positioning still holds (no driver, delivery, pipeline or empties features seen), but needs a hands-on look before it goes in a sales deck. (2) Hetzner's CX23 (€5.99) can't be ordered today. The next 4 GB plan costs €16.99–19.99, so hosting is about €20–24 a month, not €7. Break-even barely moves. (3) The optimistic year-3 profit looks about €3–4k too high.
- **Market size:** the best-supported figures are the README's, which match the ARBK Atlas mirror today: beverages 327, non-specialised food/drink 394, coffee/tea/spices 239, soft-drink/water producers 134 (1,094 "active"). The mirror is a third-party copy of ARBK, not official. The conclusion "hundreds, not thousands, of target firms" holds.
- All Kosovo tax facts in commercial.md hold (PwC, reviewed 2026-08-07). The plan-mix averages (€61/€69/€79) and the base and conservative scenarios recompute within rounding.

## Verdicts

All checked 2026-11-12. R = research.md, C = commercial.md, D = devops.md.

### 1. Klikont

| # | Claim | File | Source | Verdict | Note |
|---|---|---|---|---|---|
| 1 | Klikont Pro €49/month, up to 10 users, unlimited products, accounting, payroll, priority support | R, C | [klikont.com](https://klikont.com) | Confirmed | The page does not say whether €49 includes VAT |
| 2 | Falas €0, 1 user, 100 products | R, C | [klikont.com](https://klikont.com) | Confirmed | Also "basic POS, basic reports, email support" |
| 3 | Enterprise custom: API, account manager, SLA | R, C | [klikont.com](https://klikont.com) | Confirmed | Also unlimited users, multi-tenant |
| 4 | Pristina; POS with fiscal invoices, barcode, offline desktop POS that syncs; multi-warehouse, low-stock alerts; ledger, bank reconciliation; HR/payroll; roles + 2FA; six verticals | R | [klikont.com](https://klikont.com) | Confirmed | Every item found on the page |
| 5 | ATK-compliant, Albanian/English, also Albania and North Macedonia compliance | R, C | [klikont.com](https://klikont.com) | Confirmed | Vendor's own claim; no ATK certificate number shown |
| 6 | "40+ modules" | R | [klikont.com](https://klikont.com) | Partly | Vendor claims 40+, but the page lists 23 by name |
| 7 | No sign of a shop/customer ordering portal; feature table marks Klikont "?" for the shop portal and "Inventory" for purchase orders | R | [klikont.com](https://klikont.com) | Partly | Retail & Wholesale lists **"Porosi online B2B"** (online B2B orders) and wholesale/retail pricing. A "Blerjet" (Purchases) module exists. Not mentioned: delivery, drivers, empties, approval pipeline |
| 8 | Klikont "No" for orders from email/WhatsApp/voice | R | [klikont.com](https://klikont.com) | Unsupported | Not on the page, but not seeing it does not mean Klikont lacks it. Use "?" |

### 2. Kosovo market size (ARBK)

| # | Claim | File | Source | Verdict | Note |
|---|---|---|---|---|---|
| 9 | README counts: drinks wholesale 325, mixed food+drink 391, coffee 239, water/soft-drink producers 134 | README, R, C | ARBK Atlas: [4634](https://arbk.atlas-studio.eu/sq/activity/4634), [4639](https://arbk.atlas-studio.eu/sq/activity/4639), [4637](https://arbk.atlas-studio.eu/sq/activity/4637), [1107](https://arbk.atlas-studio.eu/sq/activity/1107) | Partly | Today: 4634 beverages 327 active of 811; 4639 394 of 859; 4637 coffee/tea/cocoa/spices 239 of 395; 1107 soft drinks/bottled water **production** 134 of 236. So the README matches within 1%, but the source is a third-party mirror that says it is "not connected to the Kosovo government". It does not define "active" (registration status, not proof of trading) or say whether secondary activities are counted |
| 10 | Food/drink/tobacco non-specialised wholesale: 785 registered, 364 active | R [8] | [ARBK Atlas 4639](https://arbk.atlas-studio.eu/sq/activity/4639) | Partly | Out of date: today 859 registered, 394 active (46%). The researcher took it from search text without opening the page |
| 11 | All non-specialised wholesale: 1,544 registered, 797 active | R [8] | [ARBK Atlas 4690](https://arbk.atlas-studio.eu/sq/activity/4690) | Partly | Today 1,661 registered, 828 active (50%) |
| 12 | README counts are "not the same classification" as [8] | R | same as #9–10 | **Wrong** | README's "mixed food and drink 391" is code 4639, the same page as research [8] (now 394). The two sources agree |
| 13 | "Non-specialized wholesale" 1,520 registered, 773 active, at `activity/4641` | C [2] | [ARBK Atlas 4641](https://arbk.atlas-studio.eu/activity/4641) | **Wrong** | 4641 is **textiles wholesale** (1,672 registered, 663 active). Non-specialised wholesale is 4690: 1,661 / 828 |
| 14 | The four counts add up to 1,089 active businesses | C | arithmetic; #9 | Partly | The sum is right (today 1,094). But 134 of them are producers, not distributors, and 4637 includes tea, cocoa and spices. Distributors proper (4634 + 4639) are about 721 |

### 3. Kosovo tax

| # | Claim | File | Source | Verdict | Note |
|---|---|---|---|---|---|
| 15 | Corporate income tax 10% | C | [PwC CIT](https://taxsummaries.pwc.com/kosovo/corporate/taxes-on-corporate-income) (reviewed 2026-08-07) | Confirmed | |
| 16 | Gross income up to €30k: exempt from CIT, quarterly tax on gross receipts 3% trade, 9% services, minimum €37.50 | C | same | Confirmed | Also 10% on rent. PwC says such taxpayers "have to" file. Whether they can opt into profit tax is not stated |
| 17 | Software subscriptions are "services" (9%) | C | none | Unsupported | Labelled as an assumption; plausible. Accountant to confirm |
| 18 | VAT registration required above €30k turnover in a calendar year, voluntary below | C | [PwC other taxes](https://taxsummaries.pwc.com/kosovo/corporate/other-taxes) (reviewed 2026-08-07) | Confirmed | |
| 19 | VAT standard rate 18% | C | same | Confirmed | Reduced rate 8% also confirmed |
| 20 | Personal income tax 0% to €3,000, 8% to €5,400, 10% above | C | [PwC personal income](https://taxsummaries.pwc.com/kosovo/individual/taxes-on-personal-income) (reviewed 2026-08-07) | Confirmed | |
| 21 | Pension 5% employee + 5% employer | C | [PwC other taxes](https://taxsummaries.pwc.com/kosovo/corporate/other-taxes) | Confirmed | |
| 22 | Dividend withholding unconfirmed | C | [PwC income determination](https://taxsummaries.pwc.com/kosovo/individual/income-determination) (reviewed 2026-08-07) | Partly | PwC: "Dividends received by resident and non-resident taxpayers are exempt from PIT" |
| 23 | Decision 2 options: "sole trader under 3%/9%, or an LLC at 10% corporate tax" | C | [PwC CIT](https://taxsummaries.pwc.com/kosovo/corporate/taxes-on-corporate-income) | Partly | PwC's corporate page applies the ≤€30k gross-receipts regime to companies too, so an LLC under €30k also pays 3%/9% of gross, not 10% of profit. The PwC individual pages do not describe the sole-trader regime |
| 24 | B2B tax invoices need no ATK-certified software under AI 01/2026; only consumer sales do | R, C, README | `docs/FISCAL.md` §1 (Art. 5 §3, Art. 32 §5.2); [fiscal-requirements.com](https://www.fiscal-requirements.com/news/5691) | Confirmed | Confirmed by the spec, which is fixed. The outside news summary is silent on B2B |

### 4. Costs

| # | Claim | File | Source | Verdict | Note |
|---|---|---|---|---|---|
| 25 | Hetzner shared CPU "from €5.49 to €5.99 a month, plus 20% for backups, about €7"; "price confirmed on the vendor page" | C | [Hetzner cost-optimized](https://www.hetzner.com/cloud/cost-optimized/), [Hetzner cloud](https://www.hetzner.com/cloud/), [Hetzner billing FAQ](https://docs.hetzner.com/cloud/billing/faq/) | Partly | CX23 (2 vCPU, 4 GB) is **€5.99 a month including IPv4, excluding VAT**. Backups "from €1.098" = 20% of €5.49, so €7.09 total holds. But every Cost-Optimized plan reads "currently unavailable", and Bitdoze reports the same at every check since about 26 June 2026. The €5.49 on the cloud page is the cheapest Regular Performance plan (CPX02, 1 vCPU, 1 GB, Helsinki), too small to build the image. The 4 GB Regular Performance plan (CPX22) is €16.99 in Helsinki or €19.99 in Germany; with backups that is about €20–24 |
| 26 | CX23 rose to €5.49 ex VAT (€5.99 with IPv4) on 15 June 2026; "unavailable to order at times" | D | [Bitdoze](https://www.bitdoze.com/hetzner-cloud-cost-optimized-plans/) (updated 2026-10-20); Hetzner pages as #25 | Confirmed | "At times" understates it: unavailable continuously since late June. Hetzner's price-adjustment page cited in devops.md now returns 404 (EN and DE). Price history per Bitdoze: €2.99 → €3.99 (1 Apr 2026) → €5.49 (15 Jun 2026), +€0.50 IPv4 |
| 27 | Hetzner raised prices in 2026 | C | [Bitdoze](https://www.bitdoze.com/hetzner-cloud-cost-optimized-plans/) | Confirmed | Two rises (April and June) |
| 28 | Keep Hetzner snapshots as a second layer, about €1–1.5 a month | D | [Hetzner cost-optimized](https://www.hetzner.com/cloud/cost-optimized/) | Partly | That price (€1.10 for CX23) is Hetzner **Backups** (20%). Snapshots are billed per GB. On a CPX22 the 20% is about €3.40–4 |
| 29 | Google Play US$25 one-time | C, D | [Google Play help](https://support.google.com/googleplay/android-developer/answer/6112435) | Confirmed | Personal accounts must also pass app-testing requirements before publishing (see Could not check) |
| 30 | Apple Developer Program US$99 a year | C, D | [Apple](https://developer.apple.com/programs/) | Confirmed | commercial.md had it as unconfirmed; it is confirmed |
| 31 | Windows code signing roughly US$100–400 a year | D | [Azure Artifact Signing](https://azure.microsoft.com/en-us/pricing/details/artifact-signing/) | Unsupported | No source given; Azure's page still shows prices as "$-" |
| 32 | Cloudflare R2 free 10 GB | D | [R2 pricing](https://developers.cloudflare.com/r2/pricing/) | Confirmed | 10 GB-month, 1M class A, 10M class B ops, free egress |
| 33 | Backblaze B2 free 10 GB | D | [B2 pricing](https://www.backblaze.com/cloud-storage/pricing) | Confirmed | Then $6.95/TB/month |
| 34 | UptimeRobot free: 5-minute checks, keyword monitor; also warns on SSL expiry | D | [UptimeRobot pricing](https://uptimerobot.com/pricing/) | Partly | 50 monitors, 5 min, keyword, commercial use allowed: confirmed. SSL expiry: the page contradicts itself; its comparison table says "SSL monitoring is included only in paid plans" |
| 35 | healthchecks.io has a free plan | D | [healthchecks.io pricing](https://healthchecks.io/pricing/) | Confirmed | Hobbyist $0: 20 checks, 100 log entries each |
| 36 | Brevo free SMTP 300 emails a day | D | [Brevo free SMTP](https://www.brevo.com/en/free-smtp-server/), [Brevo pricing](https://www.brevo.com/pricing/) | Could not check | Neither page showed the limit to the fetcher |
| 37 | Running costs "about €15–30 a month" (C); "about EUR 7–9 per month" (D) | C, D | #25, #28 | Partly | Holds only if CX23 can be ordered. On CPX22: server + backups about €20–24, plus domain about €1, so about €21–25 (D) and about €25–40 (C) |

### 5. Competitors

| # | Claim | File | Source | Verdict | Note |
|---|---|---|---|---|---|
| 38 | Orderlion: Starter/Professional/Enterprise, no published prices, no per-order fee, Inbox (email, WhatsApp, answering machine), white-label, offline-capable app, 500+ suppliers, 15,000+ customers | R | [Orderlion pricing](https://www.orderlion.com/en/pricing) | Confirmed | |
| 39 | Orderlion leaves invoicing to the ERP; site in EN/FR/DE/IT; Vienna hub | R | [Orderlion FAQ](https://www.orderlion.com/en/faq) | Confirmed | Hubs: Vienna, Paris, Berlin, Barcelona, London |
| 40 | Choco about $20–25 per customer account per month | R | [Choco pricing](https://choco.com/us/pricing) | Unsupported | Correctly labelled UNCONFIRMED. Official: "a monthly fee depending on your usage… talk to our sales team" |
| 41 | Choco markets: DE, US, FR, ES, AT, BE, UK | R | [Choco pricing](https://choco.com/us/pricing) | Partly | Region selector shows DE, ES, FR, US, UK; Austria and Belgium not seen. Free buyer app not stated on that page |
| 42 | Pepperi about $48–128 per user (SoftwareSuggest), about $49 (ITQlick), about $70 (SaaSRat), "$500 per feature" (Capterra) | R | [Capterra](https://www.capterra.com/p/146870/Pepperi/), [ITQlick](https://www.itqlick.com/pepperi/pricing), [SoftwareSuggest](https://www.softwaresuggest.com/pepperi/pricing) via search | Unsupported | No official price exists (pricing URL 404). Aggregators conflict, as the file says; correctly labelled UNCONFIRMED |
| 43 | Pepperi is an Advantive company | R | [MDM](https://www.mdm.com/news/technology/ecommerce/mfg-distribution-software-provider-advantive-acquires-pepperi/) | Confirmed | Acquired 23 July 2024 |
| 44 | Ordermentum from A$108 per user per month (Capterra/GetApp); no official price; AU/NZ | R | [Ordermentum pricing](https://www.ordermentum.com/pricing) | **Wrong** | Official page: suppliers pay by **number of customers**, not per user. Small (15–150 customers) $200/month + $399 setup; Medium (151–700) $1,050/month + $2,000 setup; Enterprise custom; "approximate", $200 minimum. Only Australia is mentioned |
| 45 | Repsly from $89 per user, or $20–50 | R | [Repsly pricing](https://www.repsly.com/pricing) | Unsupported | No price on the vendor page; plans Core/Grow/Scale/Flex; 12-month minimum, paid annually up front. Capterra blocked the fetch (403) |
| 46 | Odoo Kosovo fiscal module: needs Odoo 19 Enterprise, "certified per AI 01/2026", price not shown | R | [Odoo Apps](https://apps.odoo.com/apps/modules/19.0/l10n_xk_fiscalization) | Partly | Price **is** shown: €4,860 (author TechPro SHPK), on top of Odoo Enterprise. "Certified" is the vendor's headline; no certifying body named |

### 6. Other market figures

| # | Claim | File | Source | Verdict | Note |
|---|---|---|---|---|---|
| 47 | Albania: 119,870 active enterprises in 2024 (INSTAT) | R | [Alfapress](https://alfapress.al/english/ekonomi/instat-119870-ndermarrje-aktive-ne-2024-shitjet-neto-u-rriten-me-45--i187421) | Confirmed | A press report of INSTAT, not INSTAT itself |
| 48 | Trade is about 34.8% of active enterprises (ALTAX) | R | [ALTAX](https://altax.al/en/?p=26038) | Confirmed | ALTAX's base is 127,634 "operating businesses", not INSTAT's 119,870; don't multiply one by the other |
| 49 | Kosovo: about 11,000 new businesses Jan–Oct | R | [Telegrafi](https://telegrafi.com/cka-fshihet-pas-bumit-te-bizneseve-te-reja-qe-trumbeton-qeveria/) | Could not check | Not opened; not load-bearing |

### 7. Commercial arithmetic (recomputed)

| # | Claim | File | Source | Verdict | Note |
|---|---|---|---|---|---|
| 50 | List averages: 80/18/2 → €61, 70/25/5 → €69, 60/30/10 → €79; share of 1,089 = 1.1% / 3.2% / 6.9%; 30% of 1,089 ≈ 330 | C | recomputed with €49/€99/€199 | Confirmed | €61.00, €69.00, €79.00; 1.10%, 3.21%, 6.89% |
| 51 | Net of prepay: €58 / €65.5 / €73.5 ("5% prepay discount effect") | C | recomputed | Partly | 5% gives €57.95 and €65.55, but €75.05 for optimistic, not €73.5 (which implies 7%). The optimistic case is understated by about 2% |
| 52 | Revenue by year and 36-month totals; run-rate at month 36 | C | recomputed: average clients × net average × 12 + setup × adds × 70% | Confirmed | Base 3.56k / 11.7k / 22.5k (file 3.6 / 11.8 / 22.7; total about €38k). Conservative 1.15k / 4.0k / 7.2k (file 1.2 / 4.2 / 7.3; total €12.4k vs €12.7k). Optimistic 7.7k / 26.1k / 53.4k (file 7.8 / 26.4 / 53.9). All within 5%. Run-rates: 12×58 = €696, 35×65.5 = €2,293, 75×73.5 = €5,513 |
| 53 | Profit: base 1.2k / 8.9k / 18.2k (cumulative about €28k); conservative −0.9k / 2.1k / 4.5k (about €5.7k); payback on time (base about month 30, optimistic about month 14, conservative €2.5/h) | C | recomputed: revenue − fixed (€2.0k / €1.6k / €1.9k) − €1.5 × client-months − 9% of gross | Confirmed | Base 1.20k / 8.89k / 18.26k; conservative −0.94k / 2.12k / 4.56k. With the €37.50 quarterly minimum (€150 a year), conservative year 1 is about −€0.98k. Payback figures reproduce |
| 54 | Optimistic profit: year 3 about €40k, 36-month about €67k | C | recomputed | Partly | Could not reproduce. Assume VAT from about month 7 of year 3, when turnover passes €30k, then 15.25% of the VAT-inclusive revenue after that (about €3.7k). Subtract €2.5k fixed, €1.0k per-client costs, €6k helper and 10% CIT on the profit (once over €30k): year 3 comes to about **€36–37k** and the cumulative to about **€63–64k**. The file seems to leave out the CIT or part of the VAT |
| 55 | "€69 becomes about €58.5" after VAT; VAT cuts revenue "about 15%" / "about a sixth" | C | 69 / 1.18 | Confirmed | €58.47; 18/118 = 15.25% (closer to a seventh than a sixth) |

Verdict count, rows 1–55: Confirmed 28 (1–5, 15, 16, 18–21, 24, 26, 27, 29, 30, 32, 33, 35, 38, 39, 43, 47, 48, 50, 52, 53, 55); Partly 16 (6, 7, 9–11, 14, 22, 23, 25, 28, 34, 37, 41, 46, 51, 54); Unsupported 6 (8, 17, 31, 40, 42, 45); Wrong 3 (12, 13, 44); Could not check 2 (36, 49).

## Corrections

1. **research.md, Klikont (Summary, "How each one works", feature table):** replace "I found no sign of a shop portal" with: "Klikont lists 'Porosi online B2B' (online B2B orders) and wholesale/retail pricing for retail and wholesale firms, and a Purchases (Blerjet) module. Its page does not mention drivers, delivery, an approval pipeline or empties." In the feature table, set Klikont's "Shop ordering portal" to "B2B online orders (scope unknown)" and "Purchase orders" to "Yes (Blerjet)". Set "Orders from email/WhatsApp/voice" from "No" to "?". Change "Gap for Magazin" on the shop-portal row from "Ahead" to "Ahead of international tools; unproven against Klikont". "40+ modules" → "vendor claims 40+ modules (23 listed)".
2. **research.md, market table:** update [8] to today's mirror figures: 4639 859 registered / 394 active; 4690 1,661 / 828. Replace "not the same classification" with: "The README's counts match the ARBK Atlas mirror on 2026-11-12: 4634 beverages 327, 4639 non-specialised food/drink/tobacco 394, 4637 coffee/tea/cocoa/spices 239, 1107 soft-drink/water producers 134." Keep the caveat that the mirror is third-party and does not define "active".
3. **commercial.md, market size and source [2]:** `activity/4641` is textiles wholesale. Use [4690](https://arbk.atlas-studio.eu/sq/activity/4690) (1,661 registered, 828 active) if non-specialised wholesale is meant, or drop the sentence. The README's counts are not "unconfirmed against a different category": the same mirror confirms them (#9). Note that 134 of the 1,089 are producers; distributors proper (4634 + 4639) are about 721.
4. **research.md, Ordermentum:** replace "from A$108 per user per month… no official price" with: "Official: suppliers pay by number of customers: about $200/month + $399 setup (15–150 customers), about $1,050/month + $2,000 setup (151–700), Enterprise custom ([ordermentum.com/pricing](https://www.ordermentum.com/pricing), 2026-11-12). Australia only."
5. **research.md, Odoo:** "price not shown" → "module €4,860 (TechPro SHPK), plus Odoo 19 Enterprise; 'certified' is the vendor's claim."
6. **research.md, Repsly and Choco:** add "no price on the vendor page; Repsly needs a 12-month minimum, paid annually up front." Choco: official markets shown are DE, ES, FR, US, UK; usage-based fee through sales.
7. **commercial.md, server row and devops.md, item 4 / go-live step 2:** "CX23 costs €5.99 a month including IPv4, excluding VAT, with backups €1.10 (20% of €5.49), about €7.10. But Cost-Optimized plans can't be ordered (since about late June 2026, still on 2026-11-12). The orderable 4 GB plan is CPX22 at €16.99 (Helsinki) or €19.99 (Germany), about €20–24 with backups." Update the totals: devops "EUR 7–9 per month" → "EUR 7–9 if CX23 can be ordered, otherwise about EUR 21–25"; commercial "€15–30 a month" → "about €15–40". Replace the dead Hetzner price-adjustment link with [hetzner.com/cloud/cost-optimized](https://www.hetzner.com/cloud/cost-optimized/).
8. **devops.md, monitoring and backups:** "Hetzner snapshots about EUR 1–1.5" → "Hetzner Backups (20% of the server price, about €1.10 on CX23, about €3.40–4 on CPX22)". UptimeRobot's free SSL-expiry warning is not confirmed: the vendor's own table says SSL monitoring is paid only.
9. **commercial.md, costs:** Apple US$99 a year is confirmed ([developer.apple.com/programs](https://developer.apple.com/programs/)); remove "unconfirmed". **devops.md:** Windows signing "roughly USD 100–400 per year" has no source; mark it unconfirmed.
10. **commercial.md, taxes:** "Dividend withholding is unconfirmed" → "PwC: dividends received by individuals are exempt from personal income tax ([source](https://taxsummaries.pwc.com/kosovo/individual/income-determination), reviewed 2026-08-07)." Decision 2: PwC applies the 3%/9% gross-receipts regime to companies under €30k too, so the choice is not "sole trader at 3%/9% versus LLC at 10%". Both forms likely pay gross-receipts tax under €30k, and the accountant should say which form fits.
11. **commercial.md, net averages and optimistic profit:** the optimistic net average at the stated 5% effect is about €75, not €73.5 (or state 7%). The optimistic year-3 profit recomputes to about €36–37k (cumulative about €63–64k), not €40k/€67k, once VAT from about month 7 and 10% CIT on profit are applied. "About a sixth" → "about 15%".

## Could not check

- **Official ARBK counts by activity**: ARBK's own open-data section was not reached. All counts come from ARBK Atlas, a third-party mirror that says it is not connected to the government. It does not define "active" or say whether counts use only the main activity.
- Whether small taxpayers under €30k can opt out of the gross-receipts regime, and the sole-trader (personal income tax law) version of it: PwC does not say. Accountant question.
- Brevo free-plan sending limit (300 a day): the vendor pages did not show it to the fetcher.
- Google Play's testing requirement for new personal developer accounts (number of testers and days): Google's fee page links to a separate article I did not open. It can delay the first Android release beyond devops.md's 3–4 hours. Organisation accounts may need a D-U-N-S number (not confirmed).
- Whether Hetzner's Regular Performance plans (CPX02, CPX22) can be ordered today: the page reads "currently unavailable" for every plan in my fetch. Check in the Hetzner Console on the day.
- Repsly, Pepperi and Ordermentum aggregator pages on Capterra returned 403; the vendor pages were used instead.
- What Klikont's "Porosi online B2B" actually does (a portal for the customer, or orders keyed in by staff): only a hands-on trial or demo can tell.
- Telegrafi's 11,000 new businesses; domain, accountant, lawyer and company-registration costs (labelled assumptions in commercial.md).
- Hetzner Storage Box price (devops.md says "not checked").

## Decisions needed

None. The wrong claims change figures but leave every recommendation with support. Positioning against Klikont as the distributor's pipeline (research decision 1, option b) still stands: drivers, delivery, approvals and empties are not on Klikont's page. But the "shop portal" advantage needs a hands-on check of Klikont's B2B ordering before it is used in a sales pitch.

## Handoff

The product manager can rely on:
- Klikont Pro €49/month for up to 10 users, with POS, accounting, payroll, ATK compliance, Albanian/English, Pristina-based (rows 1–5).
- Every Kosovo tax figure in commercial.md: 10% CIT, 3%/9% gross-receipts regime under €30k with the €37.50 minimum, VAT registration above €30k, VAT 18%/8%, PIT 0/8/10, pension 5+5, dividends exempt from PIT (rows 15–22).
- The B2B rule: tax invoices need no ATK-certified software (FISCAL.md).
- Google Play US$25 one-off, Apple US$99 a year, R2 and B2 10 GB free, UptimeRobot free (50 monitors, 5 min, keyword), healthchecks.io free (20 checks).
- Orderlion's model and the absence of public prices at Orderlion, Choco, Pepperi and Repsly.
- The base and conservative revenue and profit scenarios (within 5%) and the plan-mix averages €61/€69/€79.
- Market size: about 1,094 "active" registrations across the four codes, about 721 of them wholesale distributors (4634 + 4639); "hundreds, not thousands" of target firms.

Use with the corrections above: hosting cost (about €20–24 if CX23 stays unavailable), the optimistic profit (about €36–37k in year 3), Ordermentum's price model, and the shop-portal comparison with Klikont.
Do not use: commercial.md's "1,520 / 773 non-specialised wholesale" figure (wrong code), and any Pepperi, Repsly or Choco per-user price in a sales deck.
