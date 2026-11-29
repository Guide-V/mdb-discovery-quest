// Architecture model. Pure: turns the session (answers and assumptions) and the
// sizing result into the facts the diagram draws. No DOM, no storage, no clock.
//
// buildArchitecture(session, { period, mode }) -> frozen model, never throws.
// An answer counts only when it is confirmed or an estimate. Anything else is
// left out of the diagram, or drawn from a default and flagged as assumed.

import { t } from "./i18n.js";
import { formatNumber, formatPct, formatTB } from "./format.js";
import { formatValue, optionLabel } from "./describe.js";
import { questionById } from "./questions.js";
import { computeSizing, optimizeCost } from "./sizing.js";
import { answerOf, isAnswered, toSizingInputs, valueOf } from "./session.js";
import { revealUnlocked } from "./scoring.js";
import { deepFreeze, isNum, sum } from "./util.js";

// Questions whose answers change the picture, in the order the screen lists them.
export const ARCHITECTURE_QUESTIONS = Object.freeze([
  "deployment_pref",
  "rpo_rto",
  "backup",
  "analytics",
  "latency_sla",
  "retention",
  "consolidation",
  "non_prod",
  "current_servers",
  "cutover",
]);

const ARCHIVE_YEARS = Object.freeze({ yes_after_1y: 1, yes_after_2y: 2 });
const ENGINES = Object.freeze(["oracle", "mssql", "other"]);
const ASSUMED_ENGINES = Object.freeze(["oracle", "mssql"]);
const ANALYTICS_KINDS = Object.freeze(["reporting", "heavy_batch", "both"]);

const answeredValue = (session, id) => (isAnswered(answerOf(session, id)) ? valueOf(session, questionById(id)) : null);
const text = (v) => (typeof v === "string" ? v.trim() : "");
const num = (v) => (isNum(v) ? v : null);
const sumOrNull = (rows, key) => {
  const xs = rows.map((r) => r[key]).filter(isNum);
  return xs.length > 0 ? sum(xs) : null;
};

// ---- Pieces ----------------------------------------------------------------

const clusterOf = (period, result) => {
  const p = result[period];
  return {
    topology: p.shards > 1 ? "sharded" : "replica_set",
    shards: p.shards,
    nodesPerShard: p.nodesPerShard,
    nodes: p.nodes,
    nodeRamGB: result.assumptions.nodeRamGB,
    vcpuPerNode: p.vcpuPerNode,
    provisionedDiskTB: p.provisionedDiskTB,
    diskPerShardTB: p.provisionedDiskTB / p.shards,
    binding: p.binding,
    years: p.years,
  };
};

const platformOf = (session) => {
  const v = answeredValue(session, "deployment_pref");
  const kind = v?.platform ?? "undecided";
  return {
    kind,
    assumed: v?.platform === undefined,
    region: text(v?.region),
    residency: text(v?.residency),
    operators: Array.isArray(v?.operators) ? [...v.operators] : [],
  };
};

const resilienceOf = (session, sources) => {
  const v = answeredValue(session, "rpo_rto");
  return {
    dr: sources.drMode.value,
    assumed: sources.drMode.source === "assumed",
    rpoMin: num(v?.rpoMin),
    rtoMin: num(v?.rtoMin),
  };
};

const latencyOf = (session) => {
  const v = answeredValue(session, "latency_sla");
  const readMs = num(v?.readMs);
  const writeMs = num(v?.writeMs);
  return readMs === null && writeMs === null ? null : { readMs, writeMs, percentile: v.percentile ?? null };
};

const backupOf = (session) => {
  const v = answeredValue(session, "backup");
  if (!v) return null;
  const pitr = v.pitr === "yes";
  return { retentionDays: num(v.retentionDays), pitr, pitrDays: pitr ? num(v.pitrDays) : null };
};

const nonProdOf = (session) => {
  const rows = answeredValue(session, "non_prod")?.envs;
  return (Array.isArray(rows) ? rows : [])
    .filter((r) => text(r?.env) !== "")
    .map((r) => ({ env: text(r.env), copies: num(r.copies), sizePct: num(r.sizePct) }));
};

const groupSources = (rows) =>
  ENGINES.flatMap((engine) => {
    const group = rows.filter((r) => (ENGINES.includes(r?.engine) ? r.engine : "other") === engine);
    return group.length === 0
      ? []
      : [
          {
            engine,
            servers: group.length,
            vcpu: sumOrNull(group, "vcpu"),
            ramGB: sumOrNull(group, "ramGB"),
            allocTB: sumOrNull(group, "allocTB"),
            usedTB: sumOrNull(group, "usedTB"),
          },
        ];
  });

const assumedSources = () => ASSUMED_ENGINES.map((engine) => ({ engine, servers: null, vcpu: null, ramGB: null, allocTB: null, usedTB: null }));

const migrationOf = (session) => {
  const servers = answeredValue(session, "current_servers")?.servers;
  const grouped = groupSources(Array.isArray(servers) ? servers : []);
  const cutover = answeredValue(session, "cutover");
  return {
    sources: grouped.length > 0 ? grouped : assumedSources(),
    sourcesAssumed: grouped.length === 0,
    cdc: cutover?.cdc ?? "unsure",
    cdcAssumed: cutover?.cdc === undefined,
    cutoverHours: num(cutover?.hours),
  };
};

const unanswered = (session) => ARCHITECTURE_QUESTIONS.filter((id) => !isAnswered(answerOf(session, id)));

// ---- Model -----------------------------------------------------------------

export const buildArchitecture = (session, { period = "day1", mode = "best" } = {}) => {
  const { inputs, assumptions, sources } = toSizingInputs(session);
  const best = computeSizing(inputs, assumptions);
  if (!best.ok) {
    return deepFreeze({ ok: false, errors: [...best.errors], unlocked: revealUnlocked(session), cluster: null, openAssumptions: unanswered(session) });
  }
  const optimized = mode === "cost" ? optimizeCost(inputs, assumptions) : null;
  const result = optimized?.ok ? optimized.result : best;
  const when = period === "horizon" ? "horizon" : "day1";
  const analytics = answeredValue(session, "analytics")?.kind;
  const layout = answeredValue(session, "consolidation")?.layout;

  return deepFreeze({
    ok: true,
    errors: [],
    unlocked: revealUnlocked(session),
    period: when,
    mode: optimized?.ok ? "cost" : "best",
    cluster: clusterOf(when, result),
    platform: platformOf(session),
    resilience: resilienceOf(session, sources),
    workload: { analytics: ANALYTICS_KINDS.includes(analytics) ? analytics : null, latency: latencyOf(session) },
    data: {
      backup: backupOf(session),
      archiveYears: ARCHIVE_YEARS[answeredValue(session, "retention")?.archive] ?? null,
    },
    layout: layout && layout !== "not_sure" ? layout : null,
    nonProd: nonProdOf(session),
    migration: migrationOf(session),
    openAssumptions: unanswered(session),
  });
};

// ---- Summary rows (screen and print) ---------------------------------------

const choice = (questionId, fieldKey, value, lang) =>
  optionLabel(questionById(questionId).fields.find((f) => f.key === fieldKey), value, lang);

const withAssumed = (label, assumed, lang) => (assumed ? `${label} (${t(lang, "arch.v.assumed")})` : label);

const backupText = (backup, lang) =>
  [
    isNum(backup.retentionDays) ? t(lang, "arch.v.retention", { v: formatValue(backup.retentionDays, "days", lang) }) : null,
    backup.pitr ? (isNum(backup.pitrDays) ? t(lang, "arch.v.pitrDays", { v: formatValue(backup.pitrDays, "days", lang) }) : t(lang, "arch.v.pitr")) : t(lang, "arch.v.noPitr"),
  ]
    .filter(Boolean)
    .join(", ");

export const latencyText = (latency, lang) =>
  [
    isNum(latency.readMs) ? t(lang, "arch.v.latRead", { v: latency.readMs }) : null,
    isNum(latency.writeMs) ? t(lang, "arch.v.latWrite", { v: latency.writeMs }) : null,
  ]
    .filter(Boolean)
    .join(", ")
    .concat(latency.percentile ? ` (${latency.percentile})` : "");

export const nonProdText = (rows, lang) =>
  rows
    .map((r) => `${r.env}${isNum(r.copies) ? ` ×${formatNumber(r.copies, lang)}` : ""}${isNum(r.sizePct) ? ` (${formatPct(r.sizePct, lang)})` : ""}`)
    .join(", ");

export const rpoRtoText = (res, lang) =>
  isNum(res.rpoMin) || isNum(res.rtoMin)
    ? t(lang, "arch.v.rpoRto", { rpo: isNum(res.rpoMin) ? formatValue(res.rpoMin, "min", lang) : "–", rto: isNum(res.rtoMin) ? formatValue(res.rtoMin, "min", lang) : "–" })
    : "";

const rowList = (m, lang) => {
  const { cluster, platform, resilience, workload, data, migration } = m;
  return [
    ["topology", t(lang, `arch.topology.${cluster.topology}`)],
    ["shards", formatNumber(cluster.shards, lang)],
    ["nodes", t(lang, "arch.v.nodes", { per: cluster.nodesPerShard, total: formatNumber(cluster.nodes, lang) })],
    ["node", t(lang, "arch.v.node", { ram: cluster.nodeRamGB, vcpu: cluster.vcpuPerNode })],
    ["disk", t(lang, "arch.v.disk", { per: formatTB(cluster.diskPerShardTB, lang), total: formatTB(cluster.provisionedDiskTB, lang) })],
    ["platform", withAssumed(t(lang, `arch.platform.${platform.kind}`), platform.assumed, lang)],
    ["region", platform.region],
    ["residency", platform.residency],
    ["operators", platform.operators.map((v) => choice("deployment_pref", "operators", v, lang)).join(", ")],
    ["dr", withAssumed(choice("rpo_rto", "dr", resilience.dr, lang), resilience.assumed, lang)],
    ["rpoRto", rpoRtoText(resilience, lang)],
    ["backup", data.backup ? backupText(data.backup, lang) : ""],
    ["analytics", workload.analytics ? choice("analytics", "kind", workload.analytics, lang) : ""],
    ["archive", data.archiveYears ? t(lang, "arch.v.archive", { v: formatValue(data.archiveYears, "years", lang) }) : ""],
    ["latency", workload.latency ? latencyText(workload.latency, lang) : ""],
    ["layout", m.layout ? choice("consolidation", "layout", m.layout, lang) : ""],
    ["nonprod", nonProdText(m.nonProd, lang)],
    ["cdc", withAssumed(choice("cutover", "cdc", migration.cdc, lang), migration.cdcAssumed, lang)],
    ["cutover", isNum(migration.cutoverHours) ? formatValue(migration.cutoverHours, "hours", lang) : ""],
  ];
};

export const architectureRows = (model, lang) =>
  model.ok
    ? rowList(model, lang)
        .filter(([, value]) => value !== "")
        .map(([key, value]) => ({ key, label: t(lang, `arch.row.${key}`), value }))
    : [];
