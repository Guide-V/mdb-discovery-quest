import { computeSizing, DEFAULT_ASSUMPTIONS, hotTBFromWindow } from "../../js/sizing.js";

// The reference case from the brief.
export const REFERENCE_INPUTS = Object.freeze({
  dataTB: 50,
  docKB: 50,
  indexCount: 20,
  readAvg: 5000,
  writeAvg: 5000,
  insertPct: 10,
  updatePayloadKB: 2,
  hot: Object.freeze({ mode: "tb", tb: 1 }),
  growthPct: 20,
  horizonYears: 3,
  drMode: "single_region",
});

export const REFERENCE_ASSUMPTIONS = Object.freeze({
  compressionRatio: 2,
  nodeRamGB: 256,
  maxDiskPerShardTB: 4,
});

const run = (inputs = {}, assumptions = {}) =>
  computeSizing({ ...REFERENCE_INPUTS, ...inputs }, { ...REFERENCE_ASSUMPTIONS, ...assumptions });

export default (test) => {
  test("reference case: document count is about 1 billion", (a) => {
    a.approx(run().day1.docs, 1e9, 1, "docs");
  });

  test("reference case: compressed data is 25 TB", (a) => {
    a.approx(run().day1.compressedTB, 25, 1e-9, "compressedTB");
  });

  test("reference case: indexes are 0.84 TB, range 0.8x to 1.5x", (a) => {
    const { indexTB, indexRangeTB } = run().day1;
    a.approx(indexTB, 0.84, 1e-9, "indexTB");
    a.approx(indexRangeTB.low, 0.672, 1e-9, "index low");
    a.approx(indexRangeTB.high, 1.26, 1e-9, "index high");
  });

  test("reference case: oplog is about 1.9 TB (1.8576)", (a) => {
    a.approx(run().day1.oplogTB, 1.8576, 1e-9, "oplogTB");
  });

  test("reference case: used disk is about 27.7 TB", (a) => {
    a.approx(run().day1.usedDiskTB, 27.6976, 1e-9, "usedDiskTB");
  });

  test("reference case: provisioned disk is about 39.6 TB", (a) => {
    a.approx(run().day1.provisionedDiskTB, 39.568, 1e-3, "provisionedDiskTB");
  });

  test("reference case: working set is 1,840 GB and cache per node is 127.5 GB", (a) => {
    const { workingSetTB, cachePerNodeGB } = run().day1;
    a.approx(workingSetTB * 1000, 1840, 1e-6, "working set GB");
    a.equal(cachePerNodeGB, 127.5, "cachePerNodeGB");
  });

  test("reference case: 10 shards by disk, 15 by RAM, memory-bound", (a) => {
    const result = run();
    a.equal(result.day1.shardsByDisk, 10, "shardsByDisk");
    a.equal(result.day1.shardsByRam, 15, "shardsByRam");
    a.equal(result.day1.shards, 15, "shards");
    a.equal(result.day1.nodes, 45, "nodes");
    a.equal(result.binding, "memory", "binding");
  });

  test("defaults: compression 2, 256 GB nodes, 4 TB per shard, 70% fill", (a) => {
    a.equal(DEFAULT_ASSUMPTIONS.compressionRatio, 2);
    a.equal(DEFAULT_ASSUMPTIONS.nodeRamGB, 256);
    a.equal(DEFAULT_ASSUMPTIONS.maxDiskPerShardTB, 4);
    a.equal(DEFAULT_ASSUMPTIONS.diskFillTarget, 0.7);
    a.deepEqual(computeSizing(REFERENCE_INPUTS).day1.shards, 15, "defaults match the reference");
  });

  test("oplog has a floor of 0.1 TB when there are no writes", (a) => {
    a.equal(run({ writeAvg: 0 }).day1.oplogTB, 0.1, "oplog floor");
  });

  test("node RAM changes shardsByRam live (128 GB and 384 GB)", (a) => {
    a.equal(run({}, { nodeRamGB: 128 }).day1.cachePerNodeGB, 63.5);
    a.equal(run({}, { nodeRamGB: 128 }).day1.shardsByRam, 29, "1840 / 63.5");
    a.equal(run({}, { nodeRamGB: 384 }).day1.shardsByRam, 10, "1840 / 191.5");
  });

  test("a large disk footprint with little hot data is disk-bound", (a) => {
    const result = run({ dataTB: 200, hot: { mode: "tb", tb: 0.5 } });
    a.ok(result.day1.shardsByDisk > result.day1.shardsByRam, "disk needs more shards");
    a.equal(result.binding, "disk");
  });

  test("equal shard counts are reported as balanced", (a) => {
    const result = run({}, { nodeRamGB: 384 });
    a.equal(result.day1.shardsByDisk, 10);
    a.equal(result.day1.shardsByRam, 10);
    a.equal(result.binding, "balanced");
  });

  test("multi-region active uses 5 data-bearing nodes per shard", (a) => {
    const result = run({ drMode: "multi_region_active" });
    a.equal(result.day1.nodesPerShard, 5);
    a.equal(result.day1.nodes, 75);
    a.equal(run({ drMode: "dr_region_standby" }).day1.nodesPerShard, 3);
  });

  test("at least one shard for a tiny dataset", (a) => {
    const result = run({ dataTB: 0.01, hot: { mode: "tb", tb: 0 }, writeAvg: 0 });
    a.equal(result.day1.shards, 1);
  });

  test("growth: year 3 at 20% grows data and hot TB by 1.728", (a) => {
    const result = run();
    a.equal(result.horizon.years, 3);
    a.approx(result.horizon.dataTB, 86.4, 1e-9, "data year 3");
    a.approx(result.horizon.hotTB, 1.728, 1e-9, "hot year 3");
    a.approx(result.horizon.writeAvg, 8640, 1e-9, "writes grow with data by default");
    a.ok(result.horizon.shards >= result.day1.shards, "never fewer shards later");
  });

  test("growth: horizon 0 repeats day 1", (a) => {
    const result = run({ horizonYears: 0 });
    a.equal(result.horizon.shards, result.day1.shards);
  });

  test("hot window converts to TB from data and retention", (a) => {
    a.approx(hotTBFromWindow(50, 30, 5), (50 * 30) / (5 * 365), 1e-12, "30 days of 5 years");
    a.equal(hotTBFromWindow(50, 365, 0.5), 50, "capped at total data");
  });

  test("hot window scales by write growth, not by data growth", (a) => {
    const hot = { mode: "window", days: 90, retentionYears: 5 };
    const result = run({ hot }, { writeGrowthPct: 0 });
    a.approx(result.day1.hotTB, (50 * 90) / (5 * 365), 1e-12, "day 1 window");
    a.approx(result.horizon.hotTB, result.day1.hotTB, 1e-12, "flat writes keep the window flat");
    a.approx(result.horizon.dataTB, 86.4, 1e-9, "data still grows");
  });

  test("hot TB scales by data growth even if write growth differs", (a) => {
    const result = run({}, { writeGrowthPct: 0 });
    a.approx(result.horizon.hotTB, 1.728, 1e-9);
    a.approx(result.horizon.writeAvg, 5000, 1e-9);
  });

  test("hot data larger than total data is capped and warned", (a) => {
    const result = run({ hot: { mode: "tb", tb: 80 } });
    a.equal(result.day1.hotTB, 50);
    a.ok(result.warnings.includes("hot_capped"), "warning present");
  });

  test("invalid inputs return errors instead of numbers", (a) => {
    const result = run({ dataTB: 0 }, { compressionRatio: 0 });
    a.equal(result.ok, false);
    a.ok(result.errors.includes("dataTB"), "dataTB error");
    a.ok(result.errors.includes("compressionRatio"), "compression error");
    a.equal(result.day1, null);
  });

  test("inputs and assumptions are not mutated", (a) => {
    const inputs = structuredClone({ ...REFERENCE_INPUTS, hot: { ...REFERENCE_INPUTS.hot } });
    const assumptions = { ...REFERENCE_ASSUMPTIONS };
    const before = JSON.stringify([inputs, assumptions]);
    computeSizing(inputs, assumptions);
    a.equal(JSON.stringify([inputs, assumptions]), before);
  });
};
