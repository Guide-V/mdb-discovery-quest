// Ballpark sizing math. Pure: no DOM, no storage, no clock.
//
// computeSizing(inputs, assumptions) -> { ok, errors, warnings, inputs,
//   assumptions, day1, horizon, binding }
//
// inputs:
//   dataTB, docKB, indexCount, readAvg, writeAvg (ops/s), insertPct (0-100),
//   updatePayloadKB, growthPct, horizonYears, drMode,
//   hot: { mode: "tb", tb } | { mode: "window", days, retentionYears }

import { ceilSafe, isNum } from "./util.js";

export const DEFAULT_ASSUMPTIONS = Object.freeze({
  compressionRatio: 2,
  nodeRamGB: 256,
  maxDiskPerShardTB: 4,
  writeGrowthPct: null, // null: writes grow at the data growth rate
  diskFillTarget: 0.7,
  indexBytesPerEntry: 40,
  indexRangeLow: 0.8,
  indexRangeHigh: 1.5,
  oplogWindowHours: 24,
  oplogFloorTB: 0.1,
  cacheRatio: 0.5,
});

export const NODE_RAM_OPTIONS = Object.freeze([128, 256, 384]);

export const NODES_PER_SHARD = Object.freeze({
  single_region: 3,
  dr_region_standby: 3,
  multi_region_active: 5,
});

const TB = 1e12;
const KB = 1e3;

export const growthFactor = (pct, years) => (1 + pct / 100) ** years;

export const hotTBFromWindow = (dataTB, days, retentionYears) =>
  Math.min(dataTB, (dataTB * days) / (retentionYears * 365));

const positive = (v) => isNum(v) && v > 0;
const nonNegative = (v) => isNum(v) && v >= 0;
const growthOk = (v) => isNum(v) && v > -100;

const validHot = (hot) =>
  hot?.mode === "window"
    ? positive(hot.days) && positive(hot.retentionYears)
    : hot?.mode === "tb" && nonNegative(hot.tb);

const CHECKS = Object.freeze([
  ["dataTB", (i) => positive(i.dataTB)],
  ["docKB", (i) => positive(i.docKB)],
  ["indexCount", (i) => nonNegative(i.indexCount)],
  ["writeAvg", (i) => nonNegative(i.writeAvg)],
  ["insertPct", (i) => isNum(i.insertPct) && i.insertPct >= 0 && i.insertPct <= 100],
  ["updatePayloadKB", (i) => nonNegative(i.updatePayloadKB)],
  ["growthPct", (i) => growthOk(i.growthPct)],
  ["horizonYears", (i) => nonNegative(i.horizonYears)],
  ["hot", (i) => validHot(i.hot)],
  ["compressionRatio", (_, a) => positive(a.compressionRatio)],
  ["nodeRamGB", (_, a) => isNum(a.nodeRamGB) && a.nodeRamGB > 1],
  ["maxDiskPerShardTB", (_, a) => positive(a.maxDiskPerShardTB)],
  ["writeGrowthPct", (_, a) => a.writeGrowthPct === null || growthOk(a.writeGrowthPct)],
]);

export const validateSizing = (inputs, assumptions) =>
  CHECKS.filter(([, check]) => !check(inputs, assumptions)).map(([key]) => key);

const baseHotTB = (inputs) =>
  inputs.hot.mode === "window"
    ? hotTBFromWindow(inputs.dataTB, inputs.hot.days, inputs.hot.retentionYears)
    : inputs.hot.tb;

const oplogTBFor = ({ writeAvg, insertPct, updatePayloadKB, docKB }, a) => {
  const insertShare = insertPct / 100;
  const seconds = a.oplogWindowHours * 3600;
  const updateBytes = writeAvg * (1 - insertShare) * updatePayloadKB * KB * seconds;
  const insertBytes = (writeAvg * insertShare * docKB * KB * seconds) / a.compressionRatio;
  return Math.max(a.oplogFloorTB, (updateBytes + insertBytes) / TB);
};

const bindingOf = (byDisk, byRam) => {
  if (byRam > byDisk) return "memory";
  if (byDisk > byRam) return "disk";
  return "balanced";
};

const computePeriod = (inputs, a, years) => {
  const dataFactor = growthFactor(inputs.growthPct, years);
  const writeFactor = growthFactor(a.writeGrowthPct ?? inputs.growthPct, years);
  const hotFactor = inputs.hot.mode === "window" ? writeFactor : dataFactor;

  const dataTB = inputs.dataTB * dataFactor;
  const writeAvg = inputs.writeAvg * writeFactor;
  const hotTB = Math.min(dataTB, baseHotTB(inputs) * hotFactor);

  const compressedTB = dataTB / a.compressionRatio;
  const docs = (dataTB * TB) / (inputs.docKB * KB);
  const indexTB = (docs * (inputs.indexCount + 1) * a.indexBytesPerEntry) / TB;
  const oplogTB = oplogTBFor({ ...inputs, writeAvg }, a);

  const usedDiskTB = compressedTB + indexTB + oplogTB;
  const provisionedDiskTB = usedDiskTB / a.diskFillTarget;

  const workingSetTB = indexTB + hotTB;
  const cachePerNodeGB = a.cacheRatio * (a.nodeRamGB - 1);

  const shardsByDisk = ceilSafe(provisionedDiskTB / a.maxDiskPerShardTB);
  const shardsByRam = ceilSafe((workingSetTB * 1000) / cachePerNodeGB);
  const shards = Math.max(shardsByDisk, shardsByRam, 1);
  const nodesPerShard = NODES_PER_SHARD[inputs.drMode] ?? 3;

  return Object.freeze({
    years,
    dataFactor,
    writeFactor,
    dataTB,
    hotTB,
    writeAvg,
    compressedTB,
    docs,
    indexTB,
    indexRangeTB: Object.freeze({ low: indexTB * a.indexRangeLow, high: indexTB * a.indexRangeHigh }),
    oplogTB,
    usedDiskTB,
    provisionedDiskTB,
    headroomTB: provisionedDiskTB - usedDiskTB,
    workingSetTB,
    cachePerNodeGB,
    totalCacheGB: cachePerNodeGB * shards,
    shardsByDisk,
    shardsByRam,
    shards,
    nodesPerShard,
    nodes: shards * nodesPerShard,
    binding: bindingOf(shardsByDisk, shardsByRam),
  });
};

export const resolveAssumptions = (assumptions = {}) =>
  Object.freeze({
    ...DEFAULT_ASSUMPTIONS,
    ...Object.fromEntries(Object.entries(assumptions).filter(([, v]) => v !== undefined)),
  });

export const computeSizing = (inputs, assumptions = {}) => {
  const a = resolveAssumptions(assumptions);
  const errors = validateSizing(inputs, a);
  if (errors.length > 0) {
    return Object.freeze({ ok: false, errors, warnings: [], inputs, assumptions: a, day1: null, horizon: null, binding: null });
  }
  const day1 = computePeriod(inputs, a, 0);
  const horizon = computePeriod(inputs, a, inputs.horizonYears);
  const warnings = baseHotTB(inputs) > inputs.dataTB ? ["hot_capped"] : [];
  return Object.freeze({ ok: true, errors, warnings, inputs, assumptions: a, day1, horizon, binding: day1.binding });
};
