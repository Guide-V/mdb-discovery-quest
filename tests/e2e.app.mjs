// App-level browser checks, run by tests/e2e.mjs in each browser.

import { QUESTIONS, QUESTS } from "../js/questions.js";

const js = (strings, ...values) => strings.reduce((acc, s, i) => acc + s + (i < values.length ? JSON.stringify(values[i]) : ""), "");

const click = (b, selector) => b.evaluate(js`(() => { const el = document.querySelector(${selector}); if (!el) throw new Error("missing " + ${selector}); el.click(); return true; })()`);
const type = (b, selector, value) =>
  b.evaluate(js`(() => { const el = document.querySelector(${selector}); if (!el) throw new Error("missing " + ${selector}); el.focus(); el.value = ${value}; el.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
const change = (b, selector, value) =>
  b.evaluate(js`(() => { const el = document.querySelector(${selector}); if (!el) throw new Error("missing " + ${selector}); el.focus(); el.value = ${value}; el.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
const text = (b, selector) => b.evaluate(js`document.querySelector(${selector})?.textContent ?? null`);
const stored = (b) => b.evaluate(`JSON.parse(localStorage.getItem("sdq.session.v1"))`);

const fresh = async (b, origin) => {
  await b.goto(`${origin}/index.html`);
  await b.evaluate(`localStorage.clear()`);
  await b.reload();
  await b.waitFor(`document.querySelector(".brand-name") !== null`);
};

const expect = (cond, message) => {
  if (!cond) throw new Error(message);
};

const seed = async (b, origin, session) => {
  await b.goto(`${origin}/index.html`);
  await b.evaluate(`localStorage.setItem("sdq.session.v1", ${JSON.stringify(JSON.stringify(session))})`);
  await b.reload();
  await b.waitFor(`document.querySelector(".brand-name") !== null`);
};

const baseSession = (overrides = {}) => ({
  version: 1,
  meta: { customer: "ACME", project: "Core", callDate: "2026-11-26", attendees: "Somchai" },
  lang: "en",
  theme: "dark",
  screen: { name: "map" },
  answers: {},
  assumptions: { compressionRatio: 2, nodeRamGB: 256, maxDiskPerShardTB: 4, writeGrowthPct: null, cacheFillTarget: 0.8, indexBytesPerEntry: 40 },
  timer: { elapsedMs: 0, runningSince: null },
  ...overrides,
});

const completeFirstThree = Object.fromEntries(
  QUESTIONS.filter((q) => ["landscape", "workload", "growth"].includes(q.quest)).map((q) => [q.id, { status: "confirmed" }]),
);

// The reference sizing case from tests/cases/sizing.cases.js, entered as answers.
const referenceAnswers = {
  ...completeFirstThree,
  data_total: { status: "confirmed", value: { tb: 50, scope: "data_only" } },
  hot_data: { status: "confirmed", value: { mode: "tb", tb: 1 } },
  doc_size: { status: "confirmed", value: { kb: 50 } },
  index_count: { status: "confirmed", value: { count: 20 } },
  tps: { status: "confirmed", value: { ops: { read: { avg: 5000, peak: 12000 }, write: { avg: 5000, peak: 9000 } } } },
  write_type: { status: "confirmed", value: { insertPct: 10, payloadKB: 2 } },
  growth: { status: "confirmed", value: { pct: 20 } },
  horizon: { status: "confirmed", value: { years: 3 } },
};

// Relative luminance contrast of each element's text against its composited background.
const CONTRAST_PROBE = `(() => {
  const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r, g, b, a }; };
  const over = (top, under) => ({ r: top.r * top.a + under.r * (1 - top.a), g: top.g * top.a + under.g * (1 - top.a), b: top.b * top.a + under.b * (1 - top.a), a: 1 });
  const bgOf = (el) => { const layers = []; for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a > 0) { layers.push(c); if (c.a >= 1) break; } } return layers.reverse().reduce((acc, c) => over(c, acc), { r: 255, g: 255, b: 255, a: 1 }); };
  const lum = ({ r, g, b }) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((acc, v, i) => acc + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  const SELECTORS = ["body", ".stat-label", ".gauge-value", ".xp-max", ".nav-button", ".nav-button[aria-current=page]", ".button.primary", ".button.ghost", ".eyebrow", ".lead", ".quest-summary", ".quest-xp", ".status-pill", ".status-complete", ".status-in_progress", ".field-label", ".num-input", ".text-input", ".unit", ".pill span", ".status-xp", ".xp-chip", ".q-hint", ".q-counter", ".disclaimer", ".verdict", ".binding-pill", ".summary-big", ".calc", ".formula", ".source-tag", ".kind-tag", ".legend li", ".bar-total", ".presenter-notes"];
  return SELECTORS.flatMap((sel) => [...document.querySelectorAll(sel)].slice(0, 3).map((el) => {
    const cs = getComputedStyle(el);
    if (cs.visibility === "hidden" || cs.display === "none" || !el.textContent.trim()) return null;
    const fg = parse(cs.color);
    const bg = bgOf(el);
    const size = parseFloat(cs.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(cs.fontWeight) >= 700);
    return { sel, ratio: Math.round(ratio(over(fg, bg), bg) * 100) / 100, need: large ? 3 : 4.5 };
  })).filter(Boolean);
})()`;

const contrastFailures = async (b) => (await b.evaluate(CONTRAST_PROBE)).filter((r) => r.ratio < r.need);

// Diagram labels against the shape they sit on (the card for loose labels), and
// shape borders and lines against the card behind the diagram (3:1 for non-text).
const diagramProbe = (rootSelector) => `(() => {
  const parse = (c) => { const m = c.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const [r, g, b, a = 1] = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r, g, b, a }; };
  const lum = ({ r, g, b }) => [r, g, b].map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }).reduce((acc, v, i) => acc + v * [0.2126, 0.7152, 0.0722][i], 0);
  const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
  const canvasOf = (el) => { for (let n = el; n; n = n.parentElement) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a >= 1) return c; } return { r: 255, g: 255, b: 255, a: 1 }; };
  return [...document.querySelectorAll(${JSON.stringify(rootSelector)})].flatMap((svg) => {
    const canvas = canvasOf(svg);
    const labels = [...svg.querySelectorAll("text")].filter((el) => el.textContent.trim()).map((el) => {
      const group = el.closest("g.dg-node, g.dg-boundary, g.dg-legend");
      const shape = group?.querySelector(".dg-shape");
      const bg = shape ? parse(getComputedStyle(shape).fill) : canvas;
      return { sel: el.getAttribute("class") + " " + el.textContent.trim().slice(0, 24), ratio: Math.round(ratio(parse(getComputedStyle(el).fill), bg) * 100) / 100, need: 4.5 };
    });
    const strokes = [...svg.querySelectorAll(".dg-boundary .dg-shape, .dg-line")].map((el) => ({ sel: "stroke " + el.getAttribute("class"), ratio: Math.round(ratio(parse(getComputedStyle(el).stroke), canvas) * 100) / 100, need: 3 }));
    return [...labels, ...strokes];
  });
})()`;

const diagramFailures = async (b, rootSelector) => (await b.evaluate(diagramProbe(rootSelector))).filter((r) => r.ratio < r.need);

const clickNode = (b, node) => b.evaluate(js`(() => { const el = document.querySelector('[data-node=' + ${node} + ']'); if (!el) throw new Error("missing node " + ${node}); el.dispatchEvent(new MouseEvent("click", { bubbles: true })); return true; })()`);
const nodeTitle = (b, node) => text(b, `[data-node="${node}"] .dg-title`);
const lastShardTitle = (b) => b.evaluate(`[...document.querySelectorAll('[data-node^="shard-"]:not([data-node="shard-gap"]) .dg-title')].at(-1)?.textContent ?? null`);
const ARCH_QUESTIONS = ["deployment_pref", "rpo_rto", "backup", "analytics", "latency_sla", "retention", "consolidation", "non_prod", "current_servers", "cutover"];

export const APP_CHECKS = [
  {
    name: "app boots in Thai with no errors and removes the boot notice",
    run: async (b, origin) => {
      await fresh(b, origin);
      const state = await b.evaluate(`({ lang: document.documentElement.lang, theme: document.documentElement.dataset.theme, notice: !!document.getElementById("boot-notice"), h1: document.querySelector("main h1")?.textContent })`);
      expect(state.lang === "th", `lang ${state.lang}`);
      expect(state.theme === "dark", `theme ${state.theme}`);
      expect(!state.notice, "boot notice still present");
      expect(state.h1 === "Mission briefing", `h1 ${state.h1}`);
    },
  },
  {
    name: "briefing, quest answers, Enter for next, and refresh restores the exact screen",
    run: async (b, origin) => {
      await fresh(b, origin);
      await type(b, "#meta-customer", "ACME Bank");
      await type(b, "#meta-attendees", "Somchai, DBA\nNok, Architect");
      await click(b, "#start-mission");
      await b.waitFor(`document.querySelector(".quest-grid") !== null`);
      expect((await b.evaluate(`document.querySelectorAll(".quest-card").length`)) === 5, "five quest cards");
      await click(b, "#open-landscape");
      await b.waitFor(`document.getElementById("f-data_total-tb") !== null`);
      await type(b, "#f-data_total-tb", "80");
      await click(b, "#status-data_total-estimate");
      await b.evaluate(`document.querySelector("main h1").focus()`);
      await b.key("Enter", "Enter", { keyCode: 13 });
      await b.waitFor(`document.getElementById("f-hot_data-mode-0") !== null`);
      const before = await stored(b);
      expect(before.answers.data_total.status === "estimate", "estimate saved");
      expect(before.answers.data_total.value.tb === 80, "value saved");
      expect(before.screen.index === 1, `index ${before.screen.index}`);
      await b.reload();
      await b.waitFor(`document.querySelector(".question-screen") !== null`);
      const after = await b.evaluate(`({ title: document.querySelector(".q-title").textContent, customer: document.querySelector(".brand-customer")?.textContent })`);
      expect(after.title === QUESTIONS.find((q) => q.id === "hot_data").th, `restored title ${after.title}`);
      expect(after.customer === "ACME Bank", "customer restored");
      await click(b, "#q-back");
      await b.waitFor(`document.getElementById("f-data_total-tb") !== null`);
      expect((await b.evaluate(`document.getElementById("f-data_total-tb").value`)) === "80", "typed value restored");
      expect(await b.evaluate(`document.getElementById("status-data_total-estimate").checked`), "status restored");
    },
  },
  {
    name: "language toggle switches instantly and keeps answers",
    run: async (b, origin) => {
      await fresh(b, origin);
      await click(b, "#start-mission");
      await click(b, "#open-workload");
      await b.waitFor(`document.getElementById("f-tps-ops-write-peak") !== null`);
      await type(b, "#f-tps-ops-write-peak", "12,000");
      await click(b, "#lang-toggle");
      const state = await b.evaluate(`({ lang: document.documentElement.lang, title: document.querySelector(".q-title").textContent, peak: document.getElementById("f-tps-ops-write-peak").value })`);
      expect(state.lang === "en", `lang ${state.lang}`);
      expect(state.title === QUESTIONS.find((q) => q.id === "tps").en, `title ${state.title}`);
      expect(state.peak === "12,000", `peak ${state.peak}`);
      expect((await stored(b)).answers.tps.value.ops.write.peak === 12000, "stored peak");
    },
  },
  {
    name: "all 20 questions render in Thai and English",
    run: async (b, origin) => {
      await fresh(b, origin);
      await click(b, "#start-mission");
      let seen = 0;
      for (const lang of ["th", "en"]) {
        if (lang === "en") await click(b, "#lang-toggle");
        for (const quest of QUESTS) {
          await click(b, "#nav-map");
          await click(b, `#open-${quest.id}`);
          const questions = QUESTIONS.filter((q) => q.quest === quest.id);
          for (const [i, q] of questions.entries()) {
            await b.waitFor(js`document.querySelector(".q-title")?.textContent === ${q[lang]}`);
            const fields = await b.evaluate(`document.querySelectorAll(".fields .field").length`);
            expect(fields > 0, `${q.id} has no fields`);
            expect(await b.evaluate(js`document.getElementById(${`note-${q.id}`})?.tagName === "TEXTAREA"`), `${q.id} has no note box`);
            seen += 1;
            if (i < questions.length - 1) await click(b, "#q-next");
          }
        }
      }
      expect(seen === 40, `saw ${seen}`);
      return `${seen / 2} questions × 2 languages`;
    },
  },
  {
    name: "notes: every question has a note box that saves, keeps line breaks, restores and exports",
    run: async (b, origin) => {
      await seed(b, origin, baseSession({ screen: { name: "quest", questId: "landscape", index: 0 }, answers: referenceAnswers }));
      await b.waitFor(`document.getElementById("note-data_total") !== null`);
      await type(b, "#note-data_total", "Includes the archive DB.");
      await b.evaluate(`document.getElementById("note-data_total").focus()`);
      await b.key("Enter", "Enter", { keyCode: 13 });
      await new Promise((r) => setTimeout(r, 200));
      expect((await stored(b)).screen.index === 0, "Enter inside a note does not go to the next question");
      await type(b, "#note-data_total", "Includes the archive DB.\nConfirm with Nok.");
      let saved = await stored(b);
      expect(saved.answers.data_total.note === "Includes the archive DB.\nConfirm with Nok.", "note saved with its line break");
      expect(saved.answers.data_total.status === "confirmed", "status untouched");

      await click(b, "#status-data_total-estimate");
      await b.waitFor(`document.getElementById("status-data_total-estimate").checked`);
      expect((await b.evaluate(`document.getElementById("note-data_total").value`)).includes("Confirm with Nok."), "note survives a re-render");
      await b.reload();
      await b.waitFor(`document.getElementById("note-data_total") !== null`);
      expect((await b.evaluate(`document.getElementById("note-data_total").value`)).startsWith("Includes the archive DB."), "note restored after refresh");

      await type(b, "#note-data_total", "");
      saved = await stored(b);
      expect(!("note" in saved.answers.data_total), "an empty note is removed");
      await type(b, "#note-data_total", "Only a note, no answer yet.");
      await click(b, "#q-next");
      await b.waitFor(`document.getElementById("note-hot_data") !== null`);
      expect((await b.evaluate(`document.getElementById("note-hot_data").value`)) === "", "the next question starts with an empty note");
      return "typed, kept across re-render and refresh, cleared when empty";
    },
  },
  {
    name: "notes: Markdown and print carry the notes",
    run: async (b, origin) => {
      const answers = { ...referenceAnswers, data_total: { ...referenceAnswers.data_total, note: "Includes the archive DB.\nConfirm with Nok." }, retention: { note: "Not asked yet." } };
      await seed(b, origin, baseSession({ screen: { name: "wrapup" }, answers }));
      await b.page.send("Page.setDownloadBehavior", { behavior: "deny" }).catch(() => null);
      await b.evaluate(`(() => { window.__files = []; const make = URL.createObjectURL; URL.createObjectURL = (blob) => { window.__files.push(blob); return make(blob); }; return true; })()`);
      await click(b, "#export-md");
      const [md] = await b.evaluate(`Promise.all(window.__files.map((f) => f.text()))`);
      expect(md.includes("- Notes: Includes the archive DB.\n  Confirm with Nok."), "Markdown note");
      expect(md.includes("- Notes: Not asked yet."), "note on an unanswered question");
      await b.evaluate(`window.dispatchEvent(new Event("beforeprint"))`);
      const printed = await text(b, "#print-root");
      expect(printed.includes("Notes: Includes the archive DB.") && printed.includes("Confirm with Nok.") && printed.includes("Notes: Not asked yet."), "print view carries the notes");
      return "Markdown and print carry both notes";
    },
  },
  {
    name: "follow-up asks for an owner; tables add rows; reset clears after confirm",
    run: async (b, origin) => {
      await fresh(b, origin);
      await click(b, "#start-mission");
      await click(b, "#open-growth");
      await click(b, "#q-next");
      await click(b, "#q-next");
      await b.waitFor(`document.getElementById("f-current_servers-servers-add") !== null`);
      await click(b, "#f-current_servers-servers-add");
      await b.waitFor(`document.querySelectorAll(".data-table.is-rows tbody tr").length === 3`);
      await click(b, "#status-current_servers-followup");
      await b.waitFor(`document.activeElement?.id === "owner-current_servers"`);
      await type(b, "#owner-current_servers", "Nok");
      const s = await stored(b);
      expect(s.answers.current_servers.owner === "Nok", "owner saved");
      expect(s.answers.current_servers.value.servers.length === 3, "row added");
      await click(b, "#reset-session");
      await b.waitFor(`document.getElementById("confirm-dialog").open`);
      await click(b, "#confirm-dialog [data-action=confirm]");
      await b.waitFor(`document.querySelector("main h1")?.textContent === "Mission briefing"`);
      expect(Object.keys((await stored(b)).answers).length === 0, "answers cleared");
    },
  },
  {
    name: "XP, confidence gauge and badge toast react to answers",
    run: async (b, origin) => {
      await seed(b, origin, baseSession({ screen: { name: "quest", questId: "landscape", index: 0 } }));
      await click(b, "#status-data_total-confirmed");
      await b.waitFor(`document.querySelector(".gauge-value").textContent === "8%"`);
      await b.waitFor(`document.querySelector(".xp-value").textContent === "10"`, 2000);
      await click(b, "#q-next");
      await click(b, "#status-hot_data-estimate");
      await b.waitFor(`[...document.querySelectorAll(".toast")].some((t) => t.textContent.includes("Hot Data Hunter"))`);
      const toast = await b.evaluate(`(() => { const t = [...document.querySelectorAll(".toast")].find((x) => x.textContent.includes("Hot Data Hunter")); return parseFloat(getComputedStyle(t).animationDuration) * 1000; })()`);
      expect(toast <= 400, `toast animation ${toast} ms`);
      expect(await b.evaluate(`document.querySelectorAll(".badge-chip.is-earned").length === 1`), "one badge lit");
      expect((await text(b, ".xp-chip")) === "5 / 10 XP", "estimate gives 5 XP");
      return `toast animates in ${toast} ms`;
    },
  },
  {
    name: "call timer starts and pauses",
    run: async (b, origin) => {
      await seed(b, origin, baseSession());
      await click(b, "#timer-toggle");
      await new Promise((r) => setTimeout(r, 1400));
      const running = await text(b, "#timer-text");
      expect(running.startsWith("00:01"), `running ${running}`);
      await click(b, "#timer-toggle");
      const paused = await text(b, "#timer-text");
      await new Promise((r) => setTimeout(r, 1100));
      expect((await text(b, "#timer-text")) === paused, "timer paused");
      expect(running.endsWith("/ 45:00"), "45-minute call");
    },
  },
  {
    name: "presenter mode: P shows notes, R skips to the reveal, hidden after refresh",
    run: async (b, origin) => {
      await seed(b, origin, baseSession({ screen: { name: "quest", questId: "landscape", index: 1 } }));
      expect(!(await b.evaluate(`!!document.querySelector(".presenter-notes, .impact-chip")`)), "customer view is clean");
      await b.key("p", "KeyP");
      await b.waitFor(`document.querySelector(".presenter-notes") !== null`);
      const notes = await text(b, ".presenter-notes");
      expect(notes.includes("hotTB") && notes.includes("High impact"), `notes ${notes}`);
      await b.key("r", "KeyR");
      await b.waitFor(`document.querySelector(".screen.reveal") !== null`);
      await b.reload();
      await b.waitFor(`document.querySelector(".brand-name") !== null`);
      expect(!(await b.evaluate(`!!document.querySelector(".presenter-pill")`)), "presenter off after refresh");
    },
  },
  {
    name: "reveal stays locked until quests 1 to 3 are done and links to the open questions",
    run: async (b, origin) => {
      await seed(b, origin, baseSession({ screen: { name: "reveal" } }));
      const open = QUESTIONS.filter((q) => ["landscape", "workload", "growth"].includes(q.quest)).length;
      expect((await text(b, "main h1")) === "Sizing is locked", "locked heading");
      expect((await b.evaluate(`document.querySelectorAll(".open-list li").length`)) === open, `${open} open questions listed`);
      expect(!(await b.evaluate(`!!document.getElementById("preview-reveal")`)), "no preview without presenter mode");
      await click(b, ".open-list li:nth-child(2) button");
      await b.waitFor(`document.getElementById("f-hot_data-mode-0") !== null`);
    },
  },
  {
    name: "reveal shows the reference sizing, with no prices, and updates live",
    run: async (b, origin) => {
      await seed(b, origin, baseSession({ screen: { name: "reveal" }, answers: referenceAnswers }));
      await b.waitFor(`document.getElementById("summary-day1") !== null`);
      expect((await text(b, "#summary-day1")) === "Day 1: 19 shards × 3 nodes × 256 GB", `day 1 ${await text(b, "#summary-day1")}`);
      expect((await text(b, "#binding-label")).includes("Memory-bound"), "memory-bound");
      const body = await b.evaluate(`document.body.innerText`);
      expect(!/[$€£฿]|USD|THB|price|discount|ราคา|ส่วนลด/i.test(body), "no prices on the page");

      await click(b, "#ram-384");
      await b.waitFor(`document.getElementById("summary-day1").textContent.includes("384 GB")`);
      expect((await text(b, "#summary-day1")) === "Day 1: 13 shards × 3 nodes × 384 GB", `384 ${await text(b, "#summary-day1")}`);
      await b.reload();
      await b.waitFor(`document.getElementById("ram-384")?.checked === true`);

      await click(b, "#open-assumptions");
      await b.waitFor(`document.activeElement?.id === "drawer-title"`);
      await change(b, "#assume-compressionRatio", "4");
      await b.waitFor(`document.querySelector('.formula-list [data-id="compressedTB"]').textContent.includes("12.5 TB")`);
      expect((await stored(b)).assumptions.compressionRatio === 4, "compression saved");
      await b.key("Escape", "Escape");
      await b.waitFor(`document.querySelector(".drawer") === null && document.activeElement?.id === "open-assumptions"`);

      await click(b, "#period-horizon");
      await b.waitFor(`document.querySelector(".reveal-details h2").textContent.includes("Year 3")`);
      const lines = await b.evaluate(`document.querySelectorAll(".formula-list li").length`);
      expect(lines >= 15, `formula lines ${lines}`);
      return "19 shards × 3 nodes × 256 GB, then 13 at 384 GB";
    },
  },
  {
    name: "follow-up panel edits owner and due date inline and keeps focus",
    run: async (b, origin) => {
      const answers = { ...referenceAnswers, tps: { ...referenceAnswers.tps, status: "followup" }, schema_evidence: { status: "confirmed", value: { share: "yes_later" } } };
      await seed(b, origin, baseSession({ screen: { name: "wrapup" }, answers }));
      expect((await b.evaluate(`document.querySelectorAll(".followup-table tbody tr").length`)) === 2, "one unknown and one evidence row");
      await type(b, "#fu-tps-followup-owner", "Nok");
      await type(b, "#fu-tps-followup-due", "2026-12-05");
      await type(b, "#fu-schema_evidence-evidence-owner", "Somchai");
      const s = await stored(b);
      expect(s.answers.tps.owner === "Nok" && s.answers.tps.due === "2026-12-05", "follow-up saved");
      expect(s.answers.schema_evidence.evidenceOwner === "Somchai", "evidence owner saved");
      expect((await b.evaluate(`document.activeElement?.id`)) === "fu-schema_evidence-evidence-owner", "focus kept while typing");
      await b.reload();
      await b.waitFor(`document.getElementById("fu-tps-followup-owner")?.value === "Nok"`);
    },
  },
  {
    name: "reveal: cross-check, index sensitivity, cache fill and bytes per entry are editable",
    run: async (b, origin) => {
      await seed(b, origin, baseSession({ screen: { name: "reveal" }, answers: referenceAnswers }));
      await b.waitFor(`document.getElementById("crosscheck-card") !== null`);
      expect((await text(b, "#crosscheck-total")) === "Quick method: 20 shards. Detailed method: 19 shards.", `cross-check ${await text(b, "#crosscheck-total")}`);
      expect((await b.evaluate(`document.querySelectorAll("#sensitivity-card tbody tr").length`)) === 4, "four sensitivity rows");
      expect((await b.evaluate(`document.querySelectorAll("#crosscheck-card tbody tr").length`)) === 4, "four cross-check rows");

      await click(b, "#open-assumptions");
      await b.waitFor(`document.activeElement?.id === "drawer-title"`);
      expect((await b.evaluate(`document.getElementById("assume-cacheFillTarget").value`)) === "80", "fill target shows as a percentage");
      await change(b, "#assume-cacheFillTarget", "100");
      await b.waitFor(`document.getElementById("summary-day1").textContent.includes("15 shards")`);
      expect((await stored(b)).assumptions.cacheFillTarget === 1, "fill target saved as a fraction");
      await change(b, "#assume-indexBytesPerEntry", "80");
      await b.waitFor(`document.querySelector('.formula-list [data-id="indexTB"]').textContent.includes("1.68 TB")`);
      expect((await stored(b)).assumptions.indexBytesPerEntry === 80, "bytes per entry saved");
      const cpuIops = await b.evaluate(`!!document.querySelector('.formula-list [data-id="shardsByCpu"]') && !!document.querySelector('.formula-list [data-id="shardsByIops"]')`);
      expect(cpuIops, "CPU and IOPS formulas are listed");
      return "cross-check 20 vs 19; fill target 100% gives 15; 80 B entries gives 1.68 TB of indexes";
    },
  },
  {
    name: "multi-region active: the drawer switches between 5 and 3 nodes per shard",
    run: async (b, origin) => {
      const answers = { ...referenceAnswers, rpo_rto: { status: "confirmed", value: { dr: "multi_region_active" } } };
      await seed(b, origin, baseSession({ screen: { name: "reveal" }, answers }));
      await b.waitFor(`document.getElementById("summary-day1") !== null`);
      expect((await text(b, "#summary-day1")) === "Day 1: 19 shards × 5 nodes × 256 GB", `default ${await text(b, "#summary-day1")}`);
      await click(b, "#open-assumptions");
      await b.waitFor(`document.activeElement?.id === "drawer-title"`);
      expect(await b.evaluate(`document.getElementById("drawer-nodes-5")?.checked === true`), "5 is selected by default");
      await click(b, "#drawer-nodes-3");
      await b.waitFor(`document.getElementById("summary-day1").textContent.includes("× 3 nodes")`);
      expect((await text(b, "#summary-day1")) === "Day 1: 19 shards × 3 nodes × 256 GB", "3 nodes per shard");
      expect((await stored(b)).assumptions.multiRegionNodesPerShard === 3, "setting saved");
      await b.reload();
      await b.waitFor(`document.getElementById("summary-day1").textContent.includes("× 3 nodes")`);
      return "5 nodes by default, 3 after the switch, kept after a refresh";
    },
  },
  {
    name: "optimize cost: toggle replaces the result, labels it, and lists a risk per lever",
    run: async (b, origin) => {
      await seed(b, origin, baseSession({ screen: { name: "reveal" }, answers: referenceAnswers }));
      await b.waitFor(`document.getElementById("mode-cost") !== null`);
      expect((await b.evaluate(`document.getElementById("cost-banner")`)) === null, "no banner in best practice mode");
      await click(b, "#mode-cost");
      await b.waitFor(`document.getElementById("cost-banner") !== null`);
      expect((await text(b, "#cost-banner")).includes("Not best practice. Validate with workload testing."), "banner");
      expect((await text(b, "#summary-day1")) === "Day 1: 14 shards × 3 nodes × 256 GB", `cost day 1 ${await text(b, "#summary-day1")}`);
      expect((await text(b, "#cost-compare")) === "Best practice: 19 shards. Optimized: 14 shards.", "comparison");
      expect((await b.evaluate(`document.querySelectorAll("#cost-card tbody tr").length`)) === 4, "one row per lever");
      const risks = await b.evaluate(`[...document.querySelectorAll("#cost-card tbody tr")].map((r) => r.lastElementChild.textContent.trim().length)`);
      expect(risks.every((n) => n > 20), "each lever has a risk");
      const body = await b.evaluate(`document.body.innerText`);
      expect(!/[$€£฿]|USD|THB|price|discount|ราคา|ส่วนลด/i.test(body), "no prices in cost mode");
      expect((await b.evaluate(`document.querySelector('.formula-list [data-id="workingSetTB"]').textContent`)).includes("indexInRamFraction"), "formulas follow the optimized scenario");
      await click(b, "#mode-best");
      await b.waitFor(`document.getElementById("cost-banner") === null`);
      expect((await text(b, "#summary-day1")) === "Day 1: 19 shards × 3 nodes × 256 GB", "back to best practice");
      expect((await stored(b)).assumptions.compressionRatio === 2, "the toggle never changes saved assumptions");
      return "19 shards best practice, 14 optimized, four risks listed";
    },
  },
  {
    name: "architecture stays locked until quests 1 to 3 are done and links to the open questions",
    run: async (b, origin) => {
      await seed(b, origin, baseSession({ screen: { name: "architecture" } }));
      expect((await text(b, "main h1")) === "Architecture is locked", "locked heading");
      expect(await b.evaluate(`document.querySelector("#nav-architecture .icon") !== null`), "nav item present");
      expect(!(await b.evaluate(`!!document.getElementById("preview-architecture")`)), "no preview without presenter mode");
      await click(b, ".open-list li:nth-child(2) button");
      await b.waitFor(`document.getElementById("f-hot_data-mode-0") !== null`);
    },
  },
  {
    name: "architecture diagram follows the sizing: Day 1, Year N, cost mode and the two views",
    run: async (b, origin) => {
      await seed(b, origin, baseSession({ screen: { name: "architecture", preview: false }, answers: referenceAnswers }));
      await b.waitFor(`document.querySelector("#diagram-card svg.diagram") !== null`);
      expect((await lastShardTitle(b)) === "Shard 19", `last shard ${await lastShardTitle(b)}`);
      expect((await text(b, '[data-node="shard-gap"] .dg-text')) === "16 more shards", "collapsed shards");
      expect(await b.evaluate(`document.querySelector("#diagram-card svg").getAttribute("aria-label").includes("19 shards")`), "alt text names the shards");

      await click(b, "#period-horizon");
      await b.waitFor(`[...document.querySelectorAll('[data-node^="shard-"]:not([data-node="shard-gap"]) .dg-title')].at(-1)?.textContent === "Shard 32"`);
      await click(b, "#mode-cost");
      await b.waitFor(`[...document.querySelectorAll('[data-node^="shard-"]:not([data-node="shard-gap"]) .dg-title')].at(-1)?.textContent === "Shard 25"`);
      expect(await b.evaluate(`document.getElementById("cost-banner") !== null`), "cost banner");
      await click(b, "#period-day1");
      await b.waitFor(`[...document.querySelectorAll('[data-node^="shard-"]:not([data-node="shard-gap"]) .dg-title')].at(-1)?.textContent === "Shard 14"`);
      await click(b, "#mode-best");
      await b.waitFor(`[...document.querySelectorAll('[data-node^="shard-"]:not([data-node="shard-gap"]) .dg-title')].at(-1)?.textContent === "Shard 19"`);

      const rows = await b.evaluate(`[...document.querySelectorAll("#arch-summary tbody tr")].map((r) => r.textContent)`);
      expect(rows.length >= 5 && rows.some((r) => r.startsWith("Shards") && r.includes("19")), `summary rows ${rows.join(" | ")}`);

      await click(b, "#arch-view-migration");
      await b.waitFor(`document.querySelector('[data-node="cutover"]') !== null`);
      expect((await nodeTitle(b, "target")) === "MongoDB cluster", "target box");
      expect((await text(b, '[data-node="target"]')).includes("19 shards × 3 nodes"), "target numbers");
      expect(await b.evaluate(`document.querySelector('[data-node="source-oracle"]') !== null && document.querySelector('[data-node="source-mssql"]') !== null`), "assumed sources drawn");

      const body = await b.evaluate(`document.body.innerText`);
      expect(!/[$€£฿]|USD|THB|price|discount|ราคา|ส่วนลด/i.test(body), "no prices on the page");
      return "19 → 32 (Year 3) → 25 (cost, Year 3) → 14 (cost, Day 1) → 19";
    },
  },
  {
    name: "architecture diagram boxes open their question with the mouse and the keyboard",
    run: async (b, origin) => {
      await seed(b, origin, baseSession({ screen: { name: "architecture", preview: false }, answers: referenceAnswers }));
      await click(b, "#arch-view-migration");
      await b.waitFor(`document.querySelector('[data-node="cutover"].is-link') !== null`);
      expect(await b.evaluate(`document.querySelector('[data-node="cutover"]').getAttribute("tabindex") === "0" && document.querySelector('[data-node="cutover"]').getAttribute("role") === "link"`), "focusable link");
      await clickNode(b, "cutover");
      await b.waitFor(`document.querySelector(".question-screen") !== null`);
      expect((await text(b, ".q-title")) === QUESTIONS.find((q) => q.id === "cutover").en, "cutover question opened");
      await click(b, "#nav-architecture");
      await b.waitFor(`document.querySelector("#diagram-card") !== null`);
      await click(b, "#arch-view-migration");
      await b.waitFor(`document.querySelector('[data-node="source-oracle"].is-link') !== null`);
      await b.evaluate(`(() => { const el = document.querySelector('[data-node="source-oracle"]'); el.focus(); el.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); return true; })()`);
      await b.waitFor(`document.querySelector(".question-screen") !== null`);
      expect((await text(b, ".q-title")) === QUESTIONS.find((q) => q.id === "current_servers").en, "servers question opened by Enter");
    },
  },
  {
    name: "architecture: open questions are listed with links and the screen renders in Thai",
    run: async (b, origin) => {
      await seed(b, origin, baseSession({ lang: "th", screen: { name: "architecture", preview: false }, answers: referenceAnswers }));
      await b.waitFor(`document.querySelector("#diagram-card svg.diagram") !== null`);
      expect((await b.evaluate(`document.querySelectorAll("#arch-open li").length`)) === ARCH_QUESTIONS.filter((id) => !(id in referenceAnswers)).length, "open questions listed");
      const labels = await b.evaluate(`[...document.querySelectorAll("#diagram-card text")].map((t) => t.textContent).join(" ")`);
      expect(labels.includes("แอปพลิเคชัน") && !labels.includes("arch."), "Thai labels resolved");
      await click(b, "#arch-open li:first-child button");
      await b.waitFor(`document.querySelector(".question-screen") !== null`);
    },
  },
  {
    name: "print view carries both diagrams and the topology table in the light palette",
    run: async (b, origin) => {
      await seed(b, origin, baseSession({ theme: "dark", screen: { name: "wrapup" }, answers: referenceAnswers }));
      await b.evaluate(`window.dispatchEvent(new Event("beforeprint"))`);
      const svgs = await b.evaluate(`[...document.querySelectorAll("#print-root svg.diagram.is-light")].map((s) => s.getAttribute("aria-label"))`);
      expect(svgs.length === 2, `diagrams in print: ${svgs.length}`);
      expect(svgs[0].includes("19 shards") && svgs[1].includes("Oracle"), `print labels ${svgs}`);
      const ids = await b.evaluate(`[...document.querySelectorAll("#print-root marker")].map((m) => m.id)`);
      expect(new Set(ids).size === ids.length && ids.every((id) => id.startsWith("pd-")), "print markers have their own ids");
      expect(await b.evaluate(`document.querySelectorAll("#print-root .arch-table tbody tr").length >= 5`), "topology table in print");
      expect(!(await b.evaluate(`!!document.querySelector("#print-root .is-link")`)), "no links in print");
      await b.page.send("Emulation.setEmulatedMedia", { media: "print" });
      const fails = await diagramFailures(b, "#print-root svg.diagram");
      const fit = await b.evaluate(`(() => { const r = document.querySelector("#print-root svg.diagram").getBoundingClientRect(); const p = document.getElementById("print-root").getBoundingClientRect(); return r.width <= p.width + 1 && r.width > 300; })()`);
      await b.page.send("Emulation.setEmulatedMedia", { media: "" });
      expect(fails.length === 0, `print diagram contrast: ${fails.map((f) => `${f.sel} ${f.ratio}`).join(", ")}`);
      expect(fit, "print diagram fits the page width");
    },
  },
  {
    name: "Markdown and JSON exports stay in the browser; JSON import round-trips",
    run: async (b, origin) => {
      await seed(b, origin, baseSession({ screen: { name: "wrapup" }, answers: referenceAnswers }));
      await b.page.send("Page.setDownloadBehavior", { behavior: "deny" }).catch(() => null);
      await b.evaluate(`(() => { window.__files = []; const make = URL.createObjectURL; URL.createObjectURL = (blob) => { window.__files.push(blob); return make(blob); }; document.addEventListener("click", (e) => { const a = e.target.closest?.("a[download]"); if (a) window.__names = [...(window.__names ?? []), a.download]; }, true); return true; })()`);
      await click(b, "#export-md");
      await click(b, "#export-json");
      const [md, json] = await b.evaluate(`Promise.all(window.__files.map((f) => f.text()))`);
      const names = await b.evaluate(`window.__names`);
      const missing = QUESTIONS.filter((q) => !md.includes(`\`${q.id}\``) || !md.includes(q.en)).map((q) => q.id);
      expect(missing.length === 0, `Markdown misses ${missing.join(", ")}`);
      expect(md.includes("Day 1: 19 shards × 3 nodes × 256 GB"), "Markdown carries the sizing");
      expect(md.includes("Optimize cost scenario") && md.includes("Not best practice. Validate with workload testing."), "Markdown carries the labelled cost scenario");
      expect(md.includes("Cross-check: quick approximate method") && md.includes("What if index entries are bigger?"), "Markdown carries the cross-check and sensitivity");
      expect(names[0] === "sizing-discovery-acme-2026-11-26.md" && names[1].endsWith(".json"), `names ${names}`);

      const exported = JSON.parse(json);
      expect(exported.app === "sizing-discovery-quest" && exported.session.answers.data_total.value.tb === 50, "JSON holds the session");
      exported.session.meta.customer = "Imported Co";
      await b.evaluate(js`(() => { const input = document.querySelector(".import-control input[type=file]"); const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(exported)}], "s.json", { type: "application/json" })); input.files = dt.files; input.dispatchEvent(new Event("change", { bubbles: true })); return true; })()`);
      await b.waitFor(`document.getElementById("confirm-dialog").open`);
      await click(b, "#confirm-dialog [data-action=confirm]");
      await b.waitFor(`document.querySelector(".brand-customer")?.textContent === "Imported Co"`);
      expect((await stored(b)).answers.data_total.value.tb === 50, "answers imported");
      return `${md.split("\n").length} Markdown lines`;
    },
  },
  {
    name: "print view holds every question and hides the app chrome",
    run: async (b, origin) => {
      await seed(b, origin, baseSession({ screen: { name: "wrapup" }, answers: referenceAnswers }));
      await b.evaluate(`window.dispatchEvent(new Event("beforeprint"))`);
      const printed = await text(b, "#print-root");
      const missing = QUESTIONS.filter((q) => !printed.includes(`(${q.id})`)).map((q) => q.id);
      expect(missing.length === 0, `print misses ${missing.join(", ")}`);
      await b.page.send("Emulation.setEmulatedMedia", { media: "print" });
      const shown = await b.evaluate(`({ main: getComputedStyle(document.getElementById("main")).display, header: getComputedStyle(document.getElementById("app-header")).display, print: getComputedStyle(document.getElementById("print-root")).display })`);
      await b.page.send("Emulation.setEmulatedMedia", { media: "" });
      expect(shown.main === "none" && shown.header === "none" && shown.print === "block", `print media ${JSON.stringify(shown)}`);
    },
  },
  {
    name: "every animation and transition is 400 ms or less",
    run: async (b, origin) => {
      await seed(b, origin, baseSession());
      const slow = await b.evaluate(`(() => {
        const ms = (v) => v.split(",").map((s) => (s.trim().endsWith("ms") ? parseFloat(s) : parseFloat(s) * 1000));
        const out = [];
        for (const sheet of document.styleSheets) for (const rule of sheet.cssRules) {
          const walk = (r) => { if (r.cssRules) [...r.cssRules].forEach(walk); if (!r.style) return;
            for (const prop of ["transition-duration", "animation-duration"]) { const v = r.style.getPropertyValue(prop); if (v && ms(v).some((x) => x > 400)) out.push(r.selectorText + " " + prop + " " + v); } };
          walk(rule);
        }
        return out;
      })()`);
      expect(slow.length === 0, `slow: ${slow.join("; ")}`);
    },
  },
  {
    name: "reduced motion shows XP at once and stops toast motion",
    run: async (b, origin) => {
      await b.page.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
      await seed(b, origin, baseSession({ screen: { name: "quest", questId: "landscape", index: 1 } }));
      await click(b, "#status-hot_data-confirmed");
      expect((await text(b, ".xp-value")) === "10", "XP shown at once");
      const toast = await b.evaluate(`parseFloat(getComputedStyle(document.querySelector(".toast")).animationDuration) * 1000`);
      expect(toast < 1, `toast animation ${toast} ms`);
    },
  },
  {
    name: "WCAG AA text contrast in dark and light themes",
    run: async (b, origin) => {
      const screens = [
        { name: "map" },
        { name: "quest", questId: "workload", index: 0 },
        { name: "reveal", preview: false },
        { name: "architecture", preview: false },
        { name: "wrapup" },
      ];
      let probes = 0;
      for (const theme of ["dark", "light"]) {
        for (const screen of screens) {
          const answers = { ...completeFirstThree, tps: { status: "followup", owner: "Nok", evidence: true } };
          await seed(b, origin, baseSession({ theme, screen, answers }));
          await b.key("p", "KeyP");
          await b.waitFor(`document.documentElement.dataset.theme === ${JSON.stringify(theme)}`);
          const results = await b.evaluate(CONTRAST_PROBE);
          probes += results.length;
          const fails = await contrastFailures(b);
          expect(fails.length === 0, `${theme} ${screen.name}: ${fails.map((f) => `${f.sel} ${f.ratio}`).join(", ")}`);
          if (screen.name === "architecture") {
            for (const view of ["arch-view-target", "arch-view-migration"]) {
              await click(b, `#${view}`);
              const shapes = await b.evaluate(diagramProbe("#diagram-card svg.diagram"));
              probes += shapes.length;
              const bad = shapes.filter((r) => r.ratio < r.need);
              expect(shapes.length > 10 && bad.length === 0, `${theme} ${view} diagram: ${bad.map((f) => `${f.sel} ${f.ratio}`).join(", ")}`);
            }
          }
        }
      }
      return `${probes} text samples`;
    },
  },
];
