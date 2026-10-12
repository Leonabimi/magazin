---
name: magazin-screen
description: Add or change a Magazin app screen, dialog, tab or visible text (React, src/prototype/screens) — translations into Albanian without opening i18n-sq.ts, money/date formatting, lazy loading, touch sizes, reload after writes, screen tests. Use for any frontend/UI/text/CSS work in this repo.
---

# Changing the app

Find the place first: `node scripts/mz.mjs outline src/prototype/screens/<file>.tsx`,
then Read the range. Small, clean examples to copy: `screens/cash.tsx` (+ `cash.test.tsx`),
`screens/returns.tsx`, `screens/promotions.tsx`.

## Imports a screen uses

```tsx
// screens/<name>.tsx — what it is (header line is required by docs-check)
import * as React from 'react'
import api from '../../api.ts'
import { t, tn } from '../../i18n.ts'
import { eur, fmtDate, hm, matches } from '../format.ts'
import { mzApp, toast } from '../runtime.ts'
import { DecimalInput, EmptyState, Modal, FormField, PageHead, SearchBox, FilterChips } from './shared.tsx'
import { Icon, Pill } from '../ui.tsx'
```

## Rules (each one has broken the app before)

- Every visible string: `t("English")`, with vars `t("Paid {amount}", { amount: eur(x) })`; counts `tn(n, "1 order", "{n} orders")`.
- Never name anything `t` (loop var, param, timer): lint fails, runtime crashes.
- Money `eur()`/`eur0()`, dates `fmtDate`/`dayLabel`/`hm`, search `matches(query, ...fields)`. Never build "€" or `toLocaleString` by hand.
- Price/amount inputs: `<DecimalInput>` (accepts "16,80").
- Only `src/api.ts` calls `fetch`. After a write: `await mzApp.current?.reload()`.
- Errors: `catch (ex) { toast(t(ex?.message || 'Could not save'), { kind: 'danger' }) }`; branch on `ex.code`, not the message.
- Buttons/chips: existing classes `.btn` (`.btn-accent`, `.btn-sm`), `.fchip`, `.seg` — already ≥ 40 px on touch.
- Order `id` in the app is the code (`ORD-30157`); call the API with `order.apiId`.
- New screen: `lazyScreen(() => import('./screens/x.tsx'), 'XScreen')` and render it inside `<React.Suspense>`.
  Owner nav: the `route === "…"` list in `app.tsx` (~line 413) and the sidebar/TabBar items;
  staff: `screens/employee-shell.tsx`; shop: `screens/client-portal.tsx`.

## Albanian (do not open `src/i18n-sq.ts`)

```sh
node scripts/i18n-check.mjs                       # lists texts without Albanian
node scripts/mz.mjs i18n "Hand over"              # see how similar text was translated
node scripts/mz.mjs i18n-add '{"Hand over":"Dorëzo","{n} orders":"{n} porosi"}'
node scripts/i18n-check.mjs | tail -1             # must say 0 without Albanian
```

Kosovo terms: porosi (order), faturë (invoice), TVSH (VAT), NUI (tax id),
dyqan (shop), shofer (driver), magazinë (warehouse), notë krediti (credit note).
Keep `{placeholders}` unchanged. Use formal "ju" forms, as the rest of the file does.

## CSS

Plain CSS in `src/styles/`, loaded in `main.tsx` order. Grep the class you need
(`Grep pattern "\.sp-row" glob "src/styles/*.css"`) — never Read a stylesheet
whole. Breakpoints: 980 px (drawer), 640 px (phone). Prefer reusing classes
over adding new ones.

## Tests

- Logic in a helper → `<module>.test.ts` beside it.
- Screen/flow → `screens/<name>.test.tsx`, starting with `// @vitest-environment jsdom`.
  Spy the API, drive by role/label, assert what is sent and shown:

```tsx
vi.spyOn(api, 'myCash').mockResolvedValue({...})
const hand = vi.spyOn(api, 'handOverCash').mockResolvedValue(row)
render(<MyCash />)
fireEvent.click(await screen.findByRole('button', { name: 'Hand over' }))
await waitFor(() => expect(hand).toHaveBeenCalledWith('2026-10-10'))
```

- `screens.smoke.test.tsx` opens every nav screen for every role automatically (offline demo data in `data.tsx`, Spanish).
- Run one file: `npx vitest run src/prototype/screens/<name>.test.tsx`.

## Docs (same change)

New file → one line in `src/README.md`. Behavior a person sees → `docs/APP-GUIDE.md`
(grep the screen's section). Layout change → `e2e/responsive-audit.mjs` must report 0
(needs the app running; see `magazin-verify`).
