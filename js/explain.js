// Formula-by-formula explanation of a sizing result. Pure; feeds the reveal and the exports.

import { t } from "./i18n.js";
import { formatGB, formatNumber, formatOps, formatPct, formatTB } from "./format.js";
import { hotTBFromWindow, NODES_PER_SHARD } from "./sizing.js";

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
      formula: "workingSetTB = indexTB + hotTB",
      calc: `${n(p.indexTB, lang)} + ${n(p.hotTB, lang)}`,
      result: `${formatTB(p.workingSetTB, lang)} (${formatGB(p.workingSetTB * 1000, lang)})`,
    },
    {
      id: "cachePerNodeGB",
      formula: `cachePerNodeGB = ${n(a.cacheRatio, lang)} × (nodeRamGB − 1)`,
      calc: `${n(a.cacheRatio, lang)} × (${n(a.nodeRamGB, lang)} − 1)`,
      result: `${n(p.cachePerNodeGB, lang, 1)} GB`,
    },
    {
      id: "shardsByDisk",
      formula: "shardsByDisk = ceil(provisionedDiskTB ÷ maxDiskPerShardTB)",
      calc: `ceil(${formatTB(p.provisionedDiskTB, lang)} ÷ ${formatTB(a.maxDiskPerShardTB, lang)})`,
      result: n(p.shardsByDisk, lang, 0),
    },
    {
      id: "shardsByRam",
      formula: "shardsByRam = ceil(workingSetGB ÷ cachePerNodeGB)",
      calc: `ceil(${n(p.workingSetTB * 1000, lang, 0)} GB ÷ ${n(p.cachePerNodeGB, lang, 1)} GB)`,
      result: n(p.shardsByRam, lang, 0),
    },
    {
      id: "shards",
      formula: "shards = max(shardsByDisk, shardsByRam, 1)",
      calc: `max(${p.shardsByDisk}, ${p.shardsByRam}, 1)`,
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
    { key: "diskFillTarget", value: formatPct(a.diskFillTarget * 100, lang) },
    { key: "indexBytesPerEntry", value: `${a.indexBytesPerEntry} B` },
    { key: "indexRange", value: `${n(a.indexRangeLow, lang)}× ${t(lang, "explain.to")} ${n(a.indexRangeHigh, lang)}×` },
    { key: "oplogWindowHours", value: `${a.oplogWindowHours} h` },
    { key: "oplogFloorTB", value: formatTB(a.oplogFloorTB, lang) },
    { key: "cacheRatio", value: formatPct(a.cacheRatio * 100, lang) },
    { key: "nodesPerShard", value: `${NODES_PER_SHARD[i.drMode] ?? 3}` },
  ].map((row) => ({ ...row, label: t(lang, `assume.${row.key}`) }));
};
