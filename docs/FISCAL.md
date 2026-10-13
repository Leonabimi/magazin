# Fiscal compliance in Kosovo

What Kosovo's tax rules ask of Magazin, what the app does about each one, and
what still needs ATK. It is written for the owner, an accountant, and engineers.

Sources: Law No. 05/L-037 on VAT (Articles 44–46, credit notes); Administrative
Instruction (MF) No. 01/2026 on electronic fiscal devices, fiscal systems and
Electronic Fiscal Software (EFS), which follows No. 01/2025; ATK's
*Specific Technical and Functional Requirements for EFD/FS/EFS*. Check the
current texts on [atk-ks.org](https://www.atk-ks.org/en/legislation/administrative-instructions/)
before relying on this page.

## 1. Which document a sale needs

| Sale | Document | Rule |
|---|---|---|
| To a business (a shop, bar, hotel…) | **Tax invoice** | Instruction Art. 5 §3 and Art. 32 §5.2: a business that supplies only businesses is not obliged to use EFS; it issues tax invoices |
| To a final consumer (an individual) | **Fiscal receipt from certified EFS**, reported to ATK in real time | Instruction Art. 5 §1, Art. 32 §1 and §6 (mixed businesses register each consumer sale in EFS) |

Magazin's main use, a distributor supplying shops, is the **tax invoice** case.

## 2. Tax invoices: done (`backend/src/fiscal-docs.ts`)

| VAT law requirement (Art. 45) | Magazin |
|---|---|
| Date of issue | `issue_date`, in the workspace's time zone |
| Sequential number identifying the invoice | `INV-<year>-00001…` per workspace and year. Numbers are assigned in issue order inside the same transaction, so there are no gaps (a cancelled order never takes a number) |
| Seller's and buyer's fiscal number (NUI) and VAT number (Nr. TVSH) | Workspace settings and the business form have both fields; both print on the invoice |
| Full name and address of both | Printed. **Frozen at issue** (`seller_json`, `buyer_json`): a later change to a shop's address does not rewrite old invoices |
| Quantity and nature of the goods | One line per product |
| Date of supply, if it differs from the issue date | `supply_date` (the delivery day) |
| Taxable amount per rate, unit price excluding VAT, discounts | Net unit price, per-rate taxable base and VAT, "volume discount N%" per line |
| VAT rate and VAT amount | Per line and per rate |
| Legal basis for exempt (0%) lines | A note printed when the invoice has 0% lines. The default cites Law No. 05/L-037; set the exact article for your goods in Workspace settings |
| Corrections by credit note referencing the invoice | Cancelling an invoice, or cancelling an order after invoicing, issues **`CN-<year>-00001…`**, which references the invoice, gives the reason, and repeats its frozen parties and lines. Goods the shop gives back at delivery get a credit note for **only those lines** (same numbering, reason "Returned at delivery of ORD-…"); the invoice stays valid and what is due drops by the credit. An invoice that was already paid can be cancelled the same way: the credit note is unchanged, and what the shop had paid (or paid for goods it gave back) is owed back to it as **shop credit**, used on a later invoice or paid back (`shop-credit.ts`). Invoices are never edited or deleted |
| Records kept unchanged (ATK's requirements for fiscal software: write-once logs, corrections only as new entries) | **Fiscal register** (`fiscal_journal`): every issued invoice and credit note is sealed with SHA-256 over its legal content plus the previous entry. The database refuses updates and deletes on the register (triggers). Workspace settings → **Check the register** recomputes it and names any document changed since issue |

Invoices issued before this feature have no seal and are reported as "issued
before the register started". Deleting a whole workspace (the owner's
delete-account right) removes its register with it.

## 2a. VAT books: sales book and purchase book

VAT-registered businesses declare their purchase and sales books monthly in
ATK's EDI, from the 1st to the 20th of the following month, with the VAT
return. **Invoices → VAT books** shows, for a month:
- **VAT to pay:** VAT on sales minus VAT on purchases (or VAT to reclaim).
- **Sales book:** totals per VAT rate, and every invoice and credit note issued
  that month as CSV: date, number, the invoice a credit note cancels, the
  buyer's name, NUI and VAT number (as frozen on the document), the taxable
  amount and VAT per rate. Credit notes are negative.
- **Purchase book:** supplier invoices, typed in from what the supplier sent:
  supplier, NUI, VAT number, invoice number, date, and taxable amount per rate.
  The VAT is worked out, or entered as printed if the supplier rounded
  differently; it must match within a few cents. The same supplier invoice
  can't be entered twice; one typed in by mistake can be removed. CSV as above.

`GET /fiscal/sales-book`, `/purchases` and `/fiscal/vat` (`backend/src/sales-book.ts`,
`purchase-book.ts`) need `fin.vat`. ATK doesn't publish its EDI import layout,
so these are the data to copy into EDI or to hand to an accountant, not ATK's
own files.

## 3. Fiscal receipts for consumer sales: built, waiting for ATK certification

**Built** (`backend/src/fiscal-receipts.ts`, `routes/fiscal.ts`, `src/prototype/receipt-print.ts`):
- A customer can be marked **Individual (final consumer)** (Businesses → edit).
  Delivering to one issues a fiscal receipt at the moment of supply
  (Instruction Art. 6), in the same transaction as the delivery.
- The receipt carries what the specification lists:
  - seller NUI and VAT number, unit and POS number, the operator;
  - one line per item: "qty X unit price" (4 decimals), the name, the value
    with its VAT letter (A exempt, C 0%, D 8%, E 18%) and any discount;
  - the total, payments (cash at the door / to pay later), VAT per letter
    and the total excluding VAT;
  - a running number (`FR-00000001`) and the daily receipt number, date and time;
  - the EFS identification, a QR code ("receipt data | ECDSA signature"),
    the NUIKF, and "e-receipt".
- **TEST** mode: Workspace settings → Receipts for individual customers →
  Test. Receipts are signed with this workspace's own P-256 key, print
  "TEST — NOT A VALID FISCAL RECEIPT", and are never reported to ATK. A test
  checks that the signature verifies; a browser test scans the printed QR
  back and gets the exact stored text.
- **Cancellation receipts** (spec item 11): linked to the original, with the
  reason, and only once.
- **Queue:** a receipt not yet accepted stays "OFFLINE" and is retried every
  minute.
- Receipts are **sealed in the fiscal register** with the invoices and credit
  notes.
- Printout in 58–80 mm thermal format, laid out like ATK's Annex B examples.
- **ATK mode is refused** (`FISCAL_NOT_CERTIFIED`) until the items below exist.

**Needs ATK.** None of the following can be completed inside the code alone:

1. **Certification by the ATK Commission** (Art. 36). The software
   developer applies, the Commission tests it and decides within 15 working
   days, and then issues the EFS's unique code. Selling or installing an
   uncertified EFS is not allowed.
2. **ATK's technical specification and test environment.** Receipts are
   structured as Protocol Buffers, signed with the installation's private key,
   and sent over HTTPS (TLS 1.2+) in real time. The QR code carries the
   receipt data and its signature. These message formats are given to
   applicants and are not public.
3. **Per installation, from the taxpayer** (Art. 35): a digital certificate
   issued by ATK, a private key, the NUI, the unit number, the POS number,
   the software solution code, and the fiscalization number from ATK's EDI
   system.

Receipt rules from the specification, so the work is planned:
- VAT letters: A = exempt, C = 0%, D = 8%, E = 18%.
- Unit prices to 4 decimals; totals to 2.
- Each receipt has a daily number, a unique receipt number (NUIKF) and a QR code.
- The words "e-receipt", "OFFLINE" when not yet reported, and "TEST" in the test environment.
- Return and cancellation receipts reference the original receipt.
- Offline receipts are stored encrypted (AES-128 or better) and sent automatically when the connection returns.
- User accounts need passwords of at least 12 characters, role-based access and audit logs.
- There must be a read-only auditor access.

**Until Magazin is certified**, a distributor that also sells to individuals
must issue those consumer receipts on its certified fiscal device or software.
Leave Magazin's receipts **Off**, or on **Test** for trying the flow.

Still to build for certification:
- the ATK driver (Protocol Buffers payload, ATK's QR format, certificate signing);
- AES encryption of the offline queue;
- X/Z reports;
- the auditor account;
- 12-character minimum passwords for EFS operators.

## 4. Path to certification

1. Apply to the ATK Commission as an EFS developer. Receive the technical specification and test-environment access.
2. Build the ATK driver: Protocol Buffers receipt, signing with the installation key, real-time sending, NUIKF and QR from the response, an encrypted offline queue, and return/cancellation receipts.
3. Add receipt printing (58–100 mm thermal), the X/Z reports, and the auditor account.
4. Pass the Commission's tests, then integrate the issued EFS code.
5. Each distributor requests a fiscalization number (ATK EDI), receives its certificate, and enters its unit and POS numbers.
