import { QUESTIONS, QUESTS } from "../../js/questions.js";
import { STRINGS, t } from "../../js/i18n.js";
import { formatNumber, formatOps, formatTB, parseNumber, formatDuration } from "../../js/format.js";

const TYPES = ["number", "range", "choice", "multichoice", "text", "table"];

export default (test) => {
  test("there are 5 quests and 20 questions", (a) => {
    a.equal(QUESTS.length, 5);
    a.equal(QUESTIONS.length, 20);
  });

  test("question ids are unique and every question belongs to a quest", (a) => {
    a.equal(new Set(QUESTIONS.map((q) => q.id)).size, QUESTIONS.length, "unique ids");
    const questIds = QUESTS.map((q) => q.id);
    QUESTIONS.forEach((q) => a.ok(questIds.includes(q.quest), `${q.id} quest`));
  });

  test("every question has th, en, hint_th, hint_en and a valid type and weight", (a) => {
    QUESTIONS.forEach((q) => {
      ["th", "en", "hint_th", "hint_en"].forEach((key) => a.ok(typeof q[key] === "string" && q[key].length > 0, `${q.id}.${key}`));
      a.ok(TYPES.includes(q.type), `${q.id}.type`);
      a.ok([1, 3].includes(q.weight), `${q.id}.weight`);
      a.ok(Array.isArray(q.feedsSizing), `${q.id}.feedsSizing`);
      a.ok(q.fields.length > 0, `${q.id}.fields`);
    });
  });

  test("every field and option has th and en labels", (a) => {
    QUESTIONS.forEach((q) =>
      q.fields.forEach((f) => {
        a.ok(TYPES.includes(f.type), `${q.id}.${f.key} type`);
        a.ok(f.th && f.en, `${q.id}.${f.key} labels`);
        (f.options ?? []).forEach((o) => a.ok(o.th && o.en, `${q.id}.${f.key}.${o.value}`));
        (f.columns ?? []).forEach((c) => a.ok(c.th && c.en, `${q.id}.${f.key}.${c.key}`));
      }),
    );
  });

  test("total question weight is 38 (9 high impact)", (a) => {
    a.equal(QUESTIONS.reduce((acc, q) => acc + q.weight, 0), 38);
    a.equal(QUESTIONS.filter((q) => q.weight === 3).length, 9);
  });

  test("brief defaults are pre-filled", (a) => {
    const field = (id, key) => QUESTIONS.find((q) => q.id === id).fields.find((f) => f.key === key);
    a.equal(field("data_total", "tb").default, 50);
    a.equal(field("doc_size", "kb").default, 50);
    a.equal(field("index_count", "count").default, 20);
    a.equal(field("growth", "pct").default, 20);
    a.equal(field("horizon", "years").default, 3);
    a.deepEqual(field("tps", "ops").default.write.avg, 5000);
  });

  test("Thai and English UI strings have the same keys", (a) => {
    const en = Object.keys(STRINGS.en).sort();
    const th = Object.keys(STRINGS.th).sort();
    a.deepEqual(th.filter((k) => !en.includes(k)), [], "extra Thai keys");
    a.deepEqual(en.filter((k) => !th.includes(k)), [], "missing Thai keys");
  });

  test("t() fills placeholders and falls back to English", (a) => {
    a.equal(t("en", "stats.answered", { n: 3, total: 20 }), "3 of 20 answered");
    a.equal(t("th", "stats.answered", { n: 3, total: 20 }), "ตอบแล้ว 3 จาก 20");
    a.equal(t("xx", "q.next"), "Next");
  });

  test("numbers use thousands separators and units", (a) => {
    a.equal(formatNumber(1840, "en"), "1,840");
    a.equal(formatNumber(1840, "th"), "1,840");
    a.equal(formatTB(27.6976, "en"), "27.7 TB");
    a.equal(formatTB(0.84, "en"), "0.84 TB");
    a.equal(formatOps(5000, "en"), "5,000 ops/s");
    a.equal(formatNumber(null, "en"), "–");
  });

  test("parseNumber accepts separators and rejects text", (a) => {
    a.equal(parseNumber("5,000"), 5000);
    a.equal(parseNumber(" 1.5 "), 1.5);
    a.equal(parseNumber(""), null);
    a.ok(Number.isNaN(parseNumber("abc")), "NaN for text");
  });

  test("formatDuration shows mm:ss", (a) => {
    a.equal(formatDuration(0), "00:00");
    a.equal(formatDuration(45 * 60 * 1000), "45:00");
    a.equal(formatDuration(61500), "01:01");
  });
};
