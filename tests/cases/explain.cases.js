import { assumptionRows, explainPeriod, summaryLines } from "../../js/explain.js";
import { computeSizing } from "../../js/sizing.js";
import { REFERENCE_ASSUMPTIONS, REFERENCE_INPUTS } from "./sizing.cases.js";

const reference = () => computeSizing(REFERENCE_INPUTS, REFERENCE_ASSUMPTIONS);
const line = (lines, id) => lines.find((l) => l.id === id);

export default (test) => {
  test("day 1 explanation shows every formula with live values", (a) => {
    const lines = explainPeriod(reference(), "day1", "en");
    a.deepEqual(
      lines.map((l) => l.id),
      ["docs", "compressedTB", "indexTB", "oplogTB", "usedDiskTB", "provisionedDiskTB", "workingSetTB", "cachePerNodeGB", "shardsByDisk", "shardsByRam", "shards", "nodes"],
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

  test("horizon explanation starts with the growth lines", (a) => {
    const lines = explainPeriod(reference(), "horizon", "en");
    a.deepEqual(lines.slice(0, 3).map((l) => l.id), ["dataGrowth", "writeGrowth", "hotGrowth"]);
    a.equal(line(lines, "dataGrowth").result, "86.4 TB");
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
    a.deepEqual(rows.slice(0, 4).map((r) => r.key), ["compressionRatio", "nodeRamGB", "maxDiskPerShardTB", "writeGrowthPct"]);
    a.equal(rows.find((r) => r.key === "writeGrowthPct").value, "20% (same as data growth)");
    a.equal(rows.find((r) => r.key === "diskFillTarget").value, "70%");
    a.ok(rows.length >= 10, "all assumptions");
  });

  test("Thai explanation keeps formulas and localises units", (a) => {
    const s = summaryLines(reference(), "th");
    a.equal(s.day1, "Day 1: 15 shard × 3 node × 256 GB");
    a.ok(s.horizon.startsWith("ปีที่ 3"), s.horizon);
  });
};
