import { buildArchitecture } from "../../js/architecture.js";
import { QUESTIONS } from "../../js/questions.js";
import { createSession, setAssumption, setFieldValue, setStatus } from "../../js/session.js";
import { buildMigrationScene, buildTargetScene, contentHeight, sceneTexts, textWidth } from "../../js/ui/diagram.js";

const answer = (session, id, path, value, status = "confirmed") => setStatus(setFieldValue(session, id, path, value), id, status);
const fill = (session, entries) => entries.reduce((s, [id, path, value]) => answer(s, id, path, value), session);

const model = (session = createSession(), options) => buildArchitecture(session, options);
const withShards = (m, shards) => ({ ...m, cluster: { ...m.cluster, shards, nodes: shards * m.cluster.nodesPerShard } });

const item = (scene, id) => scene.items.find((i) => i.id === id);
const ofType = (scene, type) => scene.items.filter((i) => i.type === type);
const joined = (scene) => sceneTexts(scene).join("\n");

const rect = (i) => (i.type === "actor" ? { x: i.cx - i.r, y: i.cy - i.r, w: i.r * 2, h: i.r * 2 } : { x: i.x, y: i.y, w: i.w, h: i.h });
const overlaps = (p, q) => p.x < q.x + q.w && q.x < p.x + p.w && p.y < q.y + q.h && q.y < p.y + p.h;

const everything = (m) => [
  ["default", m],
  ["standby", model(fill(createSession(), [["rpo_rto", ["dr"], "dr_region_standby"], ["rpo_rto", ["rpoMin"], 5], ["rpo_rto", ["rtoMin"], 30]]))],
  ["multi", model(answer(createSession(), "rpo_rto", ["dr"], "multi_region_active"))],
  [
    "full",
    model(
      fill(createSession(), [
        ["deployment_pref", ["platform"], "atlas"],
        ["deployment_pref", ["region"], "Southeast Asia"],
        ["deployment_pref", ["residency"], "Data stays in Thailand"],
        ["rpo_rto", ["dr"], "dr_region_standby"],
        ["rpo_rto", ["rpoMin"], 5],
        ["rpo_rto", ["rtoMin"], 30],
        ["backup", ["retentionDays"], 35],
        ["backup", ["pitr"], "yes"],
        ["backup", ["pitrDays"], 7],
        ["analytics", ["kind"], "both"],
        ["latency_sla", ["readMs"], 10],
        ["retention", ["archive"], "yes_after_2y"],
        ["consolidation", ["layout"], "per_app"],
        ["non_prod", ["envs"], [{ env: "UAT", copies: 1, sizePct: 50 }, { env: "SIT", copies: 1 }, { env: "Perf", copies: 1 }]],
        ["current_servers", ["servers"], [{ engine: "oracle", vcpu: 32, ramGB: 256, allocTB: 20, usedTB: 12 }, { engine: "mssql", vcpu: 16, ramGB: 128 }, { engine: "other" }]],
        ["cutover", ["cdc"], "yes"],
        ["cutover", ["hours"], 4],
      ]),
    ),
  ],
  ["replica", model(fill(createSession(), [["data_total", ["tb"], 1], ["hot_data", ["mode"], "tb"], ["hot_data", ["tb"], 0.01]]))],
];

export default (test) => {
  test("target scene: a sharded cluster has mongos, config servers and collapsed shards", (a) => {
    const scene = buildTargetScene(model(), "en");
    const text = joined(scene);
    a.equal(scene.view, "target");
    a.ok(item(scene, "apps") && item(scene, "mongos") && item(scene, "csrs"), "apps, mongos and config servers");
    ["Applications", "mongos routers", "Config servers", "CSRS, 3 nodes", "Shard 1", "Shard 2", "16 more shards", "Shard 19", "3 nodes", "256 GB RAM", "32 vCPU"].forEach((s) => a.ok(text.includes(s), `has ${s}`));
    a.ok(!text.includes("Shard 3\n") && !text.includes("Shard 18"), "middle shards are collapsed");
    a.equal(ofType(scene, "box").filter((b) => b.id.startsWith("shard-")).length, 4, "two shards, a gap box and the last shard");
  });

  test("target scene: up to four shards are all drawn", (a) => {
    const scene = buildTargetScene(withShards(model(), 4), "en");
    a.deepEqual(scene.items.filter((i) => /^shard-\d+$/.test(i.id)).map((i) => i.title), ["Shard 1", "Shard 2", "Shard 3", "Shard 4"]);
    a.ok(!joined(scene).includes("more shards"), "no gap box");
    const five = buildTargetScene(withShards(model(), 5), "en");
    a.ok(joined(five).includes("2 more shards"), "five shards collapse");
  });

  test("target scene: node dots match the nodes per shard", (a) => {
    a.equal(item(buildTargetScene(model(), "en"), "shard-1").dots, 3);
    a.equal(item(buildTargetScene(model(answer(createSession(), "rpo_rto", ["dr"], "multi_region_active")), "en"), "shard-1").dots, 5);
    const three = model(setAssumption(answer(createSession(), "rpo_rto", ["dr"], "multi_region_active"), "multiRegionNodesPerShard", 3));
    a.equal(item(buildTargetScene(three, "en"), "shard-1").dots, 3);
  });

  test("target scene: a single replica set has no mongos and no config servers", (a) => {
    const scene = buildTargetScene(model(fill(createSession(), [["data_total", ["tb"], 1], ["hot_data", ["mode"], "tb"], ["hot_data", ["tb"], 0.01]])), "en");
    const text = joined(scene);
    a.ok(!item(scene, "mongos") && !item(scene, "csrs"), "no routers or config servers");
    a.ok(text.includes("Replica set"), "replica set title");
    a.ok(!text.includes("mongos"), "no mongos text");
    a.equal(ofType(scene, "arrow").length, 1, "one arrow from the applications");
  });

  test("target scene: the DR standby region adds a second boundary and an async arrow", (a) => {
    const single = buildTargetScene(model(), "en");
    a.ok(!ofType(single, "arrow").some((x) => x.kind === "async"), "no async arrow for a single region");
    a.ok(!item(single, "standby"), "no standby box");
    const scene = buildTargetScene(model(fill(createSession(), [["rpo_rto", ["dr"], "dr_region_standby"], ["rpo_rto", ["rpoMin"], 5], ["rpo_rto", ["rtoMin"], 30]])), "en");
    const text = joined(scene);
    a.ok(item(scene, "standby"), "standby box");
    a.ok(ofType(scene, "boundary").some((b) => b.title === "DR region"), "DR boundary");
    a.ok(ofType(scene, "arrow").some((x) => x.kind === "async"), "async arrow");
    ["async replication", "Standby members", "RPO 5 min, RTO 30 min"].forEach((s) => a.ok(text.includes(s), `has ${s}`));
  });

  test("target scene: multi-region active names the three regions and has no DR boundary", (a) => {
    const scene = buildTargetScene(model(answer(createSession(), "rpo_rto", ["dr"], "multi_region_active")), "en");
    a.ok(joined(scene).includes("Multi-region active, 3 regions"), "label");
    a.ok(!ofType(scene, "boundary").some((b) => b.title === "DR region"), "no DR boundary");
  });

  test("target scene: the platform sets the boundary title and the backup and archive names", (a) => {
    const platform = (kind) => model(fill(createSession(), [["deployment_pref", ["platform"], kind], ["backup", ["retentionDays"], 35], ["retention", ["archive"], "yes_after_1y"]]));
    const atlas = buildTargetScene(platform("atlas"), "en");
    a.ok(ofType(atlas, "boundary")[0].title.startsWith("MongoDB Atlas on Azure"), "atlas title");
    a.equal(item(atlas, "backup").title, "Cloud Backup");
    a.equal(item(atlas, "archive").title, "Online Archive");
    const ea = buildTargetScene(platform("ea"), "en");
    a.ok(ofType(ea, "boundary")[0].title.includes("Enterprise Advanced"), "ea title");
    a.equal(item(ea, "backup").title, "Backup, Ops Manager");
    a.equal(item(ea, "archive").title, "Archive tier");
    a.ok(ofType(buildTargetScene(model(), "en"), "boundary")[0].title.includes("Platform to be decided"), "undecided");
  });

  test("target scene: optional boxes appear only for answered questions", (a) => {
    const bare = buildTargetScene(model(), "en");
    ["backup", "analytics", "archive"].forEach((id) => a.ok(!item(bare, id), `no ${id} box`));
    const full = buildTargetScene(everything(model())[3][1], "en");
    ["backup", "analytics", "archive", "csrs"].forEach((id) => a.ok(item(full, id), `${id} box`));
    const text = joined(full);
    ["PITR 7 days", "Retention 35 days", "Read-only, reporting and batch", "Data older than 2 years"].forEach((s) => a.ok(text.includes(s), `has ${s}`));
  });

  test("target scene: notes carry latency, residency, layout and non-prod", (a) => {
    const text = joined(buildTargetScene(everything(model())[3][1], "en"));
    ["Latency SLA: read 10 ms (p95)", "Residency: Data stays in Thailand", "Drawn as one cluster, sized in total", "Non-prod: UAT ×1 (50%), SIT ×1, Perf ×1", "Region: Southeast Asia"].forEach((s) => a.ok(text.includes(s), `has ${s}`));
  });

  test("target scene: the numbers follow the period and the cost mode", (a) => {
    a.ok(joined(buildTargetScene(model(createSession(), { period: "horizon" }), "en")).includes("Shard 32"), "year 3 has 32 shards");
    a.ok(joined(buildTargetScene(model(createSession(), { mode: "cost" }), "en")).includes("Shard 14"), "cost mode has 14 shards");
  });

  test("target scene: boxes link to the question behind them", (a) => {
    const scene = buildTargetScene(everything(model())[3][1], "en");
    a.equal(item(scene, "backup").questionId, "backup");
    a.equal(item(scene, "analytics").questionId, "analytics");
    a.equal(item(scene, "archive").questionId, "retention");
    a.equal(item(scene, "standby").questionId, "rpo_rto");
    a.equal(item(scene, "latency").questionId, "latency_sla");
    scene.items.filter((i) => i.questionId).forEach((i) => a.ok(QUESTIONS.some((q) => q.id === i.questionId), `${i.id} links to a real question`));
  });

  test("migration scene: sources, bulk load, CDC, cutover and target", (a) => {
    const scene = buildMigrationScene(everything(model())[3][1], "en");
    const text = joined(scene);
    a.equal(scene.view, "migration");
    ["source-oracle", "source-mssql", "source-other", "load", "cdc", "cutover", "target"].forEach((id) => a.ok(item(scene, id), `${id} box`));
    ["Existing databases", "1. Initial bulk load", "2. CDC sync", "3. Cutover", "4 hours downtime window", "1 server", "32 vCPU, 256 GB RAM", "12 TB used of 20 TB", "MongoDB cluster", "19 shards × 3 nodes", "256 GB RAM per node"].forEach((s) => a.ok(text.includes(s), `has ${s}`));
    a.ok(ofType(scene, "arrow").some((x) => x.kind === "async"), "CDC arrow is dashed async");
  });

  test("migration scene: CDC only when it is not ruled out", (a) => {
    const cdc = (value) => buildMigrationScene(model(value === null ? createSession() : answer(createSession(), "cutover", ["cdc"], value)), "en");
    const no = cdc("no");
    a.ok(!item(no, "cdc"), "no CDC box");
    a.ok(!ofType(no, "arrow").some((x) => x.kind === "async"), "no async arrow");
    a.ok(item(cdc("yes"), "cdc"), "yes");
    const unsure = cdc(null);
    a.ok(item(unsure, "cdc"), "unanswered still shows the box");
    a.ok(joined(unsure).includes("To be confirmed"), "marked to be confirmed");
    a.ok(joined(unsure).includes("Window to be confirmed"), "no cutover window answered");
  });

  test("migration scene: unanswered sources show Oracle and MSSQL with no specs", (a) => {
    const scene = buildMigrationScene(model(), "en");
    const text = joined(scene);
    a.ok(item(scene, "source-oracle") && item(scene, "source-mssql") && !item(scene, "source-other"), "two engines");
    a.ok(text.includes("Specs to be confirmed"), "specs to be confirmed");
    a.equal(item(scene, "source-oracle").questionId, "current_servers");
  });

  test("migration scene: a single replica set target says so", (a) => {
    const scene = buildMigrationScene(everything(model())[4][1], "en");
    a.ok(joined(scene).includes("1 replica set × 3 nodes"));
  });

  test("scenes keep every item inside the canvas and no two boxes overlap", (a) => {
    everything(model()).forEach(([name, m]) => {
      [buildTargetScene(m, "en"), buildMigrationScene(m, "en")].forEach((scene) => {
        const where = `${name} ${scene.view}`;
        scene.items
          .filter((i) => i.type !== "arrow")
          .forEach((i) => {
            const r = rect(i);
            a.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= scene.width && r.y + r.h <= scene.height, `${where}: ${i.id} inside the canvas`);
          });
        scene.items.filter((i) => i.type === "arrow").forEach((arrow) =>
          arrow.points.forEach(([x, y]) => a.ok(x >= 0 && x <= scene.width && y >= 0 && y <= scene.height, `${where}: ${arrow.id} inside the canvas`)),
        );
        const solid = scene.items.filter((i) => ["box", "actor", "note", "legend"].includes(i.type));
        solid.forEach((p, i) => solid.slice(i + 1).forEach((q) => a.ok(!overlaps(rect(p), rect(q)), `${where}: ${p.id} and ${q.id} overlap`)));
      });
    });
  });

  test("scene item ids are unique", (a) => {
    everything(model()).forEach(([name, m]) =>
      [buildTargetScene(m, "en"), buildMigrationScene(m, "en")].forEach((scene) => a.equal(new Set(scene.items.map((i) => i.id)).size, scene.items.length, `${name} ${scene.view}`)),
    );
  });

  test("Thai scenes resolve every string and carry no prices", (a) => {
    everything(model()).forEach(([name, m]) =>
      ["en", "th"].forEach((lang) =>
        [buildTargetScene(m, lang), buildMigrationScene(m, lang)].forEach((scene) => {
          const text = joined(scene);
          a.ok(!text.includes("arch.") && !text.includes("undefined") && !text.includes("NaN"), `${name} ${lang} ${scene.view} resolved`);
          a.ok(!/[$€£฿]|USD|THB|price|discount|ราคา|ส่วนลด/i.test(text), `${name} ${lang} ${scene.view} no prices`);
        }),
      ),
    );
  });

  test("text fits inside its box in English and Thai", (a) => {
    everything(model()).forEach(([name, m]) =>
      ["en", "th"].forEach((lang) =>
        [buildTargetScene(m, lang), buildMigrationScene(m, lang)].forEach((scene) =>
          scene.items
            .filter((i) => i.type === "box")
            .forEach((box) => {
              const where = `${name} ${lang} ${scene.view} ${box.id}`;
              a.ok(contentHeight(box) + (box.dots > 0 ? 28 : 0) <= box.h, `${where}: text height ${contentHeight(box)} within ${box.h}`);
              [...box.titleLines.map((l) => textWidth(l, 13.5)), ...box.rows.map((l) => textWidth(l))].forEach((w) => a.ok(w <= box.w, `${where}: line width ${Math.round(w)} within ${box.w}`));
            }),
        ),
      ),
    );
  });

  test("an invalid model gives an empty scene instead of throwing", (a) => {
    const bad = model(answer(createSession(), "data_total", ["tb"], 0));
    a.equal(buildTargetScene(bad, "en").items.length, 0);
    a.equal(buildMigrationScene(bad, "en").items.length, 0);
  });
};
