import { assumptionRows, costLevers, crossCheck, explainPeriod, sensitivityRows, summaryLines } from "../../js/explain.js";
import { computeSizing, optimizeCost } from "../../js/sizing.js";
import { REFERENCE_ASSUMPTIONS, REFERENCE_INPUTS } from "./sizing.cases.js";

const reference = () => computeSizing(REFERENCE_INPUTS, REFERENCE_ASSUMPTIONS);
const line = (lines, id) => lines.find((l) => l.id === id);

export default (test) => {
  test("day 1 explanation shows every formula with live values", (a) => {
    const lines = explainPeriod(reference(), "day1", "en");
    a.deepEqual(
      lines.map((l) => l.id),
      ["docs", "compressedTB", "indexTB", "oplogTB", "usedDiskTB", "provisionedDiskTB", "workingSetTB", "cachePerNodeGB", "usableCachePerNodeGB", "shardsByDisk", "shardsByRam", "shardsByCpu", "shardsByIops", "shards", "nodes"],
    );
    lines.forEach((l) => a.ok(l.formula && l.calc && l.result, `${l.id} complete`));
  });

  test("reference explanation: 1,840 GB ÷ 127.5 GB gives 15 shards", (a) => {
    const lines = explainPeriod(reference(), "day1", "en");
    a.equal(line(lines, "shardsByRam").calc, "ceil(1,840 GB ÷ 127.5 GB)");
    a.equal(line(lines, "shardsByRam").result, "15");
    a.equal(line(lines, "docs").result, "1,000,000,000");
    a.equal(line(lines, "indexTB").result, "0.84 TB (0.67 TB to 1.26 TB)");
    a.equal(line(lines, "provisionedDiskTB").result, "39.6 TB");
  });

  test("80% cache fill shows the usable cache and its effect: 1,840 GB ÷ 102 GB gives 19 shards", (a) => {
    const lines = explainPeriod(computeSizing(REFERENCE_INPUTS, { ...REFERENCE_ASSUMPTIONS, cacheFillTarget: 0.8 }), "day1", "en");
    a.equal(line(lines, "usableCachePerNodeGB").calc, "127.5 GB × 80%");
    a.equal(line(lines, "usableCachePerNodeGB").result, "102 GB");
    a.equal(line(lines, "shardsByRam").calc, "ceil(1,840 GB ÷ 102 GB)");
    a.equal(line(lines, "shardsByRam").result, "19");
  });

  test("CPU and IOPS lines show the peaks, the rule of thumb and the node", (a) => {
    const result = computeSizing({ ...REFERENCE_INPUTS, readPeak: 200000, writePeak: 100000 }, REFERENCE_ASSUMPTIONS);
    const lines = explainPeriod(result, "day1", "en");
    a.equal(line(lines, "shardsByCpu").formula, "shardsByCpu = ceil((peakReads + peakWrites) ÷ opsPerCore ÷ vCPUperNode)");
    a.equal(line(lines, "shardsByCpu").calc, "ceil((200,000 + 100,000) ÷ 4,000 ÷ 32)");
    a.equal(line(lines, "shardsByCpu").result, "3");
    a.equal(line(lines, "shardsByIops").calc, "ceil(100,000 ÷ 12,228)");
    a.equal(line(lines, "shardsByIops").result, "9");
    a.equal(line(lines, "shards").formula, "shards = max(shardsByDisk, shardsByRam, shardsByCpu, shardsByIops, 1)");
  });

  test("horizon explanation starts with the growth lines", (a) => {
    const lines = explainPeriod(reference(), "horizon", "en");
    a.deepEqual(lines.slice(0, 3).map((l) => l.id), ["dataGrowth", "writeGrowth", "hotGrowth"]);
    a.equal(line(lines, "dataGrowth").result, "86.4 TB");
    a.equal(line(lines, "peakGrowth").calc, "(5,000 + 5,000) × (1 + 20%)^3");
    a.equal(line(lines, "peakGrowth").result, "17,280 ops/s");
  });

  test("a hot-data window shows its conversion line", (a) => {
    const result = computeSizing({ ...REFERENCE_INPUTS, hot: { mode: "window", days: 30, retentionYears: 5 } }, REFERENCE_ASSUMPTIONS);
    const hot = line(explainPeriod(result, "day1", "en"), "hotWindow");
    a.equal(hot.calc, "50 TB × 30 ÷ (5 × 365)");
  });

  test("summary lines use the brief's wording", (a) => {
    const s = summaryLines(reference(), "en");
    a.equal(s.day1, "Day 1: 15 shards × 3 nodes × 256 GB");
    a.ok(/^Year 3: \d+ shards$/.test(s.horizon), s.horizon);
    a.equal(s.binding, "Memory-bound");
  });

  test("assumption rows list every assumption, editable ones first", (a) => {
    const rows = assumptionRows(reference(), "en");
    a.deepEqual(rows.slice(0, 7).map((r) => r.key), ["compressionRatio", "nodeRamGB", "maxDiskPerShardTB", "writeGrowthPct", "cacheFillTarget", "indexBytesPerEntry", "multiRegionNodesPerShard"]);
    a.ok(rows.slice(0, 7).every((r) => r.editable), "first seven are editable");
    a.ok(rows.slice(7).every((r) => !r.editable), "the rest are fixed");
    a.equal(rows.find((r) => r.key === "multiRegionNodesPerShard").value, "5");
    a.equal(rows.find((r) => r.key === "nodesPerShard").value, "3", "single region uses 3");
    a.equal(rows.find((r) => r.key === "cacheFillTarget").value, "100%", "pinned by the reference");
    a.equal(rows.find((r) => r.key === "opsPerCore").value, "4,000 ops/s");
    a.equal(rows.find((r) => r.key === "vcpuPerNode").value, "32 (256 GB tier)");
    a.equal(rows.find((r) => r.key === "iopsPerNode").value, "12,228");
    a.equal(rows.find((r) => r.key === "writeGrowthPct").value, "20% (same as data growth)");
    a.equal(rows.find((r) => r.key === "diskFillTarget").value, "70%");
    a.ok(rows.length >= 14, "all assumptions");
  });

  test("Thai explanation keeps formulas and localises units", (a) => {
    const s = summaryLines(reference(), "th");
    a.equal(s.day1, "Day 1: 15 shard × 3 node × 256 GB");
    a.ok(s.horizon.startsWith("ปีที่ 3"), s.horizon);
  });

  test("cross-check: quick method rows, with formulas and live values", (a) => {
    const check = crossCheck(computeSizing(REFERENCE_INPUTS, { ...REFERENCE_ASSUMPTIONS, cacheFillTarget: 0.8 }), "en");
    a.deepEqual(check.rows.map((r) => r.id), ["storage", "ram", "cpu", "iops"]);
    const row = (id) => check.rows.find((r) => r.id === id);
    a.equal(row("storage").calc, "50 TB × 50%");
    a.equal(row("storage").result, "25 TB");
    a.equal(row("storage").shardsCalc, "ceil(25 TB ÷ 4 TB)");
    a.equal(row("ram").result, "5,000 GB");
    a.equal(row("cpu").calc, "(5,000 + 5,000) ÷ 4,000");
    a.equal(row("iops").result, "5,000");
    a.deepEqual(check.rows.map((r) => r.quickShards), [7, 20, 1, 1]);
    a.deepEqual(check.rows.map((r) => r.detailedShards), [10, 19, 1, 1]);
    a.equal(check.quickShards, 20);
    a.equal(check.detailedShards, 19);
    a.equal(check.verdict, "close");
    check.rows.forEach((r) => a.ok(r.label && r.formula && r.shardsFormula, `${r.id} complete`));
  });

  test("cross-check verdict flags a quick estimate far below or above the detailed one", (a) => {
    const far = crossCheck(computeSizing({ ...REFERENCE_INPUTS, hot: { mode: "tb", tb: 20 } }, REFERENCE_ASSUMPTIONS), "en");
    a.equal(far.verdict, "lower", "a large hot set pushes the detailed method above the quick one");
    const high = crossCheck(computeSizing({ ...REFERENCE_INPUTS, hot: { mode: "tb", tb: 0 }, indexCount: 0 }, { ...REFERENCE_ASSUMPTIONS, compressionRatio: 4 }), "en");
    a.equal(high.verdict, "higher", "well-compressed data with no hot set pushes the quick method above");
  });

  test("index sensitivity rows are formatted and mark the current entry size", (a) => {
    const rows = sensitivityRows(computeSizing(REFERENCE_INPUTS, { ...REFERENCE_ASSUMPTIONS, cacheFillTarget: 0.8 }), "en");
    a.deepEqual(rows.map((r) => r.bytes), [20, 40, 80, 120]);
    a.equal(rows.find((r) => r.current).bytes, 40);
    a.equal(rows[1].indexSize, "0.84 TB");
    a.equal(rows[1].shards, 19);
    const custom = sensitivityRows(computeSizing(REFERENCE_INPUTS, { ...REFERENCE_ASSUMPTIONS, indexBytesPerEntry: 50 }), "en");
    a.deepEqual(custom.map((r) => r.bytes), [20, 40, 50, 80, 120], "the current value is added in order");
    a.equal(custom.find((r) => r.current).bytes, 50);
  });

  const optimized = () => optimizeCost(REFERENCE_INPUTS, { ...REFERENCE_ASSUMPTIONS, cacheFillTarget: 0.8 });

  test("working set line shows the index share when it is below 100%", (a) => {
    const lines = explainPeriod(optimized().result, "day1", "en");
    a.equal(line(lines, "workingSetTB").formula, "workingSetTB = indexTB × indexInRamFraction + hotTB");
    a.equal(line(lines, "workingSetTB").calc, "0.84 × 50% + 1");
    a.equal(line(lines, "shardsByRam").calc, "ceil(1,420 GB ÷ 102 GB)");
    a.equal(line(lines, "shardsByRam").result, "14");
    a.equal(line(explainPeriod(reference(), "day1", "en"), "workingSetTB").formula, "workingSetTB = indexTB + hotTB");
  });

  test("cost lever rows: what changes, shards saved and the risk, in English and Thai", (a) => {
    const rows = costLevers(optimized(), "en");
    a.deepEqual(rows.map((r) => r.id), ["working_set", "peak_to_avg", "compression", "disk_fill"]);
    const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
    a.equal(byId.working_set.change, "Only 50% of index entries are kept in RAM");
    a.equal(byId.working_set.saved, "Saves 5 shards on day 1 and 7 in year 3");
    a.equal(byId.disk_fill.change, "Disk fill target 70% to 85%");
    a.equal(byId.disk_fill.saved, "No shards saved at the current inputs");
    a.equal(byId.compression.change, "Compression 2× to 3×");
    rows.forEach((r) => a.ok(r.label && r.risk, `${r.id} has a label and a risk`));
    costLevers(optimized(), "th").forEach((r) => a.ok(r.label && r.change && r.saved && r.risk, `${r.id} Thai`));
  });

  test("the effective nodes per shard follows the multi-region setting", (a) => {
    const multi = (n) => computeSizing({ ...REFERENCE_INPUTS, drMode: "multi_region_active" }, { ...REFERENCE_ASSUMPTIONS, multiRegionNodesPerShard: n });
    const value = (r) => assumptionRows(r, "en").find((x) => x.key === "nodesPerShard").value;
    a.equal(value(multi(5)), "5");
    a.equal(value(multi(3)), "3");
    a.equal(summaryLines(multi(3), "en").day1, "Day 1: 15 shards × 3 nodes × 256 GB");
  });

  test("an unchanged lever says it changes nothing", (a) => {
    const opt = optimizeCost(REFERENCE_INPUTS, { ...REFERENCE_ASSUMPTIONS, compressionRatio: 4 });
    a.equal(costLevers(opt, "en").find((r) => r.id === "compression").change, "Already at 4× or better, so no change");
  });
};
