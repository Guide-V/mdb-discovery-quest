# Sizing Discovery Quest: build spec and decisions

This file records what was built and why each choice was made. Update it when a decision changes.

## Scope

A static, customer-facing app for a 45-minute sizing discovery call. The customer is moving from Oracle or MSSQL to MongoDB, either Atlas on Azure or Enterprise Advanced. The call has five quests and 20 questions. Quests 1 to 3 unlock a ballpark sizing. The call ends with follow-ups and a Markdown or JSON export.

The work was built in five steps, each with tests and a commit:

1. Data model, sizing module and test harness
2. Quest UI: briefing, quest map, question cards, persistence
3. Gamification: XP, confidence gauge, badges, timer, presenter mode, a11y checks
4. Reveal: summary, binding constraint, disk and RAM bars, live formulas, assumptions drawer
5. Follow-ups panel, Markdown and JSON export, JSON import, print view

## Decisions

### Platform

| Decision | Why |
| --- | --- |
| Native ES modules. The app needs a static server (`python3 -m http.server`); opening the file from disk is not supported. | The user chose real modules over a single bundled file. This keeps the files small and testable without a build step. Browsers block module imports from `file://`. |
| No dependencies, no build, no CDN. | The brief requires it. It also means nothing can call home and nothing needs to be updated. |
| A strict CSP meta tag: `default-src 'self'`, `connect-src 'none'`, `font-src 'none'`, `frame-src 'none'`, `form-action 'none'`. | This enforces "answers never leave the browser" in the browser itself, instead of relying on code review. |
| `<link rel="icon" href="data:,">`. | This stops the browser from requesting `/favicon.ico`. That request would be an outside request in the e2e check and a 404 on Pages. |
| Inline styles are set only through `el.style.setProperty`. | CSP allows CSSOM writes but blocks `style=""` attributes from markup. Bars and gauges need dynamic widths. |
| Installed fonts only: `system-ui`, then Noto Sans Thai, Sukhumvit Set, Thonburi, Leelawadee UI and Sarabun. | No web fonts are allowed. Between them, macOS, Windows and Linux ship at least one of these, and each displays Thai correctly. |
| No logos and no brand images. | Brief constraint. Icons are inline stroke paths written for this app. |

### Code shape

| Decision | Why |
| --- | --- |
| Pure, immutable modules for all logic: `sizing`, `session`, `scoring`, `explain`, `export`, `describe`, `format`. Side effects live only in `storage.js`, `js/ui/*` and `app.js`. | This follows the user's functional style rule. Every rule can be unit tested in Node and in the browser without a DOM. |
| One mutable session cell in `app.js`. `commit(next, { render })` saves, then re-renders or updates only the stats strip. | Typing in a field must not rebuild the DOM, or the caret and IME state are lost, which matters for Thai input. Discrete changes re-render fully and focus is restored by element id. |
| Badges are derived from the session, not stored. Toasts fire only for badges that became true during this change. | Derived state cannot drift. An import or reset shows the correct badges without migration. |
| Presenter mode, the drawer and the Day 1 / Year N toggle are view state and are never saved. The current screen is saved. | A refresh in front of the customer must not reveal hints. "Refresh restores the exact screen" is an acceptance criterion. |
| `EDITABLE_ASSUMPTIONS` is picked from `DEFAULT_ASSUMPTIONS`. | DRY: each default lives in one place. |
| Content in `questions.js` and strings in `i18n.js`, with a test that every key and every question exists in both languages. | This is a brief requirement, and the test makes a missing translation fail fast. |

### Sizing model

| Decision | Why |
| --- | --- |
| `computeSizing(inputs, assumptions)` returns `{ ok, errors, warnings, inputs, assumptions, day1, horizon, binding }` and never throws. | The reveal and the export can show validation errors in place, and tests can assert on them. |
| Hot data can be given as TB or as a time window. The window becomes TB as `dataTB × days ÷ (retention × 365)`, capped at the data size, with a `hot_capped` warning. | Customers often know "most queries touch the last 30 days" better than a TB figure. |
| Writes in Year N grow by a "write volume growth % per year" assumption. Empty means the same rate as data. | The user's choice. The oplog depends on writes, and a fixed write rate would understate Year N. |
| The index estimate is 40 B per entry × (indexes + 1 for `_id`), shown with a 0.8× to 1.5× range. | Index size depends on key types and prefix compression. A range is more honest than a single number. |
| Oplog uses update payload × update share plus compressed document × insert share over 24 h, with a floor of 0.1 TB. | Updates log only the change, while inserts log the whole document. The floor reflects a minimum practical oplog. |
| Provisioned disk is used disk ÷ 0.7. | This leaves headroom for compaction, index builds and growth between reviews. |
| WiredTiger cache per node is 0.5 × (RAM − 1 GB). | This is the WiredTiger default cache rule. |
| Shards are the larger of the disk-driven and RAM-driven counts. The binding label is memory, disk or balanced. | This shows the customer which lever (RAM size or disk per shard) changes the answer. |
| `ceilSafe` rounds before `ceil`. | Values such as 15.000000001 from float division must not become 16 shards. |
| Nodes per shard are 3, or 5 for multi-region active. | These are the data-bearing replica set members for each DR mode. |
| Reads are captured but do not enter any formula, and they are hidden from "Inputs used". | The model sizes from storage, the working set and the oplog. Showing reads as an input would suggest they change the result. |
| Every formula is shown with live values, and each input is tagged confirmed, estimate or assumed (default). | The output is a ballpark. The customer should see what drives it and which parts are still guesses. |
| No prices anywhere. The e2e and export tests scan for currency symbols and price words in both languages. | The app is customer-facing. Pricing belongs in a separate conversation. |

### Gamification

| Decision | Why |
| --- | --- |
| XP is 10 for confirmed, 5 for an estimate, 2 for a follow-up and 5 for evidence. The maximum is 220. | This follows the brief. A follow-up still earns XP, so "don't know" is not punished and the call keeps moving. |
| Confidence is the sum of weight × status factor (1, 0.5, 0) divided by the total weight, with high-impact questions weighted 3. | This follows the brief. Shown as a ring gauge. |
| The reveal unlocks when quests 1 to 3 are complete, where follow-ups count as handled. Presenter mode can preview the reveal early with R. | The sizing needs data, workload and growth. The SA sometimes needs to show a number early. |
| The locked reveal lists each open question as a link to it. | This tells the SA exactly what is missing. |
| Toasts animate in 300 ms and stay for 3.2 s. All animations are under 400 ms, and reduced motion turns them off. | This follows the brief. The e2e suite checks every CSS duration. |
| The call timer ticks every 250 ms. | A 1 s interval that is not aligned to the start time can show a stale second. |

### Accessibility and input

| Decision | Why |
| --- | --- |
| Number fields are `type="text" inputmode="decimal"`. They accept `12,000`, reformat on blur, and show an inline error. | `type="number"` rejects thousands separators and behaves differently in Thai locales. |
| On a screen change, the heading takes focus, not the first input. | Single-key shortcuts (P, R) would type into a field otherwise. Screen readers also announce the new screen. |
| Enter means Next on question cards, except on buttons, textareas or selects, or during IME composition. | Thai IME users confirm characters with Enter. |
| Escape closes the assumptions drawer even when focus is in a drawer input, and focus returns to the button that opened it. | Keyboard users must never be trapped in the drawer. |
| Contrast is checked in the browser by a luminance probe in both themes, on every screen. | AA is an acceptance criterion. A computed check catches token regressions that a review would miss. |

### Export

| Decision | Why |
| --- | --- |
| `exportModel(session, now)` is a pure model. `toMarkdown` and the print view both render from it. | DRY: the two outputs cannot disagree. The model is unit tested once. |
| The Markdown lists every question with its id and status. Answer values appear only for confirmed or estimate answers. | "Export contains every question" is an acceptance criterion. Defaults must not look like customer answers. |
| Markdown table cells escape `\|` and turn newlines into `<br>`. Ordered-list continuations indent to the marker width. | Customer text such as "OLTP \| prod" or multi-line notes must not break the tables. Items 10 and later must still render as one item. |
| The sizing section includes the disclaimer, Day 1 and Year N formulas, the inputs with their sources, all assumptions and caveats. | The summary must stand on its own when it is forwarded. |
| File names look like `sizing-discovery-<customer>-<call date>.md`. Thai letters are kept. Without a customer name the slug is `session`. | Files from several calls stay sorted and easy to recognise. |
| JSON export wraps the session as `{ app, exportedAt, session }`. Import accepts that wrapper or a bare session, cleans it, and asks for confirmation before it replaces answers. | A colleague can continue a session on another machine. A bad file cannot corrupt state. |
| The print view is rendered into `#print-root` on `beforeprint`, so Ctrl+P and the Print button give the same result. | Printing from the browser menu must not print the dark app UI. |
| Owner and due date edit in place in the follow-up table without a full re-render. | Typing must keep focus. The nav count does not depend on these fields. |

### Testing

| Decision | Why |
| --- | --- |
| A small harness (`tests/harness.js`) runs the same case files in Node (`npm test`) and in browser pages that set `body[data-status]`. | TDD for the golden path without a test framework dependency. |
| The e2e runner drives Chrome and Edge through the DevTools protocol, using Node's built-in WebSocket and fetch (`tests/tools/cdp.mjs`). It serves files with a Node static server. | Covers the "no console errors in Chrome and Edge" and "no outside requests" criteria without Puppeteer or Playwright. |
| The reference case is pinned in `tests/cases/sizing.cases.js` and checked again on screen and in the export. | The headline result is 15 shards × 3 nodes, memory-bound, with 39.6 TB provisioned and a 1,840 GB working set. It must not change by accident. |

### Repository hygiene

- `.gitignore` covers `.env*`, Terraform state, `.terraform/`, `*.tfvars`, `node_modules/`, `tests/.artifacts/`, logs and `.DS_Store`. No Terraform is used in this project.
- Git is local only. Nothing has been pushed.

## Current state

- 84 unit tests pass in Node and in the browser test pages.
- 18 browser checks pass in both Chrome and Edge, including the contrast probe.
- Not covered: keyboard-only walkthroughs with a real screen reader, and Safari or Firefox, which are outside the acceptance criteria.
