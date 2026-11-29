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
6. Architecture diagram page (target topology and migration path), drawn from the sizing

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
| Shards are the highest of the disk, RAM, CPU and IOPS counts. The binding label is disk, memory, CPU, IOPS or balanced (a tie for the top). | This shows the customer which lever (RAM size, disk per shard, cores or IOPS) changes the answer. |
| `ceilSafe` rounds before `ceil`. | Values such as 15.000000001 from float division must not become 16 shards. |
| Nodes per shard are 3, except for multi-region active, which is a setting: 5 (default) or 3. Only 3 and 5 are valid. | Some multi-region designs use one data-bearing node in each of three regions. The default stays 5, so existing sessions and results do not change. The setting never affects single-region or standby. |
| Average reads are captured but do not enter any formula, and they are hidden from "Inputs used". Peak reads and peak writes are shown. | Sizing uses peaks for CPU and IOPS. The average is only a fallback. |
| Every formula is shown with live values, and each input is tagged confirmed, estimate or assumed (default). | The output is a ballpark. The customer should see what drives it and which parts are still guesses. |
| No prices anywhere. The e2e and export tests scan for currency symbols and price words in both languages. | The app is customer-facing. Pricing belongs in a separate conversation. |

### Sizing triage against MongoDB guidance (2026-11-26)

We compared the model with the Atlas docs, the PS Infrastructure Sizing wiki, the Detailed Methodical Sizing deck, the Sizing Deep Dive deck and the quick approximate tutorial. The user chose each change below.

| Decision | Why |
| --- | --- |
| Add an editable **cache fill target**, default 80%. Usable cache per node is `cachePerNode × fillTarget`. The default result moves from 15 to 19 shards. | WiredTiger starts evicting pages near 80% fill. The PS wiki sizes RAM at 250% of the working set for this reason, and the Atlas guidance divides by 80%. The brief's formula had no margin. Setting 100% reproduces the brief. |
| Make **bytes per index entry** editable (default 40 B), and add a sensitivity table for 20, 40, 80 and 120 B. | The entry size is the least certain input. A range of sizes is more honest than one number. |
| Add **CPU and IOPS** as shard dimensions. Cores = peak operations ÷ 4,000. IOPS = peak writes versus 12,228 per node. vCPU per tier are 16 (128 GB), 32 (256 GB) and 48 (384 GB). The highest dimension wins. | These are the quick method's rules. The vCPU values are the conservative low-CPU Azure shapes (M200 Low-CPU is 32, M300 Low-CPU is 48, an M80 NVMe is 16), so CPU only binds when load is high. The IOPS figure is the quick method's M60 example, not a verified Azure tier value. It is a ballpark. |
| A peak below the average, or a missing peak, uses the average. Peaks grow at the write growth rate. | The `tps` question allows an empty peak. The average is the honest lower bound. |
| Keep **4 TB per shard** as the default. Add a note with 2 TB shard counts, the 2 TB uncompressed backup guideline, the answered RTO and the PITR need. | PS suggests 1 to 2 TB when RTO or backup time matters. The Ops Manager backup guideline is 2 TB or less of uncompressed data per shard. 4 TB is the Atlas maximum, so it stays the default. |
| Add a **cross-check card** with the quick approximate method and a verdict (close, lower, higher) against the detailed result. | The two methods use different logic. A large gap shows which input to question. |
| Not done, and not selected: a "% of window queried" factor, the PS dirty-cache check, and a Year N plateau at the retention limit. | Left for a later round. Ask before adding. |
| The PS Infrastructure Sizing wiki (2024-07-20) is older than 12 months. We used it only to confirm the 250% RAM rule and the 70% disk rule, which the newer decks repeat. | Stale sources should not set new defaults. |

### Optimize cost

| Decision | Why |
| --- | --- |
| A toggle (Best practice / Optimize cost) replaces the whole reveal result, with a banner and a per-lever risk table. It is screen state, never saved. | The user chose a single mode toggle and one risk line per lever. The saved assumptions always stay at best practice. |
| Four levers: only half of the index entries in RAM, CPU and IOPS sized on average load, compression at least 3×, disk fill at least 85%. | The user picked these four. The levers that were offered and not picked (cache fill at 100%, a larger RAM tier) stay out. |
| `optimizeCost(inputs, assumptions)` is pure. It returns the baseline, the optimized result, and the shards each lever saves on its own. A lever never tightens a value that is already more relaxed. | Individual savings are not additive, so each is measured alone against best practice. |
| Cost is expressed as fewer shards and nodes only. No prices appear, and the tests scan cost mode for price words. | The app is customer-facing and must not show prices or licence counts. |
| The Markdown export and the print view include the scenario, labelled "Not best practice. Validate with workload testing." | The user chose to export it with a clear label. |
| `indexInRamFraction` (1 by default) is the only new model assumption for this mode. Only the cost mode sets it below 1. | The working-set formula stays the brief's formula unless the lever is on. |

### Notes

| Decision | Why |
| --- | --- |
| Every question has a free-text note stored as `answer.note`, next to the status, owner and due date. It is a separate field from the typed values. | Some forms miss context from the customer. A note needs no change to a question's fields, so it works for all 20 questions. |
| A note never sets or changes the status, and it earns no XP or confidence. It works on unanswered questions too. | A note is context, not an answer. It must not unlock the reveal or inflate the score. |
| Notes never feed the sizing math. | They are free text. The SA decides if a note should change an input. |
| An empty note removes the key. `sanitizeSession` keeps only text notes. | This keeps saved sessions and imports clean. |
| Enter inside a note adds a line break and does not go to the next question. Presenter shortcuts are also off while typing. | The Enter shortcut already skips text areas. A note needs line breaks. |
| Notes are in the Markdown summary (a `Notes` line, multi-line text indented under the item) and in the print view, for answered and unanswered questions. The JSON export carries them as part of the session. | The wrap-up should hold everything the SA wrote down. |
| The note text is stored in `localStorage` only and is never sent anywhere. The placeholder says so. | This keeps the privacy rule: customer answers never leave the browser. |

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

### Architecture diagram

| Decision | Why |
| --- | --- |
| The diagram is drawn from the sizing and the answers, not from a hand-made file. `buildArchitecture(session, { period, mode })` returns a frozen model. It reuses `computeSizing` and `optimizeCost`, so the diagram and the reveal can never disagree. | The user asked for a diagram that is created dynamically from the sizing. One source of numbers means one place to test. |
| Two steps: scene builders (`buildTargetScene`, `buildMigrationScene`) return plain geometry, and `renderDiagram` turns a scene into SVG. | The layout rules (collapsing, overlap, fit) are unit tested in Node with no DOM. The renderer stays small. The print view reuses both. |
| Two switchable views: Target topology and Migration path. | The user chose switchable views. The first answers "what are we building"; the second answers "how do we get there". |
| Inline SVG with CSS classes and `--dg-*` tokens. No `style=""`, no external assets, no libraries. Fills are opaque. | This keeps the strict CSP and the no-dependency rule. Opaque fills give each label one known background, so the contrast probe is exact. |
| A sharded cluster shows mongos routers and config servers. A workload that fits one shard shows a single replica set. More than four shards collapse to Shard 1, Shard 2, a gap box ("N more shards") and the last shard. | A 32-shard cluster cannot be drawn box by box. The gap box says how many are hidden. |
| Optional boxes (analytics, backup, archive) and notes (latency, residency, layout, non-prod, RPO and RTO) are drawn only when the question is answered. | An unanswered question must not look like a customer answer. They are listed under the diagram as "not answered yet", with links. |
| Platform, DR mode and CDC are shown as "assumed" or "to be confirmed" until they are answered. CDC is left out when the answer is "no". | The diagram still needs a boundary and a migration flow. Marking the assumption keeps it honest. |
| Latency and residency are notes, not arrow labels. A per-app or mixed layout is drawn as one cluster with a note that says so. | A latency SLA belongs to a workload, not to one arrow. The sizing is a total, not a per-app design. |
| Boxes that map to a question are links (`role="link"`, `tabindex="0"`, Enter or Space). The key handler stops propagation. | A missing answer is one click away. Without `stopPropagation`, the app-wide Enter shortcut would skip the new question ahead; the e2e check found this. |
| Export is the print view only: both diagrams in the light palette (`.diagram.is-light`, `print-color-adjust: exact`) and the topology table. No SVG, PNG or Mermaid download. | The user chose print only. Light colours print well and pass AA on white. Each SVG gets its own marker id prefix so two diagrams on one page do not clash. |
| The locked view (`js/ui/locked.js`) and the segmented control (`js/ui/components.js`) are shared with the reveal. | DRY. The architecture screen has the same unlock rule and the same controls. |
| The screen is saved as `{ name: "architecture", preview }`. The view (`archView`) is view state and is never saved. | It follows the reveal: a refresh restores the screen, and presenter mode never persists. |
| A text-fit test estimates line widths (Thai marks add no width) and checks every box in both languages. | SVG does not wrap text. Without the test, a long Thai label would overflow its box without any error. |

### Testing

| Decision | Why |
| --- | --- |
| A small harness (`tests/harness.js`) runs the same case files in Node (`npm test`) and in browser pages that set `body[data-status]`. | TDD for the golden path without a test framework dependency. |
| The e2e runner drives Chrome and Edge through the DevTools protocol, using Node's built-in WebSocket and fetch (`tests/tools/cdp.mjs`). It serves files with a Node static server. | Covers the "no console errors in Chrome and Edge" and "no outside requests" criteria without Puppeteer or Playwright. |
| The reference case is pinned in `tests/cases/sizing.cases.js` with a cache fill target of 100%, which reproduces the brief (15 shards × 3 nodes, 39.6 TB provisioned, 1,840 GB working set). The screen, the export and the e2e checks use the new defaults (19 shards). | The brief's result must not change by accident, and the new default must be visible and tested too. |
| The quick method is tested against the tutorial's worked example (19.4 TB, 75,000 ops, 80% reads, M60 gives 31 shards by RAM). | An independent published number guards the cross-check card. |

### Repository hygiene

- `.gitignore` covers `.env*`, Terraform state, `.terraform/`, `*.tfvars`, `node_modules/`, `tests/.artifacts/`, logs and `.DS_Store`. No Terraform is used in this project.
- Git is local only. Nothing has been pushed.

## Current state

- 188 unit tests pass in Node and in the browser test pages.
- 28 browser checks pass in both Chrome and Edge, including the contrast probe (which now covers the diagram labels and lines), the cost-mode checks and the architecture checks.
- Not covered: keyboard-only walkthroughs with a real screen reader, and Safari or Firefox, which are outside the acceptance criteria.
