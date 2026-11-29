import { ARCHITECTURE_QUESTIONS, architectureRows, buildArchitecture } from "../../js/architecture.js";
import { QUESTIONS } from "../../js/questions.js";
import { STRINGS } from "../../js/i18n.js";
import { createSession, sanitizeSession, setAssumption, setFieldValue, setScreen, setStatus } from "../../js/session.js";

const REVEAL_QUESTS = ["landscape", "workload", "growth"];

const answer = (session, id, path, value, status = "confirmed") => setStatus(setFieldValue(session, id, path, value), id, status);
const fill = (session, entries) => entries.reduce((s, [id, path, value]) => answer(s, id, path, value), session);

const unlocked = () => QUESTIONS.filter((q) => REVEAL_QUESTS.includes(q.quest)).reduce((s, q) => setStatus(s, q.id, "confirmed"), createSession());

// 1 TB of data with a small hot set fits one replica set.
const small = () =>
  fill(createSession(), [
    ["data_total", ["tb"], 1],
    ["hot_data", ["mode"], "tb"],
    ["hot_data", ["tb"], 0.01],
  ]);

export default (test) => {
  test("the default session is a 19-shard sharded cluster on 256 GB nodes", (a) => {
    const m = buildArchitecture(createSession());
    a.ok(m.ok, "ok");
    a.equal(m.period, "day1");
    a.equal(m.mode, "best");
    a.equal(m.cluster.topology, "sharded");
    a.equal(m.cluster.shards, 19);
    a.equal(m.cluster.nodesPerShard, 3);
    a.equal(m.cluster.nodes, 57);
    a.equal(m.cluster.nodeRamGB, 256);
    a.equal(m.cluster.vcpuPerNode, 32);
    a.approx(m.cluster.diskPerShardTB, m.cluster.provisionedDiskTB / 19, 1e-9);
    a.equal(m.cluster.binding, "memory");
  });

  test("the year N period and the optimize-cost mode change the shard count", (a) => {
    a.equal(buildArchitecture(createSession(), { period: "horizon" }).cluster.shards, 32);
    const cost = buildArchitecture(createSession(), { mode: "cost" });
    a.equal(cost.mode, "cost");
    a.equal(cost.cluster.shards, 14);
    a.equal(buildArchitecture(createSession(), { mode: "cost", period: "horizon" }).cluster.shards, 25, "year 3 saves 7");
    a.equal(buildArchitecture(createSession(), { period: "nonsense" }).period, "day1", "unknown period falls back");
  });

  test("a workload that fits one shard is a single replica set", (a) => {
    const m = buildArchitecture(small());
    a.equal(m.cluster.shards, 1);
    a.equal(m.cluster.topology, "replica_set");
  });

  test("node RAM changes the per-node spec and the vCPU tier", (a) => {
    const m = buildArchitecture(setAssumption(createSession(), "nodeRamGB", 384));
    a.equal(m.cluster.nodeRamGB, 384);
    a.equal(m.cluster.vcpuPerNode, 48);
    a.equal(m.cluster.shards, 13);
  });

  test("platform follows the deployment answer and is flagged as assumed until answered", (a) => {
    const open = buildArchitecture(createSession());
    a.equal(open.platform.kind, "undecided");
    a.equal(open.platform.assumed, true);
    const atlas = buildArchitecture(
      fill(createSession(), [
        ["deployment_pref", ["platform"], "atlas"],
        ["deployment_pref", ["region"], "  Southeast Asia  "],
        ["deployment_pref", ["residency"], "Data stays in Thailand"],
        ["deployment_pref", ["operators"], ["in_house_dba", "partner"]],
      ]),
    );
    a.equal(atlas.platform.kind, "atlas");
    a.equal(atlas.platform.assumed, false);
    a.equal(atlas.platform.region, "Southeast Asia");
    a.equal(atlas.platform.residency, "Data stays in Thailand");
    a.deepEqual(atlas.platform.operators, ["in_house_dba", "partner"]);
    a.equal(buildArchitecture(answer(createSession(), "deployment_pref", ["platform"], "ea")).platform.kind, "ea");
    a.equal(buildArchitecture(answer(createSession(), "deployment_pref", ["platform"], "atlas", "followup")).platform.kind, "undecided", "a follow-up is not an answer");
  });

  test("DR mode, RPO and RTO come from the resilience answer", (a) => {
    const open = buildArchitecture(createSession());
    a.equal(open.resilience.dr, "single_region");
    a.equal(open.resilience.assumed, true);
    a.equal(open.resilience.rpoMin, null);
    const standby = buildArchitecture(fill(createSession(), [["rpo_rto", ["dr"], "dr_region_standby"], ["rpo_rto", ["rpoMin"], 5], ["rpo_rto", ["rtoMin"], 30]]));
    a.equal(standby.resilience.dr, "dr_region_standby");
    a.equal(standby.resilience.assumed, false);
    a.equal(standby.resilience.rpoMin, 5);
    a.equal(standby.resilience.rtoMin, 30);
  });

  test("multi-region active uses the 3 or 5 nodes-per-shard setting", (a) => {
    const base = answer(createSession(), "rpo_rto", ["dr"], "multi_region_active");
    a.equal(buildArchitecture(base).cluster.nodesPerShard, 5);
    a.equal(buildArchitecture(setAssumption(base, "multiRegionNodesPerShard", 3)).cluster.nodesPerShard, 3);
    a.equal(buildArchitecture(setAssumption(base, "multiRegionNodesPerShard", 3)).cluster.nodes, 57);
  });

  test("analytics nodes appear only for reporting or batch workloads", (a) => {
    a.equal(buildArchitecture(createSession()).workload.analytics, null, "unanswered");
    a.equal(buildArchitecture(answer(createSession(), "analytics", ["kind"], "none")).workload.analytics, null, "none");
    a.equal(buildArchitecture(answer(createSession(), "analytics", ["kind"], "reporting")).workload.analytics, "reporting");
    a.equal(buildArchitecture(answer(createSession(), "analytics", ["kind"], "both")).workload.analytics, "both");
  });

  test("latency SLA is carried only when at least one latency is answered", (a) => {
    a.equal(buildArchitecture(createSession()).workload.latency, null);
    const m = buildArchitecture(fill(createSession(), [["latency_sla", ["readMs"], 10], ["latency_sla", ["percentile"], "p99"]]));
    a.deepEqual(m.workload.latency, { readMs: 10, writeMs: null, percentile: "p99" });
  });

  test("backup and PITR are carried when answered", (a) => {
    a.equal(buildArchitecture(createSession()).data.backup, null);
    const yes = buildArchitecture(fill(createSession(), [["backup", ["retentionDays"], 35], ["backup", ["pitr"], "yes"], ["backup", ["pitrDays"], 7]]));
    a.deepEqual(yes.data.backup, { retentionDays: 35, pitr: true, pitrDays: 7 });
    const no = buildArchitecture(fill(createSession(), [["backup", ["retentionDays"], 14], ["backup", ["pitr"], "no"], ["backup", ["pitrDays"], 7]]));
    a.deepEqual(no.data.backup, { retentionDays: 14, pitr: false, pitrDays: null }, "a PITR window is ignored when PITR is not needed");
  });

  test("an archive tier is drawn only when old data can be archived", (a) => {
    a.equal(buildArchitecture(createSession()).data.archiveYears, null);
    a.equal(buildArchitecture(answer(createSession(), "retention", ["archive"], "yes_after_1y")).data.archiveYears, 1);
    a.equal(buildArchitecture(answer(createSession(), "retention", ["archive"], "yes_after_2y")).data.archiveYears, 2);
    a.equal(buildArchitecture(answer(createSession(), "retention", ["archive"], "no")).data.archiveYears, null);
  });

  test("the cluster layout is carried unless it is unknown", (a) => {
    a.equal(buildArchitecture(createSession()).layout, null);
    a.equal(buildArchitecture(answer(createSession(), "consolidation", ["layout"], "per_app")).layout, "per_app");
    a.equal(buildArchitecture(answer(createSession(), "consolidation", ["layout"], "not_sure")).layout, null);
  });

  test("non-prod environments need a name and are listed only when answered", (a) => {
    a.deepEqual(buildArchitecture(createSession()).nonProd, [], "defaults are not answers");
    const m = buildArchitecture(
      answer(createSession(), "non_prod", ["envs"], [
        { env: " UAT ", copies: 1, sizePct: 50 },
        { env: "", copies: 2 },
        { env: "Perf", copies: 1 },
      ]),
    );
    a.deepEqual(m.nonProd, [
      { env: "UAT", copies: 1, sizePct: 50 },
      { env: "Perf", copies: 1, sizePct: null },
    ]);
  });

  test("migration sources default to Oracle and MSSQL, marked as assumed", (a) => {
    const { migration } = buildArchitecture(createSession());
    a.equal(migration.sourcesAssumed, true);
    a.deepEqual(migration.sources.map((s) => s.engine), ["oracle", "mssql"]);
    a.equal(migration.sources[0].servers, null);
  });

  test("migration sources add up servers per engine and skip missing numbers", (a) => {
    const m = buildArchitecture(
      answer(createSession(), "current_servers", ["servers"], [
        { engine: "oracle", vcpu: 32, ramGB: 256, allocTB: 20, usedTB: 12 },
        { engine: "oracle", vcpu: 16, ramGB: 128, allocTB: 10 },
        { engine: "mssql", role: "reporting" },
      ]),
    );
    a.equal(m.migration.sourcesAssumed, false);
    a.deepEqual(m.migration.sources, [
      { engine: "oracle", servers: 2, vcpu: 48, ramGB: 384, allocTB: 30, usedTB: 12 },
      { engine: "mssql", servers: 1, vcpu: null, ramGB: null, allocTB: null, usedTB: null },
    ]);
  });

  test("an empty server list falls back to the assumed sources", (a) => {
    const m = buildArchitecture(answer(createSession(), "current_servers", ["servers"], []));
    a.equal(m.migration.sourcesAssumed, true);
    a.equal(m.migration.sources.length, 2);
  });

  test("CDC is assumed to be unsure until answered; no CDC removes the stream", (a) => {
    const open = buildArchitecture(createSession()).migration;
    a.equal(open.cdc, "unsure");
    a.equal(open.cdcAssumed, true);
    a.equal(open.cutoverHours, null);
    const yes = buildArchitecture(fill(createSession(), [["cutover", ["cdc"], "yes"], ["cutover", ["hours"], 4]])).migration;
    a.equal(yes.cdc, "yes");
    a.equal(yes.cdcAssumed, false);
    a.equal(yes.cutoverHours, 4);
    a.equal(buildArchitecture(answer(createSession(), "cutover", ["cdc"], "no")).migration.cdc, "no");
  });

  test("open assumptions list the diagram questions that are not answered yet", (a) => {
    const open = buildArchitecture(createSession()).openAssumptions;
    a.deepEqual(open, [...ARCHITECTURE_QUESTIONS], "all open on a fresh session");
    const m = buildArchitecture(fill(createSession(), [["rpo_rto", ["dr"], "single_region"], ["backup", ["retentionDays"], 30]]));
    a.ok(!m.openAssumptions.includes("rpo_rto") && !m.openAssumptions.includes("backup"), "answered questions leave the list");
    a.ok(m.openAssumptions.includes("cutover"), "others stay");
    const followUp = buildArchitecture(setStatus(createSession(), "rpo_rto", "followup"));
    a.ok(followUp.openAssumptions.includes("rpo_rto"), "a follow-up stays open");
    a.ok(ARCHITECTURE_QUESTIONS.every((id) => QUESTIONS.some((q) => q.id === id)), "every id is a real question");
  });

  test("the model reports whether quests 1 to 3 are done", (a) => {
    a.equal(buildArchitecture(createSession()).unlocked, false);
    a.equal(buildArchitecture(unlocked()).unlocked, true);
  });

  test("invalid sizing inputs give ok false with the errors and never throw", (a) => {
    const m = buildArchitecture(answer(createSession(), "data_total", ["tb"], 0));
    a.equal(m.ok, false);
    a.ok(m.errors.includes("dataTB"), "error key");
    a.equal(m.cluster, null);
  });

  test("the model is frozen and building it never changes the session", (a) => {
    const s = createSession();
    const before = JSON.stringify(s);
    const m = buildArchitecture(s);
    a.equal(JSON.stringify(s), before);
    a.ok(Object.isFrozen(m) && Object.isFrozen(m.cluster) && Object.isFrozen(m.migration.sources), "frozen");
  });

  test("the screen name survives sanitize, with its preview flag", (a) => {
    a.deepEqual(setScreen(createSession(), { name: "architecture", preview: true }).screen, { name: "architecture", preview: true });
    a.deepEqual(sanitizeSession({ ...createSession(), screen: { name: "architecture", preview: true } }).screen, { name: "architecture", preview: true });
    a.deepEqual(sanitizeSession({ ...createSession(), screen: { name: "architecture", preview: "yes" } }).screen, { name: "architecture", preview: false });
  });

  test("summary rows are labelled in English and Thai and never show raw keys or prices", (a) => {
    const s = fill(unlocked(), [
      ["deployment_pref", ["platform"], "atlas"],
      ["deployment_pref", ["region"], "Southeast Asia"],
      ["rpo_rto", ["dr"], "dr_region_standby"],
      ["rpo_rto", ["rpoMin"], 5],
      ["rpo_rto", ["rtoMin"], 30],
      ["backup", ["retentionDays"], 35],
      ["backup", ["pitr"], "yes"],
      ["backup", ["pitrDays"], 7],
      ["analytics", ["kind"], "reporting"],
      ["retention", ["archive"], "yes_after_2y"],
      ["consolidation", ["layout"], "consolidated"],
      ["cutover", ["cdc"], "yes"],
      ["cutover", ["hours"], 4],
    ]);
    for (const lang of ["en", "th"]) {
      const rows = architectureRows(buildArchitecture(s), lang);
      a.ok(rows.length >= 12, `${lang} has rows`);
      rows.forEach((r) => {
        a.ok(r.label && r.value, `${lang} ${r.key} has a label and a value`);
        a.ok(!`${r.label} ${r.value}`.includes("arch."), `${lang} ${r.key} resolved`);
      });
      a.ok(!/[$€£฿]|USD|THB|price|discount|ราคา|ส่วนลด/i.test(JSON.stringify(rows)), `${lang} no prices`);
    }
    const en = Object.fromEntries(architectureRows(buildArchitecture(s), "en").map((r) => [r.key, r.value]));
    a.equal(en.topology, "Sharded cluster");
    a.ok(en.shards.includes("19"), "shard count");
    a.ok(en.rpoRto.includes("5") && en.rpoRto.includes("30"), "RPO and RTO");
    a.ok(en.backup.includes("35") && en.backup.includes("7"), "backup retention and PITR window");
  });

  test("rows for an invalid model are empty", (a) => {
    a.deepEqual(architectureRows(buildArchitecture(answer(createSession(), "data_total", ["tb"], 0)), "en"), []);
  });

  test("every architecture string exists in both languages", (a) => {
    const keys = (lang) => Object.keys(STRINGS[lang]).filter((k) => k.startsWith("arch.") || k === "nav.architecture");
    a.ok(keys("en").length > 40, "strings exist");
    a.deepEqual(keys("th").sort(), keys("en").sort());
  });
};
