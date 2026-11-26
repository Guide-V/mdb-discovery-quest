// Formula-by-formula explanation of a sizing result. Pure; feeds the reveal and the exports.

import { t } from "./i18n.js";
import { formatGB, formatNumber, formatOps, formatPct, formatTB } from "./format.js";
import { hotTBFromWindow, indexSensitivity, nodesPerShardFor, quickEstimate } from "./sizing.js";

const n = (v, lang, digits) => formatNumber(v, lang, digits);

const growthLines = (r, p, lang) => {
  const { inputs: i, assumptions: a } = r;
  const writeGrowth = a.writeGrowthPct ?? i.growthPct;
  const hotLine =
    i.hot.mode === "window"
      ? {
          id: "hotGrowth",
          formula: "hotTB(year N) = hotTB(day 1) × (1 + writeGrowth)^years",
          calc: `${formatTB(r.day1.hotTB, lang)} × (1 + ${formatPct(writeGrowth, lang, 1)})^${p.years}`,
          result: formatTB(p.hotTB, lang),
        }
      : {
          id: "hotGrowth",
          formula: "hotTB(year N) = hotTB × (1 + growth)^years",
          calc: `${formatTB(i.hot.tb, lang)} × (1 + ${formatPct(i.growthPct, lang, 1)})^${p.years}`,
          result: formatTB(p.hotTB, lang),
        };
  return [
    {
      id: "dataGrowth",
      formula: "dataTB(year N) = dataTB × (1 + growth)^years",
      calc: `${formatTB(i.dataTB, lang)} × (1 + ${formatPct(i.growthPct, lang, 1)})^${p.years}`,
      result: formatTB(p.dataTB, lang),
    },
    {
      id: "writeGrowth",
      formula: "writeAvg(year N) = writeAvg × (1 + writeGrowth)^years",
      calc: `${formatOps(i.writeAvg, lang)} × (1 + ${formatPct(writeGrowth, lang, 1)})^${p.years}`,
      result: formatOps(p.writeAvg, lang),
    },
    hotLine,
    {
      id: "peakGrowth",
      formula: "peakOps(year N) = peakOps × (1 + writeGrowth)^years",
      calc: `(${n(r.day1.peakRead, lang, 0)} + ${n(r.day1.peakWrite, lang, 0)}) × (1 + ${formatPct(writeGrowth, lang, 1)})^${p.years}`,
      result: formatOps(p.peakRead + p.peakWrite, lang),
    },
  ];
};

const windowLine = (r, lang) => {
  const { inputs: i } = r;
  return {
    id: "hotWindow",
    formula: "hotTB = dataTB × windowDays ÷ (retentionYears × 365)",
    calc: `${formatTB(i.dataTB, lang)} × ${n(i.hot.days, lang)} ÷ (${n(i.hot.retentionYears, lang)} × 365)`,
    result: formatTB(hotTBFromWindow(i.dataTB, i.hot.days, i.hot.retentionYears), lang),
  };
};

const coreLines = (r, p, lang) => {
  const { inputs: i, assumptions: a } = r;
  const ins = i.insertPct;
  const atFloor = p.oplogTB === a.oplogFloorTB;
  return [
    {
      id: "docs",
      formula: "docs = dataTB × 10¹² ÷ (docKB × 10³)",
      calc: `${formatTB(p.dataTB, lang)} ÷ ${n(i.docKB, lang)} KB`,
      result: n(p.docs, lang, 0),
    },
    {
      id: "compressedTB",
      formula: "compressedTB = dataTB ÷ compressionRatio",
      calc: `${formatTB(p.dataTB, lang)} ÷ ${n(a.compressionRatio, lang)}`,
      result: formatTB(p.compressedTB, lang),
    },
    {
      id: "indexTB",
      formula: `indexTB = docs × (indexCount + 1) × ${a.indexBytesPerEntry} B ÷ 10¹²`,
      calc: `${n(p.docs, lang, 0)} × ${n(i.indexCount + 1, lang)} × ${a.indexBytesPerEntry} B`,
      result: `${formatTB(p.indexTB, lang)} (${formatTB(p.indexRangeTB.low, lang)} ${t(lang, "explain.to")} ${formatTB(p.indexRangeTB.high, lang)})`,
    },
    {
      id: "oplogTB",
      formula: `oplogTB = writes × [(1 − insert%) × updateKB + insert% × docKB ÷ compression] × ${a.oplogWindowHours} h, min ${n(a.oplogFloorTB, lang)} TB`,
      calc: `${formatOps(p.writeAvg, lang)} × [${formatPct(100 - ins, lang, 1)} × ${n(i.updatePayloadKB, lang)} KB + ${formatPct(ins, lang, 1)} × ${n(i.docKB, lang)} KB ÷ ${n(a.compressionRatio, lang)}] × ${a.oplogWindowHours} h`,
      result: atFloor ? `${formatTB(p.oplogTB, lang)} (${t(lang, "explain.floor")})` : formatTB(p.oplogTB, lang),
    },
    {
      id: "usedDiskTB",
      formula: "usedDiskTB = compressedTB + indexTB + oplogTB",
      calc: `${n(p.compressedTB, lang)} + ${n(p.indexTB, lang)} + ${n(p.oplogTB, lang)}`,
      result: formatTB(p.usedDiskTB, lang),
    },
    {
      id: "provisionedDiskTB",
      formula: "provisionedDiskTB = usedDiskTB ÷ diskFillTarget",
      calc: `${formatTB(p.usedDiskTB, lang)} ÷ ${n(a.diskFillTarget, lang)}`,
      result: formatTB(p.provisionedDiskTB, lang),
    },
    {
      id: "workingSetTB",
      formula: a.indexInRamFraction < 1 ? "workingSetTB = indexTB × indexInRamFraction + hotTB" : "workingSetTB = indexTB + hotTB",
      calc: a.indexInRamFraction < 1 ? `${n(p.indexTB, lang)} × ${formatPct(a.indexInRamFraction * 100, lang)} + ${n(p.hotTB, lang)}` : `${n(p.indexTB, lang)} + ${n(p.hotTB, lang)}`,
      result: `${formatTB(p.workingSetTB, lang)} (${formatGB(p.workingSetTB * 1000, lang)})`,
    },
    {
      id: "cachePerNodeGB",
      formula: `cachePerNodeGB = ${n(a.cacheRatio, lang)} × (nodeRamGB − 1)`,
      calc: `${n(a.cacheRatio, lang)} × (${n(a.nodeRamGB, lang)} − 1)`,
      result: `${n(p.cachePerNodeGB, lang, 1)} GB`,
    },
    {
      id: "usableCachePerNodeGB",
      formula: "usableCachePerNodeGB = cachePerNodeGB × cacheFillTarget",
      calc: `${n(p.cachePerNodeGB, lang, 1)} GB × ${formatPct(a.cacheFillTarget * 100, lang)}`,
      result: `${n(p.usableCachePerNodeGB, lang, 1)} GB`,
    },
    {
      id: "shardsByDisk",
      formula: "shardsByDisk = ceil(provisionedDiskTB ÷ maxDiskPerShardTB)",
      calc: `ceil(${formatTB(p.provisionedDiskTB, lang)} ÷ ${formatTB(a.maxDiskPerShardTB, lang)})`,
      result: n(p.shardsByDisk, lang, 0),
    },
    {
      id: "shardsByRam",
      formula: "shardsByRam = ceil(workingSetGB ÷ usableCachePerNodeGB)",
      calc: `ceil(${n(p.workingSetTB * 1000, lang, 0)} GB ÷ ${n(p.usableCachePerNodeGB, lang, 1)} GB)`,
      result: n(p.shardsByRam, lang, 0),
    },
    {
      id: "shardsByCpu",
      formula: "shardsByCpu = ceil((peakReads + peakWrites) ÷ opsPerCore ÷ vCPUperNode)",
      calc: `ceil((${n(p.peakRead, lang, 0)} + ${n(p.peakWrite, lang, 0)}) ÷ ${n(a.opsPerCore, lang, 0)} ÷ ${p.vcpuPerNode})`,
      result: n(p.shardsByCpu, lang, 0),
    },
    {
      id: "shardsByIops",
      formula: "shardsByIops = ceil(peakWrites ÷ iopsPerNode)",
      calc: `ceil(${n(p.peakWrite, lang, 0)} ÷ ${n(p.iopsPerNode, lang, 0)})`,
      result: n(p.shardsByIops, lang, 0),
    },
    {
      id: "shards",
      formula: "shards = max(shardsByDisk, shardsByRam, shardsByCpu, shardsByIops, 1)",
      calc: `max(${p.shardsByDisk}, ${p.shardsByRam}, ${p.shardsByCpu}, ${p.shardsByIops}, 1)`,
      result: n(p.shards, lang, 0),
    },
    {
      id: "nodes",
      formula: "nodes = shards × nodesPerShard",
      calc: `${p.shards} × ${p.nodesPerShard}`,
      result: n(p.nodes, lang, 0),
    },
  ];
};

export const explainPeriod = (result, period, lang) => {
  const p = result[period];
  const head = [
    ...(result.inputs.hot.mode === "window" ? [windowLine(result, lang)] : []),
    ...(p.years > 0 ? growthLines(result, p, lang) : []),
  ];
  return [...head, ...coreLines(result, p, lang)];
};

export const shardsNeedLine = (p, lang) =>
  t(lang, "reveal.shardsNeed", { disk: p.shardsByDisk, ram: p.shardsByRam, cpu: p.shardsByCpu, iops: p.shardsByIops });

export const summaryLines = (result, lang) => ({
  day1: t(lang, "reveal.summaryDay1", { shards: result.day1.shards, nodesPerShard: result.day1.nodesPerShard, ram: result.assumptions.nodeRamGB }),
  day1Nodes: t(lang, "reveal.nodesTotal", { nodes: result.day1.nodes }),
  horizon: t(lang, "reveal.summaryYearN", { n: result.horizon.years, shards: result.horizon.shards }),
  horizonNodes: t(lang, "reveal.nodesTotal", { nodes: result.horizon.nodes }),
  binding: t(lang, `reveal.binding.${result.binding}`),
  bindingWhy: t(lang, `reveal.bindingWhy.${result.binding}`),
});

export const assumptionRows = (result, lang) => {
  const { assumptions: a, inputs: i } = result;
  const writeGrowth =
    a.writeGrowthPct === null ? t(lang, "assume.sameAsData", { pct: formatPct(i.growthPct, lang, 1) }) : formatPct(a.writeGrowthPct, lang, 1);
  return [
    { key: "compressionRatio", editable: true, value: `${n(a.compressionRatio, lang)}×` },
    { key: "nodeRamGB", editable: true, value: formatGB(a.nodeRamGB, lang) },
    { key: "maxDiskPerShardTB", editable: true, value: formatTB(a.maxDiskPerShardTB, lang) },
    { key: "writeGrowthPct", editable: true, value: writeGrowth },
    { key: "cacheFillTarget", editable: true, value: formatPct(a.cacheFillTarget * 100, lang) },
    { key: "indexBytesPerEntry", editable: true, value: `${n(a.indexBytesPerEntry, lang)} B` },
    { key: "multiRegionNodesPerShard", editable: true, value: n(a.multiRegionNodesPerShard, lang) },
    { key: "diskFillTarget", value: formatPct(a.diskFillTarget * 100, lang) },
    { key: "indexInRamFraction", value: formatPct(a.indexInRamFraction * 100, lang) },
    { key: "indexRange", value: `${n(a.indexRangeLow, lang)}× ${t(lang, "explain.to")} ${n(a.indexRangeHigh, lang)}×` },
    { key: "oplogWindowHours", value: `${a.oplogWindowHours} h` },
    { key: "oplogFloorTB", value: formatTB(a.oplogFloorTB, lang) },
    { key: "cacheRatio", value: formatPct(a.cacheRatio * 100, lang) },
    { key: "opsPerCore", value: formatOps(a.opsPerCore, lang) },
    { key: "vcpuPerNode", value: a.vcpuPerNode === null ? t(lang, "assume.vcpuTier", { v: result.day1.vcpuPerNode, ram: a.nodeRamGB }) : n(a.vcpuPerNode, lang) },
    { key: "iopsPerNode", value: n(a.iopsPerNode, lang, 0) },
    { key: "nodesPerShard", value: `${nodesPerShardFor(i.drMode, a)}` },
  ].map((row) => ({ ...row, label: t(lang, `assume.${row.key}`) }));
};

// ---- Cross-check: quick approximate method --------------------------------

const VERDICT_LOW = 2 / 3;
const VERDICT_HIGH = 1.5;

export const crossCheck = (result, lang) => {
  const { assumptions: a, inputs: i, day1 } = result;
  const q = quickEstimate(i, a);
  const rows = [
    {
      id: "storage",
      formula: "storageTB = dataTB × 50%",
      calc: `${formatTB(i.dataTB, lang)} × 50%`,
      result: formatTB(q.storageTB, lang),
      shardsFormula: "shards = ceil(storageTB ÷ maxDiskPerShardTB)",
      shardsCalc: `ceil(${formatTB(q.storageTB, lang)} ÷ ${formatTB(a.maxDiskPerShardTB, lang)})`,
      quickShards: q.shardsBy.storage,
      detailedShards: day1.shardsByDisk,
    },
    {
      id: "ram",
      formula: "ramGB = dataTB × 10%",
      calc: `${formatTB(i.dataTB, lang)} × 10%`,
      result: formatGB(q.ramGB, lang),
      shardsFormula: "shards = ceil(ramGB ÷ nodeRamGB)",
      shardsCalc: `ceil(${formatGB(q.ramGB, lang)} ÷ ${formatGB(a.nodeRamGB, lang)})`,
      quickShards: q.shardsBy.ram,
      detailedShards: day1.shardsByRam,
    },
    {
      id: "cpu",
      formula: "cores = peakOps ÷ opsPerCore",
      calc: `(${n(day1.peakRead, lang, 0)} + ${n(day1.peakWrite, lang, 0)}) ÷ ${n(a.opsPerCore, lang, 0)}`,
      result: `${n(q.cores, lang, 1)} cores`,
      shardsFormula: "shards = ceil(cores ÷ vCPUperNode)",
      shardsCalc: `ceil(${n(q.cores, lang, 1)} ÷ ${day1.vcpuPerNode})`,
      quickShards: q.shardsBy.cpu,
      detailedShards: day1.shardsByCpu,
    },
    {
      id: "iops",
      formula: "iops = peakOps × writeShare (5% to 95%)",
      calc: `${n(q.ops, lang, 0)} × ${formatPct(q.writeShare * 100, lang)}`,
      result: n(q.iops, lang, 0),
      shardsFormula: "shards = ceil(iops ÷ iopsPerNode)",
      shardsCalc: `ceil(${n(q.iops, lang, 0)} ÷ ${n(a.iopsPerNode, lang, 0)})`,
      quickShards: q.shardsBy.iops,
      detailedShards: day1.shardsByIops,
    },
  ].map((row) => ({ ...row, label: t(lang, `xcheck.dim.${row.id}`) }));
  const ratio = q.shards / day1.shards;
  const verdict = ratio < VERDICT_LOW ? "lower" : ratio > VERDICT_HIGH ? "higher" : "close";
  return {
    rows,
    quickShards: q.shards,
    detailedShards: day1.shards,
    verdict,
    total: t(lang, "reveal.xcheck.total", { quick: q.shards, detailed: day1.shards }),
    verdictText: t(lang, `reveal.xcheck.verdict.${verdict}`),
  };
};

// ---- What if index entries are bigger? ------------------------------------

const SENSITIVITY_BYTES = Object.freeze([20, 40, 80, 120]);

export const sensitivityRows = (result, lang) => {
  const current = result.assumptions.indexBytesPerEntry;
  const sizes = [...new Set([...SENSITIVITY_BYTES, current])].sort((x, y) => x - y);
  return indexSensitivity(result.inputs, result.assumptions, sizes).map((row) => ({
    bytes: row.bytes,
    label: `${n(row.bytes, lang)} B`,
    indexSize: formatTB(row.indexTB, lang),
    shards: row.shards,
    binding: row.binding,
    bindingLabel: t(lang, `reveal.binding.${row.binding}`),
    current: row.bytes === current,
  }));
};

// ---- Optimize cost: one line per lever ------------------------------------

const LEVER_VALUES = Object.freeze({
  working_set: (a, lang) => formatPct(a.indexInRamFraction * 100, lang),
  compression: (a, lang) => n(a.compressionRatio, lang),
  disk_fill: (a, lang) => formatPct(a.diskFillTarget * 100, lang),
  peak_to_avg: () => "",
});

export const costLevers = (opt, lang) => {
  const before = opt.baseline.assumptions;
  const after = opt.result.assumptions;
  const years = opt.result.horizon.years;
  return opt.levers.map((lever) => {
    const value = LEVER_VALUES[lever.id];
    const change = lever.changed
      ? t(lang, `cost.change.${lever.id}`, { from: value(before, lang), to: value(after, lang) })
      : t(lang, `cost.same.${lever.id}`, { v: value(before, lang) });
    const none = lever.saved.day1 === 0 && lever.saved.horizon === 0;
    return {
      id: lever.id,
      changed: lever.changed,
      label: t(lang, `cost.lever.${lever.id}`),
      change,
      saved: none
        ? t(lang, "cost.saved.none")
        : t(lang, "cost.saved", { day1: lever.saved.day1, unit: t(lang, lever.saved.day1 === 1 ? "cost.unit.one" : "cost.unit.many"), horizon: lever.saved.horizon, n: years }),
      risk: t(lang, `cost.risk.${lever.id}`),
    };
  });
};
