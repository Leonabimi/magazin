# Research: market, buyers and competitors for Magazin

Date: 2026-11-12. Files read: `docs/features/client-readiness-roadmap/README.md`, the section list of `docs/APP-GUIDE.md` (screens per role; I did not read each screen's text, so feature cells below come from section titles and the README's feature list). I did not re-read `ARCHITECTURE.md`, `FISCAL.md` or the domain skill beyond what the README states.

Limits of this run: I had web search and page fetch only, with a small budget. Many prices are not public; where I only have third-party aggregators I say so. Anything marked **UNCONFIRMED** must not go into a sales deck.

## Summary

- The local rival that matters is **Klikont** (Pristina; POS + inventory + accounting + payroll, 40+ modules, ATK-compliant, Albanian/English, also Albania and North Macedonia). Its **Pro plan is €49/month for up to 10 users** [1], the same price as Magazin's Start plan. It is a general business suite and POS-first, not a distributor ordering portal, and I found no sign of a shop portal or driver flow on its page [1] (not proven absent).
- The international order-taking tools (Orderlion, Choco, Ordermentum, Pepperi, Repsly) are far more expensive per seat or hide prices, have no Kosovo fiscal or Albanian language, and no local support. Orderlion/Choco are EU-focused [2][5].
- Magazin's edge is the combination: shop portal + staff pipeline + driver cash + empties + Kosovo VAT/invoices in Albanian, with shops free. The gaps most likely to block a sale are accountant export, data import for shops, and local support/hosting reliability, not features.
- Kosovo market size could not be confirmed from an official source in this run; the README's ARBK counts (325/391/239/134) are not re-verified. Registry-mirror data suggests the real "active" food and drink wholesale pool is a few hundred firms [8]. Treat the market as hundreds, not thousands, of target firms.

## Platforms

| # | Name | Market | Link | Checked |
|---|---|---|---|---|
| 1 | Klikont | Kosovo, Albania, N. Macedonia | https://klikont.com | 2026-11-12 |
| 2 | Orderlion | Austria, Germany, France, Spain, UK (Vienna hub) | https://www.orderlion.com/en/pricing | 2026-11-12 |
| 3 | Choco | Germany, US, France, Spain, Austria, Belgium, UK | https://choco.com | 2026-11-12 (via third parties) |
| 4 | Pepperi | International (Advantive company) | https://www.pepperi.com | 2026-11-12 (via third parties) |
| 5 | Ordermentum | Australia, NZ | https://www.capterra.com/p/181618/Ordermentum/ | 2026-11-12 (aggregator only) |
| 6 | Repsly | International, field-sales/merchandising | https://www.capterra.com/p/212159/Repsly/pricing/ | 2026-11-12 (aggregator only) |
| 7 | Odoo with Kosovo fiscal module | Kosovo (via Odoo partners) | https://apps.odoo.com/apps/modules/19.0/l10n_xk_fiscalization | 2026-11-12 |
| 8 | Pantheon / Minimax / SAP B1 resellers, Financa 5, SPINP | Balkans | not found | not confirmed |

Not found at all: Financa 5 (search returned nothing under that name), Rekki (nothing returned). Minimax: no result. Pantheon: only a Dutch/Belgian listing with "contact vendor" [4]. SPINP is a Kosovo custom ERP builder with no price shown [9].

## How each one works

**Klikont** [1]. One platform for Kosovo companies: POS with automatic fiscal invoices, barcode, offline desktop POS that syncs later; multi-warehouse inventory with low-stock alerts; general ledger, bank reconciliation; HR and payroll; Albanian and English; roles with 2FA. Verticals: restaurants/cafes, hotels, retail and wholesale, clinics, construction, fuel. Plans in EUR: Falas €0 (1 user, 100 products); **Pro €49/month, up to 10 users**, unlimited products, accounting, payroll, priority support; Enterprise custom (API, account manager, SLA). Says it covers ATK rules, and Albania and North Macedonia compliance. Not seen on the page: a customer ordering portal, driver delivery/cash flow, empties. (Absence on a marketing page is not proof.)

**Orderlion** [2][3]. Supplier gives shops a web shop and ordering app (offline-capable per the plan page); Starter, Professional, Enterprise; no prices published, "contact sales"; tiered by users and features, no per-order fee. Add-ons: Sales Pro rep app, Inbox (orders from email, WhatsApp, answering machines), white-label app. Claims 500+ suppliers and 15,000+ customers in Europe. The ERP stays the system of record for invoices, so there is no invoicing of its own. Languages on site: EN, FR, DE, IT. No Albanian, no Kosovo fiscal.

**Choco** [5]. Restaurants order from suppliers in a free app; suppliers pay a subscription. No official price; one aggregator guesses about $20-25 per customer account per month (**UNCONFIRMED**). Strong in Western Europe; Berlin HQ.

**Pepperi** [4][6]. Sales-rep and B2B portal with offline order taking, van sales and DSD. Prices conflict across aggregators: about $48-$128 per user per month (SoftwareSuggest), about $49 (ITQlick), about $70 per user billed annually (SaaSRat), also a "$500 per feature" listing (Capterra). **UNCONFIRMED.** Invoicing and payments come via add-ons.

**Ordermentum** [7]. Wholesale ordering for hospitality; Capterra and GetApp list from A$108 per user per month; no official price (**UNCONFIRMED**). Australia/NZ only.

**Repsly** [10]. Field-sales visits and merchandising; one aggregator says from $89 per user/month, another estimates $20-50 (**conflicting, UNCONFIRMED**). Mainly execution tracking, often paired with a separate order system; users report offline problems.

**Odoo + Kosovo fiscal module** [11]. A certified-per-AI 01/2026 fiscal software add-on, needs Odoo 19 Enterprise; price not shown. Reachable through Kosovo Odoo partners; needs a consultant to set up. It is the general-ERP route for a firm that wants a customised system.

## Patterns

1. **Everyone prices per user or per feature; shops/customers are free.** Choco and Orderlion make the buyer side free. Magazin's "shops free" matches the pattern. Orderlion is the closest to Magazin's model.
2. **Local tools are cheap and bundled.** Klikont €49 for 10 users includes accounting and payroll [1]. A Magazin buyer will compare against that number, which supports Leon's price-sensitivity note.
3. **International tools do not do Kosovo.** None of the order tools I found mention ATK, Albanian or a Kosovo office. Orderlion even leaves invoicing to the customer's ERP [3].
4. **Offline for reps/drivers is common in the paid tools** (Pepperi, Klikont POS, Orderlion app) but reviewers complain about it where it exists (Repsly) [10]. Magazin has an offline outbox; the README notes one bug there (storage errors swallowed).
5. **Orders from email/WhatsApp/voice is a growing add-on** (Orderlion Inbox [2]); Magazin's roadmap item 10 targets exactly this, which few local tools offer.
6. **Prices are hidden for mid/enterprise.** A public flat price (€49/99/199) is itself a differentiator against the quote-only players.

## Buyer segments (sizes)

I could not open the official counts. Evidence found:

| Segment | Figure | Source | Status |
|---|---|---|---|
| Kosovo, food/drink/tobacco non-specialised wholesale | 785 registered, 364 active (46%), undated | [8] | Third-party mirror of ARBK data; undated |
| Kosovo, all non-specialised wholesale | 1,544 registered, 797 active | [8] | same caveat |
| Kosovo, drinks wholesale 325 / mixed food+drink 391 / coffee 239 / water+soft drinks 134 | README leads | README | **Not re-checked**; plausible next to [8] but not the same classification |
| Kosovo new registrations | about 11,000 new businesses Jan-Oct (year not confirmed) | [12] | Flow, not stock |
| Albania, active enterprises | 119,870 in 2024 (INSTAT) | [13] | Confirmed; wholesale not separated |
| Albania, trade share | about 34.8% of active enterprises (all trade, retail+wholesale), via ALTAX | [13] | Third-party, retail included |
| North Macedonia, Montenegro | not found | | **UNCONFIRMED** |
| Diaspora wholesalers DE/AT/IT/CH | not found | | **UNCONFIRMED** |

Reading: the Kosovo target pool for drinks and mixed distributors is in the low hundreds of active firms; a realistic first-two-years goal is tens of clients, not hundreds. Albania is about 10x bigger by firm count but needs its own fiscal rules (not in this spec).

## Feature comparison

Magazin column is from APP-GUIDE section titles. Competitor cells are what the sources above show; "?" means not seen. Gap marking is my judgment.

| Feature | Magazin | Klikont [1] | Orderlion [2] | Choco [5] | Pepperi [4] | Odoo+XK [11] | Gap for Magazin |
|---|---|---|---|---|---|---|---|
| Shop ordering portal | Yes | ? | Yes | Yes | Yes | Add-on | Ahead |
| Staff order pipeline (approve, pick, deliver) | Yes, 4 roles | ? | Via ERP | ? | Partial | Yes (custom) | Ahead |
| Driver app with cash count | Yes | ? | No | No | Van sales | Custom | Ahead |
| Empties (crates, kegs) | Yes | ? | ? | ? | ? | Custom | Ahead (niche) |
| Kosovo VAT 18/8/0, tax invoices, credit notes | Yes | Yes | No | No | No | Yes | Even with Klikont |
| ATK fiscal receipts (consumer sales) | per FISCAL.md | Yes (POS) | No | No | No | Yes, certified | Not needed for B2B under AI 01/2026 per README; **confirm with FISCAL.md** |
| Albanian UI | Yes | Yes | No | No | ? | Via translation | Even with Klikont |
| Offline for drivers/reps | Yes (outbox) | POS offline | Yes | ? | Yes | ? | Even, fix outbox bug |
| Accounting / general ledger | No (VAT books only) | Yes | No | No | No | Yes | **Must-have gap** only if buyer has no separate accountant; **accountant export (roadmap 13) is the must-have** |
| Payroll/HR | No | Yes | No | No | No | Yes | Nice-to-have (out of scope) |
| Data import (products yes, shops no) | Partial | ? | ? | ? | ? | Yes | **Must-have gap**: shop import |
| Full data export | Built, unmerged (PR #88) | ? | ? | ? | ? | Yes | Must-have; merge #88 |
| Prices per shop, promotions | Yes | ? | Yes | ? | Yes | Yes | Even |
| Van sales | Yes (behind flag) | ? | Sales Pro | No | Yes | Custom | Turn the flag on for a pilot |
| Sales rep visits, GPS, targets | No (roadmap 5) | ? | Sales Pro | No | Yes | CRM | Nice-to-have for wave 1 |
| Lot/expiry FEFO | No (roadmap 6) | ? | ? | ? | ? | Yes | Must-have for dairy/fresh later; nice for drinks |
| Purchase orders / reorder | No (roadmap 7) | Inventory | No | No | No | Yes | Nice-to-have |
| Multi-warehouse | No (roadmap 11) | Yes | Enterprise | ? | ? | Yes | Nice-to-have; blocker for larger distributors |
| Orders from email/WhatsApp/voice | Phase 1 only | No | Inbox add-on | ? | ? | No | Possible differentiator |
| Online payment | No (roadmap 9) | ? | ? | ? | Add-on | Yes | Nice-to-have |
| Public flat price | Yes | Yes | No | No | No | No | Ahead vs international |

## What buyers expect before switching

Nothing here is from interviews; it comes from the competitor offers above and the README. **Validate in the first 5 prospect meetings.**

1. **Tax correctness**: Kosovo tax invoice and VAT book that the accountant accepts. Klikont advertises ATK compliance [1], so Magazin must show it too. (Fiscal rules are fixed in `docs/FISCAL.md`.)
2. **Albanian everywhere**, including invoices and the shop portal.
3. **Driver phones that survive bad signal** (offline).
4. **Accountant export** (roadmap 13), since many firms keep books outside the tool.
5. **Import of existing products and shops** so day one is not typing. Shops import is missing today (README).
6. **Reachable support in person or by phone/WhatsApp**: the README's Pro plan promises on-site training; nobody was found in this run to back that up. Ops: the server is currently a laptop behind a tunnel, which a paying distributor will not accept. This is the biggest practical blocker and belongs in devops.md.
7. **Price near the local norm**: €10-49 per month (Leon's note) and Klikont Pro €49 [1]. Magazin's €49 for 10 staff is at the top of local pricing but includes the shop portal.
8. **Trust in data**: export and 30-day deletion are in unmerged PR #88.

## Ideas for Magazin

- Position against Klikont as "the distributor's order pipeline" not "another POS": shop portal, pipeline and driver cash are what a general suite lacks. Offer to work alongside it (accountant export) instead of replacing it.
- Make accountant export and shop import the next two items before wave-1 sales.
- Pilot van sales with one willing client now; it is built but flagged.
- Bring forward AI order reading from WhatsApp/voice (roadmap 10): common in Kosovo wholesale habits (**habit UNCONFIRMED**), and only Orderlion sells it [2].
- Publish prices; competitors hide theirs.
- For Albania later: it needs its own fiscalisation (a separate Albanian scheme exists [14]); not in the spec.

Conflicts with the spec or earlier notes: none found. Leon's price note (€10-49 local) is consistent with Klikont's €49 [1]. Shop tiers and credit limits not proposed.

## Sources

1. Klikont site (plans, features, countries): https://klikont.com (checked 2026-11-12)
2. Orderlion pricing page: https://www.orderlion.com/en/pricing (2026-11-12)
3. Orderlion FAQ: https://www.orderlion.com/en/faq (2026-11-12)
4. Pepperi on Capterra and aggregators: https://www.capterra.com/p/146870/Pepperi/ ; https://www.softwaresuggest.com/pepperi/pricing ; https://www.itqlick.com/pepperi/pricing ; https://saasrat.com/products/pepperi (2026-11-12); Pantheon listing: https://capterra.com/p/200135/Oculus/
5. Choco summaries: https://vizologi.com/business-strategy-canvas/choco-business-model-canvas/ ; https://www.capterra.ca/software/1029995/choco (2026-11-12, third-party)
6. Pepperi official site: https://www.pepperi.com/de/aussendienst (2026-11-12)
7. Ordermentum on Capterra: https://www.capterra.com/p/181618/Ordermentum/ (2026-11-12)
8. ARBK data mirror, wholesale activities (undated): https://arbk.atlas-studio.eu/sq/activity/4639 ; https://arbk.atlas-studio.eu/sq/activity/4690 (2026-11-12). I did not open these pages myself; figures come from search result text.
9. SPINP: https://spinp.tech/?p=1970 (2026-11-12)
10. Repsly: https://www.capterra.com/p/212159/Repsly/pricing/ ; https://www.itqlick.com/repsly/pricing ; https://paylinedata.com/blog/field-sales-app-comparison/ (2026-11-12)
11. Odoo Kosovo fiscalization app: https://apps.odoo.com/apps/modules/19.0/l10n_xk_fiscalization ; fiscal rules overview: https://www.fiscal-requirements.com/news/5691 (2026-11-12)
12. Telegrafi, new businesses: https://telegrafi.com/cka-fshihet-pas-bumit-te-bizneseve-te-reja-qe-trumbeton-qeveria/ (2026-11-12, snippet only)
13. INSTAT Albania 2024: https://alfapress.al/english/ekonomi/instat-119870-ndermarrje-aktive-ne-2024-shitjet-neto-u-rriten-me-45--i187421 ; https://altax.al/en/?p=26038 (2026-11-12)
14. Albanian fiscalisation app example: https://logic.al/en (2026-11-12)
15. Economic Chamber of Kosovo bulletin Jan-Sep 2025 (could not read, PDF binary): https://www.oek-kcc.org/wp-content/uploads/2025/12/Buletini-Ekonomik-Janar-Shtator-i-Vitit-2025.pdf

## Decisions needed

1. **How to position against Klikont.** Options: (a) compete head-on on price; (b) position as distributor-specific and complementary to accounting tools; (c) drop Start below €49. Recommend (b): Klikont bundles accounting and payroll for the same €49 [1], so winning on price alone is unlikely; Magazin wins on the shop portal and pipeline.
2. **Which gaps to close before the first paid client.** Options: accountant export + shop import + merging PR #88 only; or add multi-warehouse and FEFO. Recommend the first, they are cheap and what a buyer asks on day one; FEFO and multi-warehouse wait for dairy/larger firms.
3. **Run a short field check of 5-10 distributors** (what they use now, what they pay) before building anything beyond item 2. Recommend yes, because no competitor-usage data exists in this research.

## Assumptions

- Klikont's pricing page reflects current prices; I read it once on 2026-11-12.
- Aggregator prices are rough and shown only as ranges with the UNCONFIRMED label.
- The README's ARBK counts are kept as leads; my own counts [8] use a different classification and no date.
- "Competitor lacks X" means "not seen on the pages I read."
- I assumed B2B invoices need no ATK device per the README (AI 01/2026); I did not re-verify the law.

## Handoff

For the verifier: check [1] first (it is the load-bearing price), then the [8] figures (second-hand through search text), the INSTAT numbers [13], and the aggregator prices [4][5][7][10], which I could not trace to vendors. Check I did not overstate gaps in the feature table for Klikont (no portal seen).
For the product manager: the must-haves from this file are accountant export, shop import, full export (PR #88), and a reliable host with real support. Competitor data for Montenegro, North Macedonia and the diaspora is missing; Financa 5, Rekki, Minimax were not found.
