---
name: magazin-fiscal
description: Work on Magazin's Kosovo tax documents — tax invoices (INV-), credit notes (CN-), the sealed fiscal register (fiscal_journal), consumer fiscal receipts for ATK (FR-), VAT sales/purchase books, invoice and receipt printing. Use before touching fiscal-docs.ts, fiscal-receipts.ts, invoices, credit notes, VAT, sales-book/purchase-book or invoice-print, or any code that changes an invoiced order.
---

# Tax invoices, credit notes, receipts

Law and status: `docs/FISCAL.md` (read §2 for invoices, §3 for receipts — not the whole file).
Endpoints: `node scripts/mz.mjs routes invoice`, `routes fiscal`, `routes credit-notes`.

| File | Holds |
|---|---|
| `backend/src/fiscal-docs.ts` | `issueInvoice`, `issueCreditNote` (cancel), `issueReturnCreditNote` (returns), `canonical`, `seal`, `verifyJournal` |
| `backend/src/fiscal-receipts.ts` | consumer receipts: VAT letters, signature, QR, daily number, cancellation, retry queue |
| `backend/src/sales-book.ts`, `purchase-book.ts` | VAT books (`fin.vat`); credit notes count negative |
| `backend/src/routes/invoices.ts`, `routes/fiscal.ts`, `routes/purchases.ts` | the HTTP side |
| `src/prototype/invoice-print.ts`, `receipt-print.ts`, `sales-book.ts` | printouts and CSV, with tests |

## The register will catch you

Every issued invoice, credit note and receipt is sealed in `fiscal_journal`:
`hash = sha256(prev_hash + canonical(document))`. Triggers refuse UPDATE/DELETE on
the journal. `verifyJournal()` (Workspace settings → Check the register,
`GET /fiscal/journal`) recomputes **from the live rows**:

- invoice → `invoices` row (code, dates, `seller_json`, `buyer_json`, totals) **plus the order's `order_lines`**;
- credit note → `credit_notes` row incl. `lines_json`;
- receipt → `fiscal_receipts.payload_json`.

So these all report "changed after it was issued" for every past document:

- UPDATE of any of those columns on an issued invoice / credit note / receipt;
- changing `order_lines` (qty, price, name, VAT, discount) of an order that has an invoice
  — that is why `PATCH /orders/:id` is refused once invoiced;
- changing `canonical()`'s fields or order. Never edit it; if a new document
  type needs different content, give it its own `kind` and keep the old shape.

Allowed on an invoice after issue: `status`, `amount_paid`, `amount_credited`
(payments, voids, credits) — they are not in the hash.

## Rules

- Never edit or delete an issued invoice. Corrections:
  - whole invoice → `issueCreditNote(actor, inv, reason)` (sets `void`, lowers the shop balance; what was already paid becomes shop credit);
  - goods given back → `issueReturnCreditNote(...)` (invoice stays valid, `amount_credited` grows).
- Numbers: `INV-<year>-NNNNN` / `CN-<year>-NNNNN` from `nextSeq(ws, 'invoice:<year>')`
  inside the same `tx()` as the insert, so a failure leaves no gap. The year is the
  workspace's local year (`localToday`), not UTC.
- Parties are frozen at issue (`seller_json`, `buyer_json`); print from those, never
  from the current workspace/business rows.
- `supply_date` is the delivery day when it differs from the issue date.
- Prices are VAT-inclusive; printed net unit price and VAT per rate are derived.
  VAT letters on receipts: A exempt, C 0 %, D 8 %, E 18 %; unit prices to 4 decimals.
- ATK mode is refused (`FISCAL_NOT_CERTIFIED`) until certification; keep it that way.
- Shops see only their own invoices, credit notes and receipts (`finViewOrOwn`).

## Tests to extend

`backend/test/fiscal.test.ts` (numbering, frozen parties, credit notes, the register
detects changes), `receipts.test.ts`, `returns.test.ts`, `sales-book.test.ts`,
`purchases.test.ts`; app: `src/prototype/invoice-print.test.ts` (Art. 45 fields),
`receipt-print.test.ts`. Any change here: assert `GET /fiscal/journal` still
returns `ok: true` afterwards.
