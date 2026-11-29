import { exportFileName, exportModel, mdCell, toMarkdown } from "../../js/export.js";
import { QUESTIONS } from "../../js/questions.js";
import { createSession, setAnswerField, setFieldValue, setMeta, setNote, setStatus } from "../../js/session.js";
import { deepFreeze } from "../../js/util.js";

const NOW = Date.UTC(2026, 10, 26, 9, 30);
const REVEAL_QUESTS = ["landscape", "workload", "growth"];

const fill = (session, entries) => entries.reduce((s, [id, path, value]) => setFieldValue(s, id, path, value), session);

// The reference sizing case (tests/cases/sizing.cases.js) entered as answers, with quests 1 to 3 complete.
const referenceSession = () => {
  const handled = QUESTIONS.filter((q) => REVEAL_QUESTS.includes(q.quest)).reduce((s, q) => setStatus(s, q.id, "confirmed"), createSession());
  return fill(handled, [
    ["data_total", ["tb"], 50],
    ["hot_data", ["mode"], "tb"],
    ["hot_data", ["tb"], 1],
    ["doc_size", ["kb"], 50],
    ["index_count", ["count"], 20],
    ["tps", ["ops", "write", "avg"], 5000],
    ["write_type", ["insertPct"], 10],
    ["write_type", ["payloadKB"], 2],
    ["growth", ["pct"], 20],
    ["horizon", ["years"], 3],
  ]);
};

const sampleSession = () => {
  let s = setMeta(setMeta(createSession(), "customer", "ACME Bank"), "attendees", "Somchai, DBA\nNok, Architect");
  s = setFieldValue(s, "data_total", ["tb"], 80);
  s = setStatus(setFieldValue(s, "doc_size", ["kb"], 30), "doc_size", "estimate");
  s = setAnswerField(setStatus(s, "index_count", "followup"), "index_count", "owner", "Somchai");
  s = setAnswerField(s, "index_count", "due", "2026-12-03");
  s = setFieldValue(s, "current_servers", ["servers", 0, "role"], "OLTP | prod");
  return deepFreeze(s);
};

export default (test) => {
  test("Markdown lists every question with its id, in English and Thai", (a) => {
    for (const lang of ["en", "th"]) {
      const md = toMarkdown({ ...sampleSession(), lang }, NOW);
      QUESTIONS.forEach((q) => {
        a.ok(md.includes(q[lang]), `${lang} title of ${q.id}`);
        a.ok(md.includes(`\`${q.id}\``), `${lang} id of ${q.id}`);
      });
    }
  });

  test("each question shows its status, and answers only when given", (a) => {
    const model = exportModel({ ...sampleSession(), lang: "en" }, NOW);
    const q = (id) => model.quests.flatMap((x) => x.questions).find((x) => x.id === id);
    a.equal(q("data_total").status, "confirmed");
    a.equal(q("doc_size").status, "estimate");
    a.equal(q("index_count").status, "followup");
    a.equal(q("index_count").owner, "Somchai");
    a.equal(q("retention").status, "unanswered");
    a.deepEqual(q("retention").fields, [], "no default values shown as answers");
    a.ok(q("data_total").fields.some((f) => f.text === "80 TB"), "answer value");
  });

  test("Markdown escapes table cells and keeps the customer header", (a) => {
    const md = toMarkdown({ ...sampleSession(), lang: "en" }, NOW);
    a.ok(md.startsWith("# Sizing discovery summary"), "title first");
    a.ok(md.includes("ACME Bank"), "customer");
    a.ok(md.includes("OLTP \\| prod"), "pipe escaped in a table cell");
    a.equal(mdCell("a|b\nc"), "a\\|b<br>c");
    a.ok(md.includes("2026-11-26"), "generated date");
  });

  test("sizing section carries the reference ballpark and every assumption", (a) => {
    const md = toMarkdown({ ...referenceSession(), lang: "en" }, NOW);
    a.ok(md.includes("Day 1: 19 shards × 3 nodes × 256 GB"), "day 1");
    a.ok(md.includes("Memory-bound"), "binding");
    a.ok(md.includes("Ballpark only."), "disclaimer");
    a.ok(md.includes("20% (same as data growth)"), "write growth assumption");
    a.ok(md.includes("ceil(1,840 GB ÷ 102 GB)"), "formula with live values");
    a.ok(!md.includes("Quests 1 to 3 are not complete"), "no incomplete note");
    a.ok(md.includes("Cache fill target"), "new assumption row");
    a.ok(md.includes("shardsByCpu"), "CPU formula");
  });

  test("sizing section carries the cross-check, the index sensitivity and the shard-size note", (a) => {
    const md = toMarkdown({ ...referenceSession(), lang: "en" }, NOW);
    a.ok(md.includes("Cross-check: quick approximate method"), "cross-check title");
    a.ok(md.includes("Quick method: 20 shards. Detailed method: 19 shards."), "totals");
    a.ok(md.includes("`storageTB = dataTB × 50%`"), "quick formula");
    a.ok(md.includes("What if index entries are bigger?"), "sensitivity title");
    a.ok(/\| 80 B \| 1\.68 TB \| \d+ \|/.test(md), "sensitivity row");
    a.ok(md.includes("4 TB per shard"), "shard size note");
    const th = toMarkdown({ ...referenceSession(), lang: "th" }, NOW);
    a.ok(th.includes("Quick method"), "Thai keeps the method name");
  });

  test("export carries the optimize-cost scenario, labelled as not best practice", (a) => {
    const md = toMarkdown({ ...referenceSession(), lang: "en" }, NOW);
    a.ok(md.includes("Optimize cost scenario"), "heading");
    a.ok(md.includes("Not best practice. Validate with workload testing."), "label");
    a.ok(md.includes("Best practice: 19 shards. Optimized: 14 shards."), "comparison");
    a.ok(md.includes("Only 50% of index entries are kept in RAM"), "lever change");
    a.ok(md.includes("Saves 5 shards on day 1 and 7 in year 3"), "lever saving");
    const th = toMarkdown({ ...referenceSession(), lang: "th" }, NOW);
    a.ok(!th.includes("cost.lever") && !th.includes("cost.risk"), "Thai keys resolved");
  });

  test("the optimize-cost model has a summary and four levers", (a) => {
    const { optimize } = exportModel({ ...referenceSession(), lang: "en" }, NOW).sizing;
    a.equal(optimize.levers.length, 4);
    a.ok(optimize.summary.day1.startsWith("Day 1: 14 shards"), optimize.summary.day1);
    a.ok(optimize.warning.includes("Not best practice"));
  });

  test("the export model exposes cross-check and sensitivity rows", (a) => {
    const { sizing } = exportModel({ ...referenceSession(), lang: "en" }, NOW);
    a.equal(sizing.crossCheck.rows.length, 4);
    a.equal(sizing.sensitivity.rows.length, 4);
    a.ok(sizing.summary.shardsNeed.includes("CPU"), "summary names every dimension");
  });

  test("an incomplete session says the sizing uses defaults", (a) => {
    const md = toMarkdown({ ...sampleSession(), lang: "en" }, NOW);
    a.ok(md.includes("Quests 1 to 3 are not complete"), "incomplete note");
  });

  test("follow-ups list owner and due date, or Unassigned", (a) => {
    const model = exportModel({ ...sampleSession(), lang: "en" }, NOW);
    const index = model.followUps.find((f) => f.questionId === "index_count");
    a.equal(index.owner, "Somchai");
    a.equal(index.due, "2026-12-03");
    const md = toMarkdown({ ...setStatus(sampleSession(), "growth", "followup"), lang: "en" }, NOW);
    a.ok(/\| Annual data growth %\. \| Unknown \| Unassigned \|/.test(md), "unassigned follow-up row");
  });

  test("no prices or currency anywhere in the export", (a) => {
    const md = toMarkdown({ ...referenceSession(), lang: "en" }, NOW) + toMarkdown({ ...referenceSession(), lang: "th" }, NOW);
    a.ok(!/[$€£฿]|USD|THB|price|discount|ราคา|ส่วนลด/i.test(md), "no prices");
  });

  test("file names use the customer and call date, with a safe fallback", (a) => {
    const s = setMeta(setMeta(createSession(), "customer", "ACME Bank / Thailand"), "callDate", "2026-11-20");
    a.equal(exportFileName(s, "md", NOW), "sizing-discovery-acme-bank-thailand-2026-11-20.md");
    a.equal(exportFileName(createSession(), "json", NOW), "sizing-discovery-session-2026-11-26.json");
  });

  test("notes are exported for answered and unanswered questions, with line breaks", (a) => {
    let s = setNote(sampleSession(), "data_total", "Includes the archive DB.\nConfirm with Nok.");
    s = setNote(s, "retention", "Not asked yet, but they mentioned 7 years.");
    const model = exportModel({ ...s, lang: "en" }, NOW);
    const q = (id) => model.quests.flatMap((x) => x.questions).find((x) => x.id === id);
    a.equal(q("data_total").note, "Includes the archive DB.\nConfirm with Nok.");
    a.equal(q("retention").status, "unanswered");
    a.equal(q("retention").note, "Not asked yet, but they mentioned 7 years.");
    a.equal(q("doc_size").note, "", "no note by default");
    const md = toMarkdown({ ...s, lang: "en" }, NOW);
    a.ok(md.includes("- Notes: Includes the archive DB.\n  Confirm with Nok."), "multi-line note indented under the list item");
    a.ok(md.includes("- Notes: Not asked yet, but they mentioned 7 years."), "note on an unanswered question");
    const th = toMarkdown({ ...s, lang: "th" }, NOW);
    a.ok(th.includes("Includes the archive DB."), "Thai export keeps the note text");
    a.ok(!th.includes("md.note"), "label resolved");
  });

  test("no Notes line appears for questions without notes", (a) => {
    const md = toMarkdown({ ...sampleSession(), lang: "en" }, NOW);
    a.ok(!md.includes("- Notes:"), "no empty notes");
  });
};
