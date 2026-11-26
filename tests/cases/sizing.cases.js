import { computeSizing, DEFAULT_ASSUMPTIONS, hotTBFromWindow, indexSensitivity, optimizeCost, quickEstimate } from "../../js/sizing.js";

// The reference case from the brief. It pins the brief's original formulas:
// cacheFillTarget 1 reproduces "cache = 0.5 x (RAM - 1)" with no eviction margin.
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
  cacheFillTarget: 1,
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
    a.equal(DEFAULT_ASSUMPTIONS.cacheFillTarget, 0.8);
    a.equal(DEFAULT_ASSUMPTIONS.indexBytesPerEntry, 40);
    a.equal(computeSizing(REFERENCE_INPUTS).day1.shards, 19, "defaults apply the 80% cache fill target");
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
    a.equal(DEFAULT_ASSUMPTIONS.multiRegionNodesPerShard, 5, "default stays 5");
  });

  test("multi-region active can use 3 nodes per shard (one per region)", (a) => {
    const result = run({ drMode: "multi_region_active" }, { multiRegionNodesPerShard: 3 });
    a.equal(result.day1.nodesPerShard, 3);
    a.equal(result.day1.nodes, 45, "15 shards x 3");
    a.equal(result.horizon.nodes, result.horizon.shards * 3, "horizon too");
    a.equal(result.day1.shards, 15, "shard count does not change");
  });

  test("the multi-region node setting does not touch single-region or standby", (a) => {
    a.equal(run({ drMode: "single_region" }, { multiRegionNodesPerShard: 5 }).day1.nodesPerShard, 3);
    a.equal(run({ drMode: "dr_region_standby" }, { multiRegionNodesPerShard: 5 }).day1.nodesPerShard, 3);
  });

  test("multi-region nodes per shard must be 3 or 5", (a) => {
    a.ok(run({}, { multiRegionNodesPerShard: 4 }).errors.includes("multiRegionNodesPerShard"), "4");
    a.ok(run({}, { multiRegionNodesPerShard: 7 }).errors.includes("multiRegionNodesPerShard"), "7");
    a.ok(run({}, { multiRegionNodesPerShard: 3 }).ok, "3");
    a.ok(run({}, { multiRegionNodesPerShard: 5 }).ok, "5");
  });

  test("optimize cost keeps the multi-region node setting", (a) => {
    const opt = optimizeCost({ ...REFERENCE_INPUTS, drMode: "multi_region_active" }, { ...REFERENCE_ASSUMPTIONS, multiRegionNodesPerShard: 3 });
    a.equal(opt.result.day1.nodesPerShard, 3);
    a.equal(opt.baseline.day1.nodesPerShard, 3);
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

  // ---- Cache fill target (WiredTiger evicts above ~80% fill) ----

  test("cache fill target 80% leaves 102 GB usable of 127.5 GB, so 19 shards by RAM", (a) => {
    const { day1 } = run({}, { cacheFillTarget: 0.8 });
    a.equal(day1.cachePerNodeGB, 127.5, "cachePerNodeGB");
    a.approx(day1.usableCachePerNodeGB, 102, 1e-9, "usable cache");
    a.equal(day1.shardsByRam, 19, "ceil(1840 / 102)");
    a.equal(day1.shards, 19, "shards");
    a.equal(run({}, { cacheFillTarget: 0.8 }).horizon.shards, 32, "year 3");
  });

  test("cache fill target 100% reproduces the brief (15 shards)", (a) => {
    const { day1 } = run();
    a.equal(day1.usableCachePerNodeGB, 127.5);
    a.equal(day1.shards, 15);
  });

  test("usable cache total is what the RAM bar compares against", (a) => {
    const { day1 } = run({}, { cacheFillTarget: 0.8 });
    a.approx(day1.usableCacheGB, 102 * 19, 1e-9, "usableCacheGB");
  });

  test("cache fill target must be above 0 and at most 1", (a) => {
    a.ok(run({}, { cacheFillTarget: 0 }).errors.includes("cacheFillTarget"), "0");
    a.ok(run({}, { cacheFillTarget: 1.2 }).errors.includes("cacheFillTarget"), "1.2");
    a.ok(run({}, { cacheFillTarget: 0.5 }).ok, "0.5");
  });

  // ---- Index entry size ----

  test("bytes per index entry is an assumption that scales index size", (a) => {
    a.approx(run({}, { indexBytesPerEntry: 80 }).day1.indexTB, 1.68, 1e-9, "80 B doubles 0.84 TB");
    a.ok(run({}, { indexBytesPerEntry: 0 }).errors.includes("indexBytesPerEntry"), "0 is invalid");
  });

  test("index sensitivity lists shards for each entry size and never decreases", (a) => {
    const rows = indexSensitivity({ ...REFERENCE_INPUTS }, { ...REFERENCE_ASSUMPTIONS, cacheFillTarget: 0.8 }, [20, 40, 80, 120]);
    a.deepEqual(rows.map((r) => r.bytes), [20, 40, 80, 120], "bytes");
    a.equal(rows[1].shards, 19, "40 B is the current default");
    a.ok(rows[0].shards <= rows[1].shards && rows[1].shards <= rows[2].shards && rows[2].shards <= rows[3].shards, "monotonic");
    a.ok(rows[3].indexTB > rows[0].indexTB, "index TB grows");
    a.deepEqual(rows.map((r) => typeof r.binding), ["string", "string", "string", "string"], "binding");
  });

  // ---- CPU and IOPS ----

  test("peak ops fall back to the averages when no peak is given", (a) => {
    const { day1 } = run();
    a.equal(day1.peakRead, 5000, "peakRead");
    a.equal(day1.peakWrite, 5000, "peakWrite");
    a.equal(run({ readPeak: null, writePeak: null }).day1.peakWrite, 5000, "null peak");
  });

  test("a peak below the average is raised to the average", (a) => {
    a.equal(run({ writePeak: 100 }).day1.peakWrite, 5000);
  });

  test("CPU: shardsByCpu = ceil((peak reads + peak writes) / 4,000 / vCPU per node)", (a) => {
    // 256 GB nodes: 32 vCPU. 300,000 ops / 4,000 = 75 cores -> ceil(75 / 32) = 3.
    const { day1 } = run({ readPeak: 200000, writePeak: 100000 });
    a.equal(day1.cores, 75, "cores");
    a.equal(day1.vcpuPerNode, 32, "vcpuPerNode");
    a.equal(day1.shardsByCpu, 3, "shardsByCpu");
  });

  test("IOPS: shardsByIops = ceil(peak writes / IOPS per node)", (a) => {
    a.equal(run({ writePeak: 100000 }).day1.shardsByIops, 9, "ceil(100000 / 12228)");
    a.equal(run({ writePeak: 12228 }).day1.shardsByIops, 1, "exactly one node");
  });

  test("the highest dimension wins: IOPS can bind", (a) => {
    const result = run({ writePeak: 200000, hot: { mode: "tb", tb: 0.1 }, dataTB: 5 });
    a.equal(result.day1.shardsByIops, 17, "ceil(200000 / 12228)");
    a.equal(result.day1.shards, 17);
    a.equal(result.binding, "iops");
  });

  test("the highest dimension wins: CPU can bind", (a) => {
    const result = run({ readPeak: 900000, writePeak: 1000, hot: { mode: "tb", tb: 0.1 }, dataTB: 5 });
    a.equal(result.day1.shardsByCpu, 8, "ceil(226.25 / 32)");
    a.equal(result.binding, "cpu");
  });

  test("peak ops grow with the write growth rate in the horizon year", (a) => {
    const { horizon } = run({ readPeak: 10000, writePeak: 8000 });
    a.approx(horizon.peakRead, 10000 * 1.728, 1e-6, "peakRead");
    a.approx(horizon.peakWrite, 8000 * 1.728, 1e-6, "peakWrite");
  });

  test("vCPU per node follows the RAM tier, and can be overridden", (a) => {
    a.equal(run({}, { nodeRamGB: 128 }).day1.vcpuPerNode, 16);
    a.equal(run({}, { nodeRamGB: 384 }).day1.vcpuPerNode, 48);
    a.equal(run({}, { vcpuPerNode: 64 }).day1.vcpuPerNode, 64);
  });

  test("CPU and IOPS do not change the reference result", (a) => {
    const { day1 } = run();
    a.equal(day1.shardsByCpu, 1, "cpu");
    a.equal(day1.shardsByIops, 1, "iops");
    a.equal(run().binding, "memory");
  });

  // ---- Quick approximate method (cross-check) ----

  const TUTORIAL_NODE = { nodeRamGB: 64, vcpuPerNode: 16, iopsPerNode: 12228, maxDiskPerShardTB: 4 };

  test("quick method reproduces the tutorial worked example (19.4 TB, 75k ops, 80% reads)", (a) => {
    const q = quickEstimate({ ...REFERENCE_INPUTS, dataTB: 19.4, readPeak: 60000, writePeak: 15000 }, TUTORIAL_NODE);
    a.approx(q.storageTB, 9.7, 1e-9, "50% of raw");
    a.approx(q.ramGB, 1940, 1e-6, "10% of raw");
    a.approx(q.cores, 18.75, 1e-9, "75,000 / 4,000");
    a.approx(q.iops, 15000, 1e-9, "peak writes");
    a.deepEqual(q.shardsBy, { storage: 3, ram: 31, cpu: 2, iops: 2 }, "shards per dimension");
    a.equal(q.shards, 31, "highest wins");
    a.equal(q.binding, "memory");
  });

  test("quick method bounds the write share between 5% and 95%", (a) => {
    const lowWrites = quickEstimate({ ...REFERENCE_INPUTS, readAvg: 0, writeAvg: 0, readPeak: 100000, writePeak: 100 }, TUTORIAL_NODE);
    a.approx(lowWrites.iops, 100100 * 0.05, 1e-6, "5% floor");
    const highWrites = quickEstimate({ ...REFERENCE_INPUTS, readAvg: 0, writeAvg: 0, readPeak: 100, writePeak: 100000 }, TUTORIAL_NODE);
    a.approx(highWrites.iops, 100100 * 0.95, 1e-6, "95% cap");
  });

  test("quick method on the reference case lands within 2x of the detailed method", (a) => {
    const detailed = run({}, { cacheFillTarget: 0.8 });
    const q = quickEstimate(detailed.inputs, detailed.assumptions);
    a.ok(q.shards >= 1, "positive");
    a.equal(q.shardsBy.ram, 20, "10% of 50 TB = 5,000 GB over 256 GB nodes");
    a.equal(q.shardsBy.storage, 7, "25 TB over 4 TB");
    a.ok(q.shards / detailed.day1.shards < 2 && detailed.day1.shards / q.shards < 2, "same ballpark");
  });

  // ---- Index share kept in RAM (used by the cost lever) ----

  test("index share in RAM scales the working set: 0.84 x 50% + 1 TB = 1.42 TB", (a) => {
    const { day1 } = run({}, { indexInRamFraction: 0.5 });
    a.approx(day1.workingSetTB, 1.42, 1e-9, "workingSetTB");
    a.approx(run().day1.workingSetTB, 1.84, 1e-9, "default keeps every index entry in RAM");
    a.ok(run({}, { indexInRamFraction: 0 }).errors.includes("indexInRamFraction"), "0 is invalid");
    a.ok(run({}, { indexInRamFraction: 1.5 }).errors.includes("indexInRamFraction"), "above 1 is invalid");
  });

  // ---- Optimize cost: fewer shards, not best practice ----

  const optimize = (inputs = {}, assumptions = {}) =>
    optimizeCost({ ...REFERENCE_INPUTS, ...inputs }, { ...REFERENCE_ASSUMPTIONS, cacheFillTarget: 0.8, ...assumptions });
  const lever = (opt, id) => opt.levers.find((l) => l.id === id);

  test("optimize cost on the reference case: 19 shards drop to 14, from the working set alone", (a) => {
    const opt = optimize();
    a.equal(opt.baseline.day1.shards, 19, "best practice");
    a.equal(opt.result.day1.shards, 14, "optimized day 1");
    a.equal(opt.result.horizon.shards, 25, "optimized year 3");
    a.equal(opt.baseline.horizon.shards, 32, "best practice year 3");
    a.deepEqual(opt.levers.map((l) => l.id), ["working_set", "peak_to_avg", "compression", "disk_fill"]);
    a.deepEqual(lever(opt, "working_set").saved, { day1: 5, horizon: 7 });
    a.deepEqual(lever(opt, "disk_fill").saved, { day1: 0, horizon: 0 }, "memory-bound: disk does not help");
    a.deepEqual(opt.saved, { day1: 5, horizon: 7 });
  });

  test("optimize cost applies exactly the four levers to the result's assumptions and inputs", (a) => {
    const { result } = optimize();
    a.equal(result.assumptions.indexInRamFraction, 0.5);
    a.equal(result.assumptions.compressionRatio, 3);
    a.equal(result.assumptions.diskFillTarget, 0.85);
    a.equal(result.inputs.readPeak, null);
    a.equal(result.inputs.writePeak, null);
  });

  test("sizing on average instead of peak removes CPU shards", (a) => {
    const opt = optimize({ readPeak: 900000, writePeak: 1000, dataTB: 5, hot: { mode: "tb", tb: 0.1 } });
    a.equal(opt.baseline.day1.shards, 8, "CPU-bound at peak");
    a.equal(opt.result.day1.shards, 2);
    a.equal(lever(opt, "peak_to_avg").saved.day1, 6);
  });

  test("a disk-bound case is helped by disk fill and compression", (a) => {
    const opt = optimize({ dataTB: 200, indexCount: 2, hot: { mode: "tb", tb: 0.5 } });
    a.ok(lever(opt, "disk_fill").saved.day1 > 0, "disk fill saves shards");
    a.ok(lever(opt, "compression").saved.day1 > 0, "compression saves shards");
    a.ok(opt.result.day1.shards < opt.baseline.day1.shards, "fewer in total");
  });

  test("levers never make things worse, and mark when they change nothing", (a) => {
    const opt = optimize({}, { compressionRatio: 4, diskFillTarget: 0.9, indexInRamFraction: 0.4 });
    a.equal(lever(opt, "compression").changed, false, "already above 3x");
    a.equal(lever(opt, "disk_fill").changed, false, "already above 85%");
    a.equal(lever(opt, "working_set").changed, false, "already below 50%");
    a.equal(opt.result.assumptions.compressionRatio, 4);
    a.equal(opt.result.assumptions.diskFillTarget, 0.9);
    a.equal(opt.result.assumptions.indexInRamFraction, 0.4);
    a.ok(opt.result.day1.shards <= opt.baseline.day1.shards, "never above best practice");
    a.equal(lever(opt, "peak_to_avg").changed, false, "no peaks given: average already used");
  });

  test("optimize cost does not mutate its arguments and reports invalid inputs", (a) => {
    const inputs = structuredClone({ ...REFERENCE_INPUTS, hot: { ...REFERENCE_INPUTS.hot } });
    const assumptions = { ...REFERENCE_ASSUMPTIONS };
    const before = JSON.stringify([inputs, assumptions]);
    optimizeCost(inputs, assumptions);
    a.equal(JSON.stringify([inputs, assumptions]), before, "not mutated");
    const bad = optimizeCost({ ...REFERENCE_INPUTS, dataTB: 0 }, REFERENCE_ASSUMPTIONS);
    a.equal(bad.ok, false);
    a.ok(bad.errors.includes("dataTB"));
  });
};
