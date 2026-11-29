# Sizing Discovery Quest

A single-page app for live sizing discovery calls. A MongoDB SA uses it with a customer who is moving Oracle or MSSQL workloads to MongoDB (Atlas on Azure or Enterprise Advanced). The call is framed as five quests. Every answer feeds a ballpark cluster size, and the app shows each formula behind that size.

The app is static HTML, CSS and ES modules. It has no framework, no build step, no backend and no dependencies. Answers stay in the browser's localStorage and the app makes no network requests.

## What it does

- **Briefing.** Enter the customer, project, call date and attendees.
- **Five quests, 20 questions.** Data Landscape, Workload Pulse, Growth Horizon, Resilience & Platform and Migration Path. Quests can be done in any order.
- **Three answer modes.** Each question takes a confirmed answer, an estimate, or "don't know". "Don't know" asks for an owner and a due date and adds a follow-up.
- **Notes on every question.** Each question has a free-text box for context the fields do not capture. A note never changes the answer status, XP or confidence, and it works on an unanswered question. Enter adds a line break inside a note. Notes are saved with the session, kept in the JSON export and import, and added to the Markdown summary and the print view. They never leave the browser.
- **Score.** Answers earn XP: 10 for confirmed, 5 for an estimate, 2 for a follow-up, and 5 more when the customer offers evidence (AWR, Query Store, schema). A confidence gauge weights high-impact questions 3 times.
- **Badges.** Six badges, each with a toast.
- **Pacing.** An "answered X of Y" counter and a 45-minute call timer.
- **Sizing reveal.** This unlocks when quests 1 to 3 are done. It shows Day 1 and Year N shard counts, the binding constraint (disk, memory, CPU or IOPS), disk and RAM bars, every formula with live values, and the inputs used with their source. It has a node RAM selector (128, 256 or 384 GB) and an assumptions drawer. It also has a cross-check card (the quick approximate method), an index-entry-size sensitivity table, a shard-size note that uses the RTO and backup answers, and an **Optimize cost** mode. It never shows prices.
- **Architecture diagram.** This unlocks with the reveal and is drawn from the sizing and the answers. It has two views. **Target topology** shows applications, mongos routers, config servers, shards (more than four collapse to Shard 1, Shard 2, "N more shards" and the last shard), node dots, and a DR standby region with async replication. Analytics nodes, backup, archive, latency, residency, cluster layout, non-prod and RPO/RTO appear only once their question is answered. **Migration path** shows the source databases, bulk load, CDC sync, cutover and the MongoDB cluster. The Day 1 / Year N and best practice / Optimize cost controls change the diagram live. Selecting a box opens its question. A summary table and a list of unanswered questions sit under the diagram. It never shows prices.
- **Wrap-up.** A follow-up table where you can edit the owner and due date in place. It also has a Markdown summary download, session JSON download and import, a print view (which also carries both architecture diagrams in the light palette and the topology table), and the badge list.
- **Languages and themes.** Thai (the default) and English, in a dark or a light theme. It can be used from the keyboard alone and respects `prefers-reduced-motion`.
- **Presenter mode.** Press **P** to show hints, question weights and the sizing inputs each question feeds. Press **R** in presenter mode to preview the reveal. Presenter mode is never saved, so a refresh returns to the customer view.

A refresh restores the exact screen and answers. **Reset** in the header clears the session after you confirm.

## Run it

ES modules need an HTTP server, so opening `index.html` from disk does not work. From the project folder:

```bash
python3 -m http.server 8000
# or: npm run serve
```

Open <http://localhost:8000>.

## Test it

Node 22 or later. No `npm install` is needed.

```bash
npm test            # sizing, content, session, scoring, explain and export suites in Node
npm run e2e         # the same suites plus app checks in headless Chrome and Edge
node tests/e2e.mjs chrome   # one browser only
```

The same test cases also run in the browser. Serve the folder and open:

- `tests/sizing.test.html` for the sizing suite with the reference case table
- `tests/logic.test.html` for content, session, scoring and export

`npm run e2e` finds Chrome and Edge in `/Applications` (macOS) and controls them over the DevTools protocol. The browser checks cover:

- console errors and any request that leaves the local server
- refresh restore
- all 20 questions in both languages
- the reference sizing case on screen
- the architecture diagram: locked state, live update, keyboard and mouse links, Thai labels, print view
- the export containing every question
- import round trip and print view
- AA contrast in both themes, including the diagram labels and lines
- the 400 ms animation limit and reduced motion

`node tests/tools/screenshots.mjs [chrome|edge] [name-filter]` writes PNG screenshots to `tests/.artifacts/`. Git ignores that folder.

## Edit questions

All discovery content lives in `js/questions.js`. UI strings live in `js/i18n.js`. Neither file holds logic.

A question looks like this:

```js
{
  id: "doc_size",            // stable id: used in saved sessions, exports and tests
  quest: "landscape",        // one of the five QUESTS ids
  weight: 3,                 // 3 = high impact for the confidence gauge, 1 = normal
  type: "number",
  th: "…", en: "…",          // the question in both languages
  hint_th: "…", hint_en: "…",// presenter hint
  evidence: { th: "…", en: "…" }, // optional: adds the "can share evidence" toggle (+5 XP)
  feedsSizing: ["docKB"],    // sizing inputs it feeds, shown in presenter mode
  fields: [{ key: "kb", type: "number", unit: "KB", min: 0, default: 50, th: "…", en: "…" }],
}
```

Field types are `number`, `range`, `choice`, `multichoice`, `text` and `table`. A table has either `fixedRows` (for example the read and write rows for TPS) or `addRows: true` (for example the server list). `showIf` hides a field unless a sibling field has a given value. The comment at the top of `questions.js` lists every option.

Rules for edits:

- Give every question and option both `th` and `en`. `npm test` fails when a string is missing in either language.
- Keep the `id` of an existing question stable. Saved sessions and exports refer to it.
- Questions that feed the sizing are mapped in `SIZING_SOURCES` in `js/session.js`. If you rename a field there, update its `path`.
- Quest XP, confidence and the reveal lock update on their own.

## Change assumptions

The SA can change seven assumptions during the call in the reveal's **Edit assumptions** drawer. The session saves them:

| Assumption | Default |
| --- | --- |
| Compression ratio | 2× |
| Node RAM | 256 GB (128, 256 or 384) |
| Max disk per shard | 4 TB |
| Write volume growth per year | empty: same as data growth |
| Cache fill target | 80% |
| Bytes per index entry | 40 B |
| Nodes per shard, multi-region active | 5 (3 or 5) |

To change a default, or one of the fixed assumptions, edit `DEFAULT_ASSUMPTIONS` in `js/sizing.js`. The fixed assumptions are disk fill target 70%, an index range of 0.8× to 1.5×, a 24 h oplog window, a 0.1 TB oplog floor, a 50% WiredTiger cache share, 4,000 operations per core, 12,228 IOPS per node and the vCPU count per RAM tier (16, 32 and 48). The editable defaults come from the same object, so you only change one place. Then run `npm test`. The reference case in `tests/cases/sizing.cases.js` uses its own pinned assumptions (cache fill target 100%), so it keeps the original brief's result.

The model, per period (Day 1 and Year N):

```text
compressedTB  = dataTB ÷ compression
docs          = dataTB × 10¹² ÷ (docKB × 10³)
indexTB       = docs × (indexCount + 1) × bytesPerEntry ÷ 10¹²   (shown as 0.8× to 1.5×)
oplogTB       = writes × [(1 − insert%) × updateKB + insert% × docKB ÷ compression] × 24 h, min 0.1 TB
provisioned   = (compressedTB + indexTB + oplogTB) ÷ 0.7
workingSet    = indexTB + hotTB
cachePerNode  = 0.5 × (nodeRAM − 1 GB)
usableCache   = cachePerNode × cacheFillTarget
cores         = (peakReads + peakWrites) ÷ 4,000
shardsByDisk  = ceil(provisioned ÷ maxDiskPerShard)
shardsByRam   = ceil(workingSet ÷ usableCache)
shardsByCpu   = ceil(cores ÷ vCPUperNode)
shardsByIops  = ceil(peakWrites ÷ iopsPerNode)
shards        = max(shardsByDisk, shardsByRam, shardsByCpu, shardsByIops, 1)   (the highest wins)
nodes         = shards × 3   (multi-region active: 5, or 3 when the setting is 3)
Year N        = data and hot data grow by (1 + growth)^N; peak operations grow by the write growth rate
```

A missing peak uses the average. Peaks come from the `tps` question.

Reference case: 50 TB, 50 KB documents, 20 indexes, 5,000 writes/s, 10% inserts, 2 KB update payload, 1 TB hot data and 256 GB nodes. It gives about 1 billion documents, 0.84 TB of indexes, 39.6 TB provisioned disk and a 1,840 GB working set. With the default 80% cache fill target that is **19 shards × 3 nodes** (Year 3: 32), and the cluster is memory-bound. The brief's original formula, which had no fill target, gave 15 shards. Set the cache fill target to 100% to reproduce it.

### Cross-check and sensitivity

- **Cross-check card.** The quick approximate method from the Atlas sizing tutorial: storage is 50% of raw data, RAM is 10% of raw data, cores are peak operations ÷ 4,000, and IOPS are peak operations × write share (bounded to 5% to 95%). It is checked with the tutorial's worked example in the tests. The card flags a result more than 1.5× or less than 2/3 of the detailed method.
- **Index sensitivity.** A table that re-runs Day 1 with 20, 40, 80 and 120 bytes per entry, and the current value.
- **Shard-size note.** The default of 4 TB per shard stays. The note compares it with 2 TB shards and with the guideline of 2 TB or less of uncompressed data per shard. It adds a line when an RTO is answered, and when point-in-time restore is required.

### Optimize cost

The **Optimize cost** toggle on the reveal replaces the whole result (summary, bars, formulas) with a scenario that has fewer shards but is **not best practice**. It shows a banner, the comparison ("Best practice: 19 shards. Optimized: 14 shards."), and one line per lever with the change, the shards it saves and the risk. It never changes the saved assumptions, and the Markdown export and the print view carry the scenario with the label "Not best practice. Validate with workload testing."

| Lever | What changes | Risk |
| --- | --- | --- |
| Smaller working set | Only 50% of index entries are kept in RAM | More disk reads on cache misses |
| Size on average load | CPU and IOPS use average operations, not peak | No headroom for bursts, failover or resync |
| Higher compression | Compression is at least 3× | Needs proof on real samples |
| Higher disk fill | Disk fill target is at least 85% | Less free space for growth, sync and compaction |

A lever never tightens a value the SA already relaxed further. The scenario shows shard and node counts only, never prices.

## Deploy to GitHub Pages

The site works from any static host as it is. A `.nojekyll` file is in place, so Pages serves the files without processing them.

1. Push the repository to GitHub.
2. Open **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**. Pick `main` and `/ (root)`.
4. Save. The site appears at `https://<user>.github.io/<repo>/`.

All paths are relative, so a project subpath works.

## Privacy

- A Content Security Policy in `index.html` blocks every outside script, style, font, image, frame and connection (`connect-src 'none'`).
- Fonts are system fonts only.
- The session is saved only to `localStorage` under `sdq.session.v1`. Exports are made in the browser as downloads.
- The e2e suite fails if the app requests anything outside the local server.

## Project layout

```text
index.html            shell, CSP, dialog, print root
styles.css            themes, layout, print stylesheet
js/questions.js       quests and questions (content)
js/i18n.js            Thai and English strings
js/sizing.js          computeSizing() (pure)
js/explain.js         formulas with live values, summary lines, assumption rows
js/session.js         session model, sizing inputs, import and export JSON (pure)
js/scoring.js         XP, confidence, quest progress, badges (pure)
js/export.js          export model and Markdown (pure)
js/architecture.js    architecture model and summary rows from the sizing and answers (pure)
js/describe.js        answer formatting for exports
js/format.js, util.js number formatting and small helpers
js/storage.js         the only localStorage access
js/app.js             state cell, rendering, shortcuts
js/ui/                screens and components
js/ui/diagram.js      diagram scenes (pure geometry) and the inline SVG renderer
tests/                cases, Node runner, browser pages, e2e driver
spec.md               decisions and the reasons for them
```
