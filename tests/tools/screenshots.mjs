// Dev helper: `node tests/tools/screenshots.mjs [chrome|edge]` writes PNGs to tests/.artifacts/.
// Each shot seeds localStorage, reloads, and captures the page.

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { launch } from "./cdp.mjs";
import { startStaticServer } from "./static-server.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const out = join(root, "tests", ".artifacts");
const browser = process.argv[2] ?? "chrome";

const base = (overrides = {}) => ({
  version: 1,
  meta: { customer: "ACME Bank", project: "Core banking migration", callDate: "2026-11-26", attendees: "Somchai, DBA lead\nNok, Enterprise architect" },
  lang: "th",
  theme: "dark",
  screen: { name: "briefing" },
  answers: {},
  assumptions: { compressionRatio: 2, nodeRamGB: 256, maxDiskPerShardTB: 4, writeGrowthPct: null },
  timer: { elapsedMs: 754000, runningSince: null },
  ...overrides,
});

const someAnswers = {
  data_total: { status: "confirmed", value: { tb: 50, scope: "data_only" } },
  hot_data: { status: "estimate", value: { mode: "tb", tb: 1, window: 30 } },
  doc_size: { status: "confirmed", value: { kb: 50 } },
  index_count: { status: "followup", owner: "Somchai", due: "2026-12-03" },
  retention: { status: "confirmed", value: { years: 5, archive: "yes_after_2y" } },
  schema_evidence: { status: "confirmed", value: { share: "yes_later" } },
  tps: { status: "confirmed", evidence: true, value: { ops: { read: { avg: 5000, peak: 12000 }, write: { avg: 5000, peak: 9000 } } } },
  write_type: { status: "estimate", value: { insertPct: 10, payloadKB: 2 } },
  top_queries: { status: "followup", owner: "Nok" },
  analytics: { status: "confirmed", value: { kind: "reporting" } },
  latency_sla: { status: "confirmed", value: { readMs: 10, writeMs: 20, percentile: "p95" } },
  growth: { status: "confirmed", value: { pct: 20 } },
  horizon: { status: "confirmed", value: { years: 3 } },
  current_servers: { status: "estimate", value: { servers: [{ engine: "oracle", role: "OLTP prod", vcpu: 64, ramGB: 512, allocTB: 60, usedTB: 42, peakCpuPct: 70, peakIops: 80000 }, { engine: "mssql", role: "Reporting", vcpu: 32, ramGB: 256 }] } },
};

const SHOTS = [
  ["briefing-dark", base()],
  ["map-dark", base({ screen: { name: "map" }, answers: someAnswers })],
  ["question-number-dark", base({ screen: { name: "quest", questId: "landscape", index: 0 }, answers: someAnswers })],
  ["question-table-dark", base({ screen: { name: "quest", questId: "workload", index: 0 }, answers: someAnswers }), { presenter: true }],
  ["question-rows-dark", base({ screen: { name: "quest", questId: "growth", index: 2 }, answers: someAnswers })],
  ["question-followup-en-dark", base({ lang: "en", screen: { name: "quest", questId: "workload", index: 2 }, answers: someAnswers })],
  ["map-light", base({ theme: "light", lang: "en", screen: { name: "map" }, answers: someAnswers })],
  ["question-light", base({ theme: "light", screen: { name: "quest", questId: "workload", index: 1 }, answers: someAnswers })],
  ["reveal-dark", base({ lang: "en", screen: { name: "reveal", preview: false }, answers: someAnswers })],
  ["reveal-light", base({ theme: "light", screen: { name: "reveal", preview: false }, answers: someAnswers })],
  ["reveal-locked-dark", base({ lang: "en", screen: { name: "reveal" }, answers: { data_total: someAnswers.data_total } }), { presenter: true }],
  ["reveal-cost-dark", base({ lang: "en", screen: { name: "reveal", preview: false }, answers: someAnswers }), { click: "#mode-cost" }],
  ["reveal-cost-light", base({ theme: "light", lang: "en", screen: { name: "reveal", preview: false }, answers: someAnswers }), { click: "#mode-cost" }],
  ["reveal-drawer-dark", base({ lang: "en", screen: { name: "reveal" }, answers: someAnswers }), { click: "#open-assumptions" }],
  ["wrapup-dark", base({ lang: "en", screen: { name: "wrapup" }, answers: someAnswers })],
  ["wrapup-light", base({ theme: "light", screen: { name: "wrapup" }, answers: someAnswers })],
  ["print", base({ screen: { name: "wrapup" }, answers: someAnswers }), { print: true }],
];

const only = process.argv.slice(3);
await mkdir(out, { recursive: true });
const server = await startStaticServer(root);
const b = await launch(browser);
await b.page.send("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });

for (const [name, session, opts = {}] of SHOTS.filter(([n]) => only.length === 0 || only.some((o) => n.includes(o)))) {
  await b.goto(`${server.origin}/index.html`);
  await b.evaluate(`localStorage.setItem("sdq.session.v1", ${JSON.stringify(JSON.stringify(session))})`);
  await b.reload();
  await b.waitFor(`document.querySelector(".brand-name") !== null`);
  if (opts.presenter) await b.key("p", "KeyP");
  if (opts.click) await b.evaluate(`document.querySelector(${JSON.stringify(opts.click)}).click()`);
  if (opts.print) {
    await b.evaluate(`window.dispatchEvent(new Event("beforeprint"))`);
    await b.page.send("Emulation.setEmulatedMedia", { media: "print" });
  }
  await new Promise((r) => setTimeout(r, 500));
  const { data } = await b.page.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true });
  await writeFile(join(out, `${name}.png`), Buffer.from(data, "base64"));
  if (opts.print) await b.page.send("Emulation.setEmulatedMedia", { media: "" });
  console.log(`wrote ${name}.png`);
}

if (b.problems.length) console.log(`console problems:\n  ${b.problems.join("\n  ")}`);
await b.close();
server.close();
