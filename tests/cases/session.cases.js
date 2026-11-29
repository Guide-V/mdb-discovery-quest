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
  setNote,
  setScreen,
  setStatus,
  relevantSources,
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

  test("the reference case via session defaults is memory-bound with 19 shards (80% cache fill)", (a) => {
    const { inputs, assumptions } = toSizingInputs(createSession());
    const result = computeSizing(inputs, assumptions);
    a.equal(result.day1.shards, 19);
    a.equal(result.binding, "memory");
  });

  test("peak reads and writes feed sizing; a missing peak stays null so the average is used", (a) => {
    const none = toSizingInputs(createSession());
    a.equal(none.inputs.readPeak ?? null, null, "no read peak");
    a.equal(none.inputs.writePeak ?? null, null, "no write peak");
    a.equal(none.sources.writePeak.source, "assumed");
    let s = answer(createSession(), "tps", "confirmed", ["ops", "write", "peak"], 9000);
    s = setFieldValue(s, "tps", ["ops", "read", "peak"], 12000);
    const { inputs, sources } = toSizingInputs(s);
    a.equal(inputs.writePeak, 9000);
    a.equal(inputs.readPeak, 12000);
    a.equal(sources.writePeak.source, "confirmed");
  });

  test("relevant sources show the peaks and hide the unused average reads", (a) => {
    const keys = relevantSources(toSizingInputs(createSession()).sources).map((x) => x.key);
    a.ok(keys.includes("readPeak") && keys.includes("writePeak"), "peaks shown");
    a.ok(!keys.includes("readAvg"), "average reads hidden");
  });

  test("new sessions carry the cache fill target and index entry size", (a) => {
    const { assumptions } = createSession();
    a.equal(assumptions.cacheFillTarget, 0.8);
    a.equal(assumptions.indexBytesPerEntry, 40);
    a.equal(assumptions.multiRegionNodesPerShard, 5);
  });

  test("the multi-region node setting survives sanitize and flows into sizing", (a) => {
    const s = sanitizeSession({ ...createSession(), assumptions: { multiRegionNodesPerShard: 3 } });
    a.equal(s.assumptions.multiRegionNodesPerShard, 3);
    const withDr = answer(setAssumption(createSession(), "multiRegionNodesPerShard", 3), "rpo_rto", "confirmed", ["dr"], "multi_region_active");
    const { inputs, assumptions } = toSizingInputs(withDr);
    a.equal(computeSizing(inputs, assumptions).day1.nodesPerShard, 3);
    a.equal(sanitizeSession({ ...createSession(), assumptions: {} }).assumptions.multiRegionNodesPerShard, 5, "old export gets the default");
  });

  test("sanitize keeps the new assumptions and falls back for old exports", (a) => {
    const s = sanitizeSession({ ...createSession(), assumptions: { cacheFillTarget: 0.9, indexBytesPerEntry: "x" } });
    a.equal(s.assumptions.cacheFillTarget, 0.9);
    a.equal(s.assumptions.indexBytesPerEntry, 40, "bad value falls back");
    const old = sanitizeSession({ ...createSession(), assumptions: { compressionRatio: 3 } });
    a.equal(old.assumptions.cacheFillTarget, 0.8, "missing key gets the default");
  });

  const reveal = (session) => {
    const { inputs, assumptions } = toSizingInputs(session);
    return computeSizing(inputs, assumptions);
  };

  test("shard size caveat: above 2 TB per shard, compare with 2 TB shards and the backup rule", (a) => {
    const s = createSession();
    const caveats = sizingCaveats(s, [], reveal(s));
    const note = caveats.find((c) => c.key === "shardDisk");
    a.ok(note, "shardDisk present");
    a.deepEqual(note.vars, { max: 4, now: 10, alt: 20, backup: 25 }, "10 shards by disk now; 20 at 2 TB; 25 by the 2 TB uncompressed rule");
    a.equal(caveats.some((c) => c.key === "shardDiskRto"), false, "no RTO answered");
    a.equal(sizingCaveats(s, []).length, 0, "no caveat without a result");
  });

  test("shard size caveat: an answered RTO and a PITR requirement add their own notes", (a) => {
    let s = answer(createSession(), "rpo_rto", "confirmed", ["rtoMin"], 30);
    s = answer(s, "backup", "confirmed", ["pitr"], "yes");
    const caveats = sizingCaveats(s, [], reveal(s));
    a.deepEqual(caveats.find((c) => c.key === "shardDiskRto").vars, { rto: 30 });
    a.ok(caveats.some((c) => c.key === "shardDiskPitr"), "pitr");
    const followUp = setStatus(s, "rpo_rto", "followup");
    a.equal(sizingCaveats(followUp, [], reveal(followUp)).some((c) => c.key === "shardDiskRto"), false, "follow-up RTO is not used");
  });

  test("shard size caveat disappears at 2 TB per shard or below", (a) => {
    const s = setAssumption(createSession(), "maxDiskPerShardTB", 2);
    a.equal(sizingCaveats(s, [], reveal(s)).some((c) => c.key.startsWith("shardDisk")), false);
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

  test("a note is stored per question, without changing its status or value", (a) => {
    let s = answer(createSession(), "doc_size", "estimate", ["kb"], 30);
    s = setNote(s, "doc_size", "Customer said LOBs are stored outside the table.");
    a.equal(answerOf(s, "doc_size").note, "Customer said LOBs are stored outside the table.");
    a.equal(answerOf(s, "doc_size").status, "estimate", "status kept");
    a.equal(valueOf(s, questionById("doc_size")).kb, 30, "value kept");
    a.equal(answerOf(s, "index_count").note, undefined, "other questions untouched");
  });

  test("a note on an unanswered question does not answer it", (a) => {
    const s = setNote(createSession(), "doc_size", "Ask the DBA about this.");
    a.equal(answerOf(s, "doc_size").status, null);
    a.equal(followUps(s).length, 0, "no follow-up is created");
  });

  test("an empty note removes itself, and notes keep line breaks and Thai text", (a) => {
    let s = setNote(createSession(), "growth", "บรรทัดแรก\nบรรทัดสอง");
    a.equal(answerOf(s, "growth").note, "บรรทัดแรก\nบรรทัดสอง");
    s = setNote(s, "growth", "");
    a.equal("note" in answerOf(s, "growth"), false, "key removed");
    a.equal(setNote(createSession(), "nope", "x").answers.nope, undefined, "unknown question ignored");
  });

  test("notes survive sanitize and import, and non-text notes are dropped", (a) => {
    const raw = { ...createSession(), answers: { doc_size: { status: "confirmed", note: "keep me" }, growth: { status: "confirmed", note: 42 } } };
    const s = sanitizeSession(raw);
    a.equal(s.answers.doc_size.note, "keep me");
    a.equal("note" in s.answers.growth, false, "number rejected");
    const imported = parseImport(JSON.stringify({ app: "sizing-discovery-quest", session: raw }));
    a.equal(imported.session.answers.doc_size.note, "keep me");
  });

  test("setNote never mutates the previous session", (a) => {
    const s = createSession();
    const before = JSON.stringify(s);
    setNote(s, "doc_size", "text");
    a.equal(JSON.stringify(s), before);
  });
};
