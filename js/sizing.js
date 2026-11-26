// Ballpark sizing math. Pure: no DOM, no storage, no clock.
//
// computeSizing(inputs, assumptions) -> { ok, errors, warnings, inputs,
//   assumptions, day1, horizon, binding }
//
// inputs:
//   dataTB, docKB, indexCount, readAvg, writeAvg (ops/s), readPeak, writePeak
//   (ops/s, optional: the average is used when missing), insertPct (0-100),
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
  cacheFillTarget: 0.8, // WiredTiger evicts above ~80% cache fill
  multiRegionNodesPerShard: 5, // 3 (one per region) or 5 data-bearing nodes per shard when multi-region active
  indexInRamFraction: 1, // share of index entries kept in RAM; below 1 only in the cost scenario
  opsPerCore: 4000, // quick-method rule of thumb
  vcpuPerNode: null, // null: derived from the RAM tier (VCPU_BY_RAM)
  iopsPerNode: 12228, // quick-method example tier (M60); a ballpark, not a tier quote
});

// vCPU per data-bearing node by RAM tier. These are the conservative low-CPU
// shapes: 128 GB NVMe (16), M200 Low-CPU (32), M300 Low-CPU (48).
export const VCPU_BY_RAM = Object.freeze({ 128: 16, 256: 32, 384: 48 });
const FALLBACK_VCPU = 16;
export const vcpuFor = (a) => a.vcpuPerNode ?? VCPU_BY_RAM[a.nodeRamGB] ?? FALLBACK_VCPU;

export const NODE_RAM_OPTIONS = Object.freeze([128, 256, 384]);

export const MULTI_REGION_NODE_OPTIONS = Object.freeze([3, 5]);

// Data-bearing nodes per shard for each DR mode. Only multi-region active is a setting.
export const nodesPerShardFor = (drMode, a) => (drMode === "multi_region_active" ? a.multiRegionNodesPerShard : 3);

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
  ["readPeak", (i) => i.readPeak == null || nonNegative(i.readPeak)],
  ["writePeak", (i) => i.writePeak == null || nonNegative(i.writePeak)],
  ["insertPct", (i) => isNum(i.insertPct) && i.insertPct >= 0 && i.insertPct <= 100],
  ["updatePayloadKB", (i) => nonNegative(i.updatePayloadKB)],
  ["growthPct", (i) => growthOk(i.growthPct)],
  ["horizonYears", (i) => nonNegative(i.horizonYears)],
  ["hot", (i) => validHot(i.hot)],
  ["compressionRatio", (_, a) => positive(a.compressionRatio)],
  ["nodeRamGB", (_, a) => isNum(a.nodeRamGB) && a.nodeRamGB > 1],
  ["maxDiskPerShardTB", (_, a) => positive(a.maxDiskPerShardTB)],
  ["multiRegionNodesPerShard", (_, a) => MULTI_REGION_NODE_OPTIONS.includes(a.multiRegionNodesPerShard)],
  ["cacheFillTarget", (_, a) => positive(a.cacheFillTarget) && a.cacheFillTarget <= 1],
  ["indexBytesPerEntry", (_, a) => positive(a.indexBytesPerEntry)],
  ["indexInRamFraction", (_, a) => positive(a.indexInRamFraction) && a.indexInRamFraction <= 1],
  ["opsPerCore", (_, a) => positive(a.opsPerCore)],
  ["iopsPerNode", (_, a) => positive(a.iopsPerNode)],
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

// The dimension that needs the most shards. A tie for the top is "balanced".
const bindingOf = (shardsBy) => {
  const top = Math.max(...Object.values(shardsBy));
  const winners = Object.keys(shardsBy).filter((k) => shardsBy[k] === top);
  return winners.length === 1 ? winners[0] : "balanced";
};

// A missing or lower-than-average peak falls back to the average.
const peakOf = (peak, avg) => Math.max(peak ?? avg, avg);

const computePeriod = (inputs, a, years) => {
  const dataFactor = growthFactor(inputs.growthPct, years);
  const writeFactor = growthFactor(a.writeGrowthPct ?? inputs.growthPct, years);
  const hotFactor = inputs.hot.mode === "window" ? writeFactor : dataFactor;

  const dataTB = inputs.dataTB * dataFactor;
  const writeAvg = inputs.writeAvg * writeFactor;
  const peakRead = peakOf(inputs.readPeak, inputs.readAvg) * writeFactor;
  const peakWrite = peakOf(inputs.writePeak, inputs.writeAvg) * writeFactor;
  const hotTB = Math.min(dataTB, baseHotTB(inputs) * hotFactor);

  const compressedTB = dataTB / a.compressionRatio;
  const docs = (dataTB * TB) / (inputs.docKB * KB);
  const indexTB = (docs * (inputs.indexCount + 1) * a.indexBytesPerEntry) / TB;
  const oplogTB = oplogTBFor({ ...inputs, writeAvg }, a);

  const usedDiskTB = compressedTB + indexTB + oplogTB;
  const provisionedDiskTB = usedDiskTB / a.diskFillTarget;

  const workingSetTB = indexTB * a.indexInRamFraction + hotTB;
  const cachePerNodeGB = a.cacheRatio * (a.nodeRamGB - 1);
  const usableCachePerNodeGB = cachePerNodeGB * a.cacheFillTarget;

  const vcpuPerNode = vcpuFor(a);
  const cores = (peakRead + peakWrite) / a.opsPerCore;

  const shardsBy = {
    disk: ceilSafe(provisionedDiskTB / a.maxDiskPerShardTB),
    memory: ceilSafe((workingSetTB * 1000) / usableCachePerNodeGB),
    cpu: ceilSafe(cores / vcpuPerNode),
    iops: ceilSafe(peakWrite / a.iopsPerNode),
  };
  const shards = Math.max(...Object.values(shardsBy), 1);
  const nodesPerShard = nodesPerShardFor(inputs.drMode, a);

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
    usableCachePerNodeGB,
    totalCacheGB: cachePerNodeGB * shards,
    usableCacheGB: usableCachePerNodeGB * shards,
    peakRead,
    peakWrite,
    cores,
    vcpuPerNode,
    iopsPerNode: a.iopsPerNode,
    shardsByDisk: shardsBy.disk,
    shardsByRam: shardsBy.memory,
    shardsByCpu: shardsBy.cpu,
    shardsByIops: shardsBy.iops,
    shards,
    nodesPerShard,
    nodes: shards * nodesPerShard,
    binding: bindingOf(shardsBy),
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

// ---- What-if: shards for each value of one assumption ----------------------

export const indexSensitivity = (inputs, assumptions, bytesList) =>
  bytesList.map((bytes) => {
    const { day1, binding } = computeSizing(inputs, { ...assumptions, indexBytesPerEntry: bytes });
    return Object.freeze({ bytes, indexTB: day1.indexTB, shards: day1.shards, binding });
  });

// ---- Quick approximate method (cross-check) --------------------------------
// Storage = 50% of raw (3:1 compression x 1.25 index x 1.25 operational),
// RAM = 10% of raw (5% working set + 5% file-system cache),
// cores = peak ops / 4,000, IOPS = peak writes (write share bounded to 5-95%).
// The highest dimension wins.

const QUICK = Object.freeze({ storage: 0.5, ram: 0.1, writeShareMin: 0.05, writeShareMax: 0.95 });

export const quickEstimate = (inputs, assumptions = {}) => {
  const a = resolveAssumptions(assumptions);
  const peakRead = peakOf(inputs.readPeak, inputs.readAvg);
  const peakWrite = peakOf(inputs.writePeak, inputs.writeAvg);
  const ops = peakRead + peakWrite;
  const share = ops > 0 ? Math.min(QUICK.writeShareMax, Math.max(QUICK.writeShareMin, peakWrite / ops)) : QUICK.writeShareMin;

  const storageTB = inputs.dataTB * QUICK.storage;
  const ramGB = inputs.dataTB * 1000 * QUICK.ram;
  const cores = ops / a.opsPerCore;
  const iops = ops * share;

  const shardsBy = {
    storage: ceilSafe(storageTB / a.maxDiskPerShardTB),
    ram: ceilSafe(ramGB / a.nodeRamGB),
    cpu: ceilSafe(cores / vcpuFor(a)),
    iops: ceilSafe(iops / a.iopsPerNode),
  };
  const shards = Math.max(...Object.values(shardsBy), 1);
  const top = Object.keys(shardsBy).filter((k) => shardsBy[k] === Math.max(...Object.values(shardsBy)));
  const MAP = { storage: "disk", ram: "memory", cpu: "cpu", iops: "iops" };
  return Object.freeze({
    ops,
    storageTB,
    ramGB,
    cores,
    iops,
    writeShare: share,
    shardsBy: Object.freeze(shardsBy),
    shards,
    binding: top.length === 1 ? MAP[top[0]] : "balanced",
  });
};

// ---- Optimize cost: fewer shards, not best practice -----------------------
// Each lever relaxes one best practice. A lever never tightens a value the
// caller already relaxed further. The result is a what-if, never a default.

export const COST_LEVER_VALUES = Object.freeze({ indexInRamFraction: 0.5, compressionRatio: 3, diskFillTarget: 0.85 });

const peakAboveAverage = (i) => peakOf(i.readPeak, i.readAvg) > i.readAvg || peakOf(i.writePeak, i.writeAvg) > i.writeAvg;

const COST_LEVERS = Object.freeze([
  {
    id: "working_set",
    changed: (_, a) => a.indexInRamFraction > COST_LEVER_VALUES.indexInRamFraction,
    apply: (i, a) => [i, { ...a, indexInRamFraction: Math.min(a.indexInRamFraction, COST_LEVER_VALUES.indexInRamFraction) }],
  },
  {
    id: "peak_to_avg",
    changed: (i) => peakAboveAverage(i),
    apply: (i, a) => [{ ...i, readPeak: null, writePeak: null }, a],
  },
  {
    id: "compression",
    changed: (_, a) => a.compressionRatio < COST_LEVER_VALUES.compressionRatio,
    apply: (i, a) => [i, { ...a, compressionRatio: Math.max(a.compressionRatio, COST_LEVER_VALUES.compressionRatio) }],
  },
  {
    id: "disk_fill",
    changed: (_, a) => a.diskFillTarget < COST_LEVER_VALUES.diskFillTarget,
    apply: (i, a) => [i, { ...a, diskFillTarget: Math.max(a.diskFillTarget, COST_LEVER_VALUES.diskFillTarget) }],
  },
]);

const savedShards = (baseline, other) =>
  Object.freeze({ day1: baseline.day1.shards - other.day1.shards, horizon: baseline.horizon.shards - other.horizon.shards });

export const optimizeCost = (inputs, assumptions = {}) => {
  const a = resolveAssumptions(assumptions);
  const baseline = computeSizing(inputs, a);
  if (!baseline.ok) return Object.freeze({ ok: false, errors: baseline.errors, baseline, result: null, levers: [], saved: null });

  const [allInputs, allAssumptions] = COST_LEVERS.reduce(([i, x], lever) => lever.apply(i, x), [inputs, a]);
  const result = computeSizing(allInputs, allAssumptions);
  const levers = COST_LEVERS.map((lever) => {
    const [i, x] = lever.apply(inputs, a);
    return Object.freeze({ id: lever.id, changed: lever.changed(inputs, a), saved: savedShards(baseline, computeSizing(i, x)) });
  });
  return Object.freeze({ ok: true, errors: [], baseline, result, levers, saved: savedShards(baseline, result) });
};
