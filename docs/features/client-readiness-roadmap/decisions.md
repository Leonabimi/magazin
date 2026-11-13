# Decisions: client readiness, market, profit and roadmap

Made by the /team run; each waits for Leon's review.

The numbers follow `requirements.md`'s "Decisions needed" (D1–D14), so each one reads beside its item. Nothing in this run is built: each decision sets how the roadmap item will be designed or done later. Items Leon does himself (company, lawyer, server, sales) are recommendations he carries out; a run can't sign up, pay or register anything.

## D1. Who may deliver an order? (R5, security.md SEC6)

- Options: A) only the assigned driver, the Owner, or a login with `log.assign`; anyone else gets `403 NOT_YOUR_DELIVERY`; B) any driver may deliver, and the order moves to them first ("taken over from A"); C) keep today's behaviour.
- Chosen: A. Leon already decided this: only the Owner changes a delivery's driver (driver zones, PR #85, 2026-10-20), written in `docs/APP-GUIDE.md:332` and `:568` ("they can't take or pass on a delivery"). Today's `POST /orders/:id/deliver` (`backend/src/routes/orders.ts:500`) checks only `log.view`, so it goes against that decision; A brings the code back in line. An order with no driver may still be delivered by any `log.view` login, which then becomes its driver (R5-BR2), so the delivery record and the cash count agree.
- Undo: drop the driver check in the route; no data changes.
- Confidence: high
- Review: pending

## D2. A limit on cash typed at the door (R5, SEC6 fix 3)

- Options: A) refuse cash above what is due (`422 CASH_ABOVE_DUE`) unless the app sends `allowCredit: true` after the warning it already shows; B) a fixed ceiling, such as due + €500; C) both.
- Chosen: A, by rule 1 (fits the repo): the driver's screen already warns "{amount} more than due — goes to the shop's credit" (`src/prototype/screens/order-detail.tsx:534`), so the flag only makes that warning a required step. A fixed ceiling (B) could block a real case, a shop paying old invoices in cash.
- Undo: stop requiring the flag; nothing stored changes.
- Confidence: medium
- Review: pending

## D3. Merge the built branches, and in which order (R1–R4, security.md D2, devops.md decision 3)

- Options: A) merge `fix/phase-b` (PR #88) now with the SEC9 fix carried over from `test/e2e-full-flow`, then `feat/plan-limits` (#90), `feat/remove-tiers` (#94), `test/e2e-full-flow` (#95), then build R5; B) merge `fix/phase-b` as it is and fix SEC9 later; C) wait.
- Chosen: A, by rule 1: the branches are Leon's approved, finished work; #88 fixes the only high finding (SEC1, sign-in flood) and five medium ones still on `main`; without SEC9 the 30-day deletion silently never runs for some workspaces. The order puts the security fixes first and #95, which clashes with #94, last. Leon merges each PR himself (runs never merge); the full CI gate must pass on `main` after each one.
- Undo: each merge is one revert on `main`.
- Confidence: high
- Review: pending

## D4 ⚠ First clients: free pilot or paid from day one? (R19, commercial.md decision 4)

- Options: A) 1–2 free pilots of 60 days with a written end date, then the normal price; B) paid from day one, setup free with a year paid ahead.
- Chosen: A, by rule 2 (easy to undo): a pilot can start once Phase 0 and the server are done, before the company and the lawyer, and a pilot that goes well turns into a paying client; a client who paid and left is harder to win back. The end date in the pilot letter keeps it from becoming free forever.
- Undo: skip R19 and send the normal price; no code depends on it.
- Confidence: low (a sales choice; no interview data yet)
- Review: pending

## D5. How to position against Klikont (research.md decision 1)

- Options: A) compete on price; B) "the distributor's order pipeline": shop portal, approvals, drivers, door cash, empties, working next to the client's accounting tool; C) lower Start below €49.
- Chosen: B, by rule 1: C goes against Leon's prices (2026-10-23), and A is the same fight. Klikont gives accounting and payroll for the same €49 (verification.md row on Klikont), so Magazin wins on what Klikont's page doesn't show: drivers, deliveries, approvals and empties. Klikont does list "Porosi online B2B", so no sales text may claim "only Magazin has a shop portal" until Leon's hands-on look (R18) checks it.
- Undo: change the sales material (R40); no code depends on it.
- Confidence: medium
- Review: pending

## D6. Which market gaps to close before the first paying client (R12, R20, research.md decision 2)

- Options: A) shop import (R12) before; the accountant export (R20) in the first 3 months, shaped by the pilot's accountant; B) both before; C) also FEFO and multi-warehouse before.
- Chosen: A, by rule 3 (smaller): shop import follows the existing product import and is needed on day one; the accountant export depends on what the accountant's software reads, which nobody knows yet, and the VAT books CSV covers the legal minimum until then. FEFO and multi-warehouse wait for dairy and larger firms.
- Undo: move R20 into Phase 1; nothing is lost.
- Confidence: medium
- Review: pending

## D7. A field check of 5–10 distributors before Phases 2–3 (R18, research.md decision 3)

- Options: A) yes, during Phase 1; B) no, build the approved feature list in its order.
- Chosen: A, by rule 3: there is no interview data at all (research.md), and a week of visits or calls sets the order of about 20 items in Phases 2–3. It doesn't replace the approved list (2026-10-10); it orders it.
- Undo: follow the approved list's order.
- Confidence: high
- Review: pending

## D8 ⚠ Plan prices written with or without VAT (R13, commercial.md decision 1)

- Options: A) VAT included, register for VAT at €30k; B) prices are without VAT from day one ("€49 + VAT"); while Leon isn't VAT-registered, no VAT is added; C) stay under €30k as long as possible.
- Chosen: B for the contract and price-page wording, by rule 2 (easy to undo): today nothing changes (Leon isn't VAT-registered, so the client pays €49 either way), but contracts written "VAT included" would cost Leon about 15% of every price once turnover passes €30k, and distributors get the VAT back, so B costs them nothing. The amounts stay Leon's (€49 / €99 / €199). The billing code change (R13) waits for the accountant (R14).
- Undo: write "VAT included" instead; before the first contract this costs nothing.
- Confidence: low (a money and contract question for Leon and the accountant)
- Review: pending

## D9 ⚠ Company form (R14, commercial.md decision 2) — Blocked, needs Leon

- Options: A) individual business (biznes individual); B) limited company (SH.P.K.).
- Chosen: none. Registering Leon's company is outside the repo (a hard limit), and it's a legal and personal choice. Recommendation for Leon to take to an accountant: lean to B, because it keeps Leon's own money apart if a client's data case goes wrong, and companies trust it more in a contract. Tax is not the reason to choose: under €30k a year both most likely pay the same 3% / 9% of gross receipts (verification.md, PwC).
- Undo: not applicable.
- Confidence: low
- Review: pending

## D10. What to spend before launch (commercial.md decision 3, devops.md decisions 4 and 5)

- Options: A) only the lawyer (one-off), the domain and the server; web app only; Android in Phase 2 (R24), iPhone and signed desktop apps when clients ask (R38); B) also Google Play, Apple and Windows signing now.
- Chosen: A, by rule 3 (smaller) and rule 5 (free first): the web app works on every phone and computer; the lawyer-read contract blocks a sale, the stores don't. Leon pays and signs up himself.
- Undo: buy the store accounts earlier; nothing depends on waiting.
- Confidence: high
- Review: pending

## D11. How the server gets the app (R6, devops.md decision 1)

- Options: A) build the image on the server from a git checkout; B) a small GitHub Actions budget so ghcr.io publishes the image; C) build on the laptop and push the image.
- Chosen: A, by rule 5 (free): Actions billing is held at €0 on free minutes, and A needs no registry or laptop. DEPLOY.md is corrected to make it the main path (R11-BR5).
- Undo: publish the image later and switch the pull step back.
- Confidence: high
- Review: pending

## D12. Which server (R6, verification.md correction 7)

- Options: A) Hetzner CX23 (about €7 a month with backups), if it can be ordered on the day; B) Hetzner CPX22 in Germany (about €24 with backups); C) Hetzner CPX22 in Helsinki (about €20).
- Chosen: try A; if it still can't be ordered, B. By rule 5 (cheapest that works) and rule 7 (devops-engineer's pick): Germany is nearer Kosovo than Helsinki for €3–4 a month more, and both are in the EU, which the privacy text can state. Leon orders it.
- Undo: move to another server with a backup and restore (R9 proves the steps).
- Confidence: medium (prices checked on 2026-11-12; Hetzner changes them)
- Review: pending

## D13. Where off-site backups go (R8, devops.md decision 2)

- Options: A) Cloudflare R2 (10 GB free, free downloads); B) Backblaze B2 (10 GB free); C) Hetzner Storage Box (about €3–4 a month, at the same company as the server).
- Chosen: A, or B if R2's sign-up asks for more than Leon wants to give; by rule 5 (free) and because an off-site copy should live at a different company from the server. Copies are encrypted before upload. Leon creates the account; the key goes only into the server's `.env`, never into the repo.
- Undo: point the upload script at another bucket.
- Confidence: medium
- Review: pending

## D14. How the accountant gets the data (R20)

- Options: A) Finance downloads monthly files and sends them; B) a read-only "Accountant" login.
- Chosen: A, by rule 3 (smaller): it works with any accountant and doesn't use a staff login of the client's plan. B can follow if several accountants ask.
- Undo: add the login role later; the files stay.
- Confidence: high
- Review: pending
