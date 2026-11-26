import {
  answerOf,
  createSession,
  followUps,
  parseImport,
  sanitizeSession,
  setAnswerField,
  setAssumption,
  setFieldValue,
  setFollowUpField,
  setScreen,
  setStatus,
  sizingCaveats,
  startTimer,
  pauseTimer,
  timerElapsed,
  toSizingInputs,
  valueOf,
  visibleFields,
} from "../../js/session.js";
import { questionById } from "../../js/questions.js";
import { computeSizing } from "../../js/sizing.js";

const answer = (session, id, status, path, value) => {
  const withValue = path ? setFieldValue(session, id, path, value) : session;
  return setStatus(withValue, id, status);
};

export default (test) => {
  test("a new session starts on the briefing in Thai, dark theme", (a) => {
    const s = createSession();
    a.equal(s.version, 1);
    a.equal(s.lang, "th");
    a.equal(s.theme, "dark");
    a.equal(s.screen.name, "briefing");
    a.deepEqual(s.answers, {});
  });

  test("values merge question defaults with stored edits", (a) => {
    const s = createSession();
    a.equal(valueOf(s, questionById("data_total")).tb, 50);
    const edited = setFieldValue(s, "data_total", ["tb"], 80);
    a.equal(valueOf(edited, questionById("data_total")).tb, 80);
    a.equal(valueOf(s, questionById("data_total")).tb, 50, "original unchanged");
  });

  test("editing a value marks an unanswered question as confirmed", (a) => {
    const s = setFieldValue(createSession(), "doc_size", ["kb"], 30);
    a.equal(answerOf(s, "doc_size").status, "confirmed");
    const est = setFieldValue(setStatus(createSession(), "doc_size", "estimate"), "doc_size", ["kb"], 30);
    a.equal(answerOf(est, "doc_size").status, "estimate", "keeps an explicit status");
  });

  test("editing a table cell keeps the default rows", (a) => {
    const s = setFieldValue(createSession(), "current_servers", ["servers", 1, "vcpu"], 16);
    const rows = valueOf(s, questionById("current_servers")).servers;
    a.equal(rows.length, 2);
    a.equal(rows[0].engine, "oracle");
    a.equal(rows[1].vcpu, 16);
  });

  test("showIf hides fields until the controlling choice matches", (a) => {
    const q = questionById("hot_data");
    const tbMode = visibleFields(q, valueOf(createSession(), q)).map((f) => f.key);
    a.deepEqual(tbMode, ["mode", "tb"]);
    const s = setFieldValue(createSession(), "hot_data", ["mode"], "window");
    a.deepEqual(visibleFields(q, valueOf(s, q)).map((f) => f.key), ["mode", "window"]);
  });

  test("sizing inputs use defaults and mark them as assumed when unanswered", (a) => {
    const { inputs, sources } = toSizingInputs(createSession());
    a.equal(inputs.dataTB, 50);
    a.equal(inputs.writeAvg, 5000);
    a.deepEqual(inputs.hot, { mode: "tb", tb: 1 });
    a.equal(sources.dataTB.source, "assumed");
  });

  test("the reference case via session defaults is memory-bound with 15 shards", (a) => {
    const { inputs, assumptions } = toSizingInputs(createSession());
    const result = computeSizing(inputs, assumptions);
    a.equal(result.day1.shards, 15);
    a.equal(result.binding, "memory");
  });

  test("confirmed and estimate answers feed sizing; follow-ups fall back to defaults", (a) => {
    let s = answer(createSession(), "data_total", "estimate", ["tb"], 120);
    s = answer(s, "doc_size", "followup", ["kb"], 5);
    const { inputs, sources } = toSizingInputs(s);
    a.equal(inputs.dataTB, 120);
    a.equal(sources.dataTB.source, "estimate");
    a.equal(inputs.docKB, 50, "follow-up ignores the typed value");
    a.equal(sources.docKB.source, "assumed");
  });

  test("hot data as a window carries the retention years", (a) => {
    let s = answer(createSession(), "hot_data", "confirmed", ["mode"], "window");
    s = setFieldValue(s, "hot_data", ["window"], 90);
    s = answer(s, "retention", "confirmed", ["years"], 7);
    a.deepEqual(toSizingInputs(s).inputs.hot, { mode: "window", days: 90, retentionYears: 7 });
  });

  test("multi-region DR flows into the sizing inputs", (a) => {
    const s = answer(createSession(), "rpo_rto", "confirmed", ["dr"], "multi_region_active");
    a.equal(toSizingInputs(s).inputs.drMode, "multi_region_active");
  });

  test("follow-up list has unknown items and promised evidence, in question order", (a) => {
    let s = setStatus(createSession(), "tps", "followup");
    s = setAnswerField(s, "tps", "owner", "Somchai (DBA)");
    s = setAnswerField(s, "tps", "evidence", true);
    s = answer(s, "schema_evidence", "confirmed", ["share"], "yes_later");
    const items = followUps(s);
    a.deepEqual(items.map((i) => `${i.questionId}:${i.kind}`), ["schema_evidence:evidence", "tps:followup", "tps:evidence"]);
    a.equal(items[1].owner, "Somchai (DBA)");
  });

  test("follow-up owner and due date edit the right fields", (a) => {
    let s = setStatus(createSession(), "growth", "followup");
    s = setFollowUpField(s, "growth", "followup", "due", "2026-12-01");
    s = setAnswerField(s, "tps", "evidence", true);
    s = setFollowUpField(s, "tps", "evidence", "owner", "Nok");
    a.equal(answerOf(s, "growth").due, "2026-12-01");
    a.equal(answerOf(s, "tps").evidenceOwner, "Nok");
  });

  test("caveats report data scope, archive and capped hot data", (a) => {
    let s = answer(createSession(), "data_total", "confirmed", ["scope"], "includes_indexes_logs");
    s = answer(s, "retention", "confirmed", ["archive"], "yes_after_2y");
    a.deepEqual(sizingCaveats(s, ["hot_capped"]), [
      { key: "scope", vars: {} },
      { key: "archive", vars: { n: 2 } },
      { key: "hotCapped", vars: {} },
    ]);
  });

  test("timer accumulates across start and pause", (a) => {
    let s = startTimer(createSession(), 1000);
    a.equal(timerElapsed(s.timer, 6000), 5000);
    s = pauseTimer(s, 6000);
    a.equal(timerElapsed(s.timer, 99999), 5000, "paused");
    s = startTimer(s, 10000);
    a.equal(timerElapsed(s.timer, 12000), 7000);
  });

  test("assumptions accept numbers and null for write growth", (a) => {
    let s = setAssumption(createSession(), "nodeRamGB", 384);
    s = setAssumption(s, "writeGrowthPct", null);
    a.equal(s.assumptions.nodeRamGB, 384);
    a.equal(s.assumptions.writeGrowthPct, null);
  });

  test("updates never mutate the previous session", (a) => {
    const s = createSession();
    const before = JSON.stringify(s);
    setStatus(setFieldValue(setScreen(s, { name: "map" }), "tps", ["ops", "read", "peak"], 9000), "tps", "estimate");
    a.equal(JSON.stringify(s), before);
  });

  test("sanitize drops unknown questions, bad statuses and bad screens", (a) => {
    const raw = {
      version: 1,
      meta: { customer: "ACME", project: 7 },
      lang: "fr",
      theme: "neon",
      screen: { name: "quest", questId: "nope", index: 99 },
      answers: { data_total: { status: "confirmed", value: { tb: 10 } }, bogus: { status: "confirmed" }, growth: { status: "maybe" } },
      assumptions: { compressionRatio: "3", nodeRamGB: 128, evil: 1 },
      timer: { elapsedMs: 5000, runningSince: 123 },
    };
    const s = sanitizeSession(raw);
    a.equal(s.meta.customer, "ACME");
    a.equal(s.meta.project, "7");
    a.equal(s.lang, "th");
    a.equal(s.theme, "dark");
    a.equal(s.screen.name, "map");
    a.deepEqual(Object.keys(s.answers), ["data_total", "growth"]);
    a.equal(s.answers.growth.status, null);
    a.equal(s.assumptions.compressionRatio, 2, "string rejected");
    a.equal(s.assumptions.nodeRamGB, 128);
    a.equal("evil" in s.assumptions, false);
    a.equal(s.timer.runningSince, null, "timer paused on import");
  });

  test("a valid quest screen survives sanitize", (a) => {
    const s = sanitizeSession({ ...createSession(), screen: { name: "quest", questId: "workload", index: 2 } });
    a.deepEqual(s.screen, { name: "quest", questId: "workload", index: 2 });
  });

  test("parseImport accepts an export wrapper and rejects junk", (a) => {
    const wrapped = JSON.stringify({ app: "sizing-discovery-quest", session: createSession() });
    a.equal(parseImport(wrapped).ok, true);
    a.equal(parseImport("not json").ok, false);
    a.equal(parseImport(JSON.stringify({ version: 2 })).ok, false);
  });
};
