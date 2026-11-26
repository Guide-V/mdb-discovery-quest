import { exportFileName, exportModel, mdCell, toMarkdown } from "../../js/export.js";
import { QUESTIONS } from "../../js/questions.js";
import { createSession, setAnswerField, setFieldValue, setMeta, setStatus } from "../../js/session.js";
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
    a.ok(md.includes("Day 1: 15 shards × 3 nodes × 256 GB"), "day 1");
    a.ok(md.includes("Memory-bound"), "binding");
    a.ok(md.includes("Ballpark only."), "disclaimer");
    a.ok(md.includes("20% (same as data growth)"), "write growth assumption");
    a.ok(md.includes("ceil(1,840 GB ÷ 127.5 GB)"), "formula with live values");
    a.ok(!md.includes("Quests 1 to 3 are not complete"), "no incomplete note");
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
};
