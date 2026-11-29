// Architecture diagram. Two steps:
//   1. buildTargetScene / buildMigrationScene turn the architecture model into a
//      scene: plain data (boxes, arrows, notes) with coordinates. Pure, so Node tests it.
//   2. renderDiagram draws a scene as inline SVG. All colours come from CSS classes
//      and theme tokens, never from style attributes, so the strict CSP holds and
//      dark, light and print themes all work.
//
// Scene item types: boundary, box, actor, note, arrow, legend.

import { s } from "./dom.js";
import { t } from "../i18n.js";
import { formatNumber, formatTB } from "../format.js";
import { formatValue } from "../describe.js";
import { latencyText, nonProdText, rpoRtoText } from "../architecture.js";
import { isNum } from "../util.js";

const WIDTH = 1100;
const TOP = 20;
const EMPTY = Object.freeze({ view: "none", width: 0, height: 0, items: Object.freeze([]) });

// ---- Text fitting ----------------------------------------------------------
// SVG does not wrap text, so scenes wrap it with an estimate that errs wide.

const BODY = 12.5;
const TITLE = 13.5;

// Thai vowels and tone marks sit on a base letter and add no width.
const isMark = (c) => /[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]/.test(c);
const charWidth = (c, size) => (isMark(c) ? 0 : /[\u0e00-\u0e7f]/.test(c) ? 0.5 * size : c === " " ? 0.3 * size : 0.58 * size);

export const textWidth = (text, size = BODY) => [...String(text)].reduce((w, c) => w + charWidth(c, size), 0);

const wrap = (text, maxWidth, size = BODY) =>
  String(text)
    .split(" ")
    .reduce((lines, word) => {
      const last = lines[lines.length - 1];
      const joined = last === undefined ? word : `${last} ${word}`;
      return last !== undefined && textWidth(joined, size) > maxWidth ? [...lines, word] : [...lines.slice(0, -1), joined];
    }, []);

const PAD = 8;
const TITLE_STEP = 16;
const LINE_STEP = 17;

// Where the text of a box ends, from its top edge. Tests use it to catch overflow.
export const contentHeight = (item) => {
  const titleEnd = 22 + (item.titleLines.length - 1) * TITLE_STEP;
  return item.rows.length === 0 ? titleEnd + 8 : titleEnd + 20 + (item.rows.length - 1) * LINE_STEP + 6;
};

const box = ({ id, x, y, w, h, tone, title, lines = [], dots = 0, dashed = false, questionId = null }) => ({
  type: "box",
  id,
  x,
  y,
  w,
  h,
  tone,
  title,
  titleLines: wrap(title, w - 2 * PAD, TITLE),
  lines,
  rows: lines.flatMap((line) => wrap(line, w - 2 * PAD)),
  dots,
  dashed,
  questionId,
});

const actor = ({ id, cx, cy, r, tone, title }) => ({ type: "actor", id, cx, cy, r, tone, title, titleLines: wrap(title, 2 * r - 2 * PAD, TITLE) });

const NOTE_LINE = 16;

const note = ({ id, x, y, w, lines, questionId = null }) => {
  const wrapped = lines.flatMap((line) => wrap(line, w - 20));
  return { type: "note", id, x, y, w, h: wrapped.length * NOTE_LINE + 16, lines, rows: wrapped, questionId };
};

const arrow = ({ id, points, kind, label = "", labelAt = null }) => ({ type: "arrow", id, points, kind, label, labelRows: label ? label.split(" ") : [], labelAt });

const boundary = ({ id, x, y, w, h, tone, title, subtitle = "" }) => ({ type: "boundary", id, x, y, w, h, tone, title, subtitle });

// ---- Legend and notes ------------------------------------------------------

const LEGEND_W = 310;
const LEGEND_ROW = 24;

const legend = (entries, x, y, lang) => ({
  type: "legend",
  id: "legend",
  x,
  y,
  w: LEGEND_W,
  h: 40 + entries.length * LEGEND_ROW,
  title: t(lang, "arch.d.legend"),
  entries,
});

const NOTE_COLUMNS = Object.freeze([0, 390]);
const NOTE_W = 370;
const NOTE_GAP = 12;

// Notes flow into two columns, each new note into the shorter column.
const placeNotes = (defs, startY) =>
  defs.reduce(
    ({ items, ends }, def) => {
      const col = ends[1] < ends[0] ? 1 : 0;
      const placed = note({ ...def, x: NOTE_COLUMNS[col], y: ends[col], w: NOTE_W });
      return { items: [...items, placed], ends: ends.map((e, i) => (i === col ? placed.y + placed.h + NOTE_GAP : e)) };
    },
    { items: [], ends: [startY, startY] },
  );

const finish = (view, items, bottom) => Object.freeze({ view, width: WIDTH, height: bottom + TOP, items: Object.freeze(items) });

// ---- Target topology -------------------------------------------------------

const SHARD_H = 160;
const ROUTER_H = 56;
const ROW_GAP = 12;
const SLOT_GAP = 14;
const SLOT_MAX = 190;
const SUPPORT_H = 84;
const SUPPORT_MIN = 150;

const slotsOf = (shards) =>
  shards <= 4
    ? Array.from({ length: shards }, (_, i) => ({ kind: "shard", n: i + 1 }))
    : [{ kind: "shard", n: 1 }, { kind: "shard", n: 2 }, { kind: "gap", more: shards - 3 }, { kind: "shard", n: shards }];

const boundaryTitle = (m, lang) => t(lang, `arch.platform.${m.platform.kind}`);

const boundarySubtitle = (m, lang) =>
  [
    m.platform.region ? t(lang, "arch.d.region", { v: m.platform.region }) : t(lang, "arch.d.regionTbd"),
    `${t(lang, `arch.d.dr.${m.resilience.dr}`)}${m.resilience.assumed ? ` (${t(lang, "arch.v.assumed")})` : ""}`,
  ].join(" · ");

const shardSpec = (m, lang) => [
  t(lang, "arch.d.nodes", { n: m.cluster.nodesPerShard }),
  t(lang, "arch.d.ram", { gb: m.cluster.nodeRamGB }),
  t(lang, "arch.d.vcpu", { n: m.cluster.vcpuPerNode }),
  t(lang, "arch.d.disk", { v: formatTB(m.cluster.diskPerShardTB, lang) }),
];

const shardBoxes = (m, lang, x, y, innerW) => {
  const slots = m.cluster.topology === "replica_set" ? [{ kind: "replica" }] : slotsOf(m.cluster.shards);
  const single = slots.length === 1;
  const w = single ? Math.min(280, innerW) : Math.min(SLOT_MAX, Math.floor((innerW - SLOT_GAP * (slots.length - 1)) / slots.length));
  const total = w * slots.length + SLOT_GAP * (slots.length - 1);
  const startX = single ? x : x + Math.floor((innerW - total) / 2);
  return slots.map((slot, i) => {
    const at = { x: startX + i * (w + SLOT_GAP), y, w, h: SHARD_H, tone: "data" };
    if (slot.kind === "gap") return box({ ...at, id: "shard-gap", title: "…", lines: [t(lang, "arch.d.more", { n: slot.more })], dashed: true });
    const title = slot.kind === "replica" ? t(lang, "arch.d.replicaSet") : t(lang, "arch.d.shard", { n: slot.n });
    return box({ ...at, id: slot.kind === "replica" ? "shard-1" : `shard-${slot.n}`, title, lines: shardSpec(m, lang), dots: m.cluster.nodesPerShard });
  });
};

const backupTitle = (kind, lang) => (kind === "atlas" ? t(lang, "arch.d.backup.atlas") : kind === "ea" ? t(lang, "arch.d.backup.ea") : t(lang, "arch.d.backup"));

const backupLines = (backup, lang) => [
  isNum(backup.retentionDays) ? t(lang, "arch.d.retention", { v: formatValue(backup.retentionDays, "days", lang) }) : null,
  backup.pitr ? (isNum(backup.pitrDays) ? t(lang, "arch.d.pitrDays", { v: formatValue(backup.pitrDays, "days", lang) }) : t(lang, "arch.d.pitr")) : t(lang, "arch.d.noPitr"),
].filter(Boolean);

const supportDefs = (m, lang) =>
  [
    m.cluster.topology === "sharded" && { id: "csrs", tone: "data", title: t(lang, "arch.d.csrs"), lines: [t(lang, "arch.d.csrsLine")] },
    m.workload.analytics && { id: "analytics", tone: "data", title: t(lang, "arch.d.analytics"), lines: [t(lang, `arch.d.analytics.${m.workload.analytics}`)], questionId: "analytics" },
    m.data.backup && { id: "backup", tone: "cloud", title: backupTitle(m.platform.kind, lang), lines: backupLines(m.data.backup, lang), questionId: "backup" },
    m.data.archiveYears && {
      id: "archive",
      tone: "cloud",
      title: t(lang, m.platform.kind === "atlas" ? "arch.d.archive.atlas" : "arch.d.archive"),
      lines: [t(lang, "arch.d.archiveLine", { v: formatValue(m.data.archiveYears, "years", lang) })],
      questionId: "retention",
    },
  ].filter(Boolean);

// Support boxes fill rows left to right; more than fit in one row wrap to the next.
const supportBoxes = (defs, x, y, innerW) => {
  const perRow = Math.max(1, Math.floor((innerW + ROW_GAP) / (SUPPORT_MIN + ROW_GAP)));
  const rows = Math.ceil(defs.length / perRow);
  const inRow = Math.ceil(defs.length / rows);
  const w = Math.min(SLOT_MAX, Math.floor((innerW - ROW_GAP * (inRow - 1)) / inRow));
  return defs.map((def, i) => box({ ...def, x: x + (i % inRow) * (w + ROW_GAP), y: y + Math.floor(i / inRow) * (SUPPORT_H + ROW_GAP), w, h: SUPPORT_H }));
};

const supportHeight = (count, innerW) => {
  if (count === 0) return 0;
  const perRow = Math.max(1, Math.floor((innerW + ROW_GAP) / (SUPPORT_MIN + ROW_GAP)));
  const rows = Math.ceil(count / perRow);
  return rows * SUPPORT_H + (rows - 1) * ROW_GAP;
};

const noteDefs = (m, lang) =>
  [
    m.workload.latency && { id: "latency", questionId: "latency_sla", lines: [t(lang, "arch.d.noteLatency", { v: latencyText(m.workload.latency, lang) })] },
    m.platform.residency && { id: "residency", questionId: "deployment_pref", lines: [t(lang, "arch.d.noteResidency", { v: m.platform.residency })] },
    rpoRtoText(m.resilience, lang) && { id: "rporto", questionId: "rpo_rto", lines: [t(lang, "arch.d.noteRpoRto", { v: rpoRtoText(m.resilience, lang) })] },
    m.layout && { id: "layout", questionId: "consolidation", lines: [t(lang, `arch.d.layout.${m.layout}`)] },
    m.nonProd.length > 0 && { id: "nonprod", questionId: "non_prod", lines: [t(lang, "arch.d.noteNonProd", { v: nonProdText(m.nonProd, lang) })] },
  ].filter(Boolean);

const targetLegend = (m, lang, hasStandby, hasSupportCloud) => [
  { kind: "arrow", arrow: "sync", text: t(lang, "arch.d.legend.sync") },
  ...(hasStandby ? [{ kind: "arrow", arrow: "async", text: t(lang, "arch.d.legend.async") }] : []),
  { kind: "actor", tone: "actor", text: t(lang, "arch.d.legend.actor") },
  ...(m.cluster.topology === "sharded" ? [{ kind: "box", tone: "service", text: t(lang, "arch.d.legend.service") }] : []),
  { kind: "box", tone: "data", text: t(lang, "arch.d.legend.data") },
  ...(hasSupportCloud ? [{ kind: "box", tone: "cloud", text: t(lang, "arch.d.legend.cloud") }] : []),
  { kind: "box", tone: "note", dashed: true, text: t(lang, "arch.d.legend.note") },
];

export const buildTargetScene = (m, lang) => {
  if (!m?.ok) return EMPTY;
  const sharded = m.cluster.topology === "sharded";
  const standby = m.resilience.dr === "dr_region_standby";
  const boundaryX = 170;
  const mainW = standby ? 560 : 890;
  const innerX = boundaryX + 20;
  const innerW = mainW - 40;

  const routerY = TOP + 66;
  const shardY = sharded ? routerY + ROUTER_H + 32 : TOP + 70;
  const shards = shardBoxes(m, lang, innerX, shardY, innerW);
  const supports = supportDefs(m, lang);
  const supportY = shardY + SHARD_H + 24;
  const boundaryBottom = (supports.length > 0 ? supportY + supportHeight(supports.length, innerW) : shardY + SHARD_H) + 20;
  const boundaryH = boundaryBottom - TOP;

  const router = sharded ? [box({ id: "mongos", x: innerX, y: routerY, w: innerW, h: ROUTER_H, tone: "service", title: t(lang, "arch.d.mongos"), lines: [t(lang, "arch.d.mongosLine")] })] : [];
  const appsY = sharded ? routerY + ROUTER_H / 2 : shardY + SHARD_H / 2;
  const routes = sharded ? shards.map((b, i) => arrow({ id: `route-${i}`, kind: "sync", points: [[b.x + b.w / 2, routerY + ROUTER_H], [b.x + b.w / 2, shardY]] })) : [];
  const last = shards[shards.length - 1];
  const standbyX = boundaryX + mainW + 80;

  const standbyItems = standby
    ? [
        boundary({ id: "dr-region", x: standbyX, y: TOP, w: WIDTH - 20 - standbyX, h: boundaryH, tone: "dr", title: t(lang, "arch.d.drRegion") }),
        box({ id: "standby", x: standbyX + 20, y: shardY, w: WIDTH - 20 - standbyX - 40, h: SHARD_H, tone: "data", title: t(lang, "arch.d.standby"), lines: [t(lang, "arch.d.standbyLine1"), t(lang, "arch.d.standbyLine2")], questionId: "rpo_rto" }),
        arrow({
          id: "replication",
          kind: "async",
          points: [[last.x + last.w, shardY + SHARD_H / 2], [standbyX + 20, shardY + SHARD_H / 2]],
          label: t(lang, "arch.d.replication"),
          labelAt: [boundaryX + mainW + 40, shardY + SHARD_H / 2 - 24],
        }),
      ]
    : [];

  const placed = placeNotes(noteDefs(m, lang), boundaryBottom + 24);
  const entries = targetLegend(m, lang, standby, supports.some((d) => d.tone === "cloud"));
  const legendItem = legend(entries, WIDTH - 20 - LEGEND_W, boundaryBottom + 24, lang);

  const items = [
    boundary({ id: "cluster", x: boundaryX, y: TOP, w: mainW, h: boundaryH, tone: "cloud", title: boundaryTitle(m, lang), subtitle: boundarySubtitle(m, lang) }),
    ...standbyItems.filter((i) => i.type === "boundary"),
    actor({ id: "apps", cx: 70, cy: appsY, r: 48, tone: "actor", title: t(lang, "arch.d.apps") }),
    arrow({ id: "apps-in", kind: "sync", points: [[118, appsY], [innerX, appsY]] }),
    ...router,
    ...routes,
    ...shards,
    ...standbyItems.filter((i) => i.type !== "boundary"),
    ...supportBoxes(supports, innerX, supportY, innerW),
    ...placed.items,
    legendItem,
  ];
  return finish("target", items, Math.max(Math.max(...placed.ends) - NOTE_GAP, legendItem.y + legendItem.h));
};

// ---- Migration path --------------------------------------------------------

const SOURCE_W = 250;
const SOURCE_H = 100;
const SOURCE_GAP = 14;
const STEP_H = 88;
const STEP_GAP = 24;

const sourceLines = (src, lang) => {
  const specs = [isNum(src.vcpu) ? t(lang, "arch.d.specVcpu", { n: formatNumber(src.vcpu, lang) }) : null, isNum(src.ramGB) ? t(lang, "arch.d.specRam", { n: formatNumber(src.ramGB, lang) }) : null].filter(Boolean);
  const storage = isNum(src.usedTB) && isNum(src.allocTB)
    ? t(lang, "arch.d.storageBoth", { used: formatNumber(src.usedTB, lang), alloc: formatNumber(src.allocTB, lang) })
    : isNum(src.allocTB)
      ? t(lang, "arch.d.storageAlloc", { alloc: formatNumber(src.allocTB, lang) })
      : isNum(src.usedTB)
        ? t(lang, "arch.d.storageUsed", { used: formatNumber(src.usedTB, lang) })
        : null;
  const servers = isNum(src.servers) ? t(lang, src.servers === 1 ? "arch.d.servers.one" : "arch.d.servers.many", { n: src.servers }) : null;
  const facts = [servers, specs.length > 0 ? specs.join(", ") : null, storage].filter(Boolean);
  return specs.length === 0 && !storage ? [...(servers ? [servers] : []), t(lang, "arch.d.sourceTbd")] : facts;
};

const migrationLegend = (m, lang, hasCdc) => [
  { kind: "arrow", arrow: "sync", text: t(lang, "arch.d.legend.sync") },
  ...(hasCdc ? [{ kind: "arrow", arrow: "async", text: t(lang, "arch.d.legend.async") }] : []),
  { kind: "box", tone: "legacy", text: t(lang, "arch.d.legend.legacy") },
  { kind: "box", tone: "stream", text: t(lang, "arch.d.legend.step") },
  { kind: "box", tone: "service", text: t(lang, "arch.d.cutover").replace(/^\d+\.\s*/, "") },
  { kind: "box", tone: "data", text: t(lang, "arch.d.legend.data") },
];

export const buildMigrationScene = (m, lang) => {
  if (!m?.ok) return EMPTY;
  const { sources, cdc, cdcAssumed, cutoverHours } = m.migration;
  const hasCdc = cdc !== "no";
  const sourcesH = Math.max(250, 52 + sources.length * (SOURCE_H + SOURCE_GAP) + 6);
  const midY = TOP + sourcesH / 2;
  const boxesH = sources.length * SOURCE_H + (sources.length - 1) * SOURCE_GAP;
  const firstY = TOP + 52 + (sourcesH - 52 - 12 - boxesH) / 2;

  const loadX = 330;
  const stepW = 210;
  const cutX = 610;
  const cutW = 180;
  const targetX = 850;
  const loadY = hasCdc ? midY - STEP_H - STEP_GAP / 2 : midY - STEP_H / 2;
  const cdcY = midY + STEP_GAP / 2;
  const cutH = hasCdc ? 2 * STEP_H + STEP_GAP : STEP_H;
  const loadMid = loadY + STEP_H / 2;
  const cdcMid = cdcY + STEP_H / 2;

  const clusterText = m.cluster.topology === "sharded" ? t(lang, "arch.d.targetShards", { n: formatNumber(m.cluster.shards, lang), m: m.cluster.nodesPerShard }) : t(lang, "arch.d.targetReplica", { m: m.cluster.nodesPerShard });
  const cutLines = [isNum(cutoverHours) ? t(lang, "arch.d.cutoverWindow", { v: formatValue(cutoverHours, "hours", lang) }) : t(lang, "arch.d.cutoverTbd"), t(lang, "arch.d.cutoverLine")];

  const cdcItems = hasCdc
    ? [
        box({ id: "cdc", x: loadX, y: cdcY, w: stepW, h: STEP_H, tone: "stream", dashed: true, title: t(lang, "arch.d.cdc"), lines: [t(lang, "arch.d.cdcLine1"), t(lang, "arch.d.cdcLine2"), ...(cdc === "unsure" || cdcAssumed ? [t(lang, "arch.d.cdcTbc")] : [])], questionId: "cutover" }),
        arrow({ id: "cdc-in", kind: "async", points: [[SOURCE_W, cdcMid], [loadX, cdcMid]] }),
        arrow({ id: "cdc-out", kind: "async", points: [[loadX + stepW, cdcMid], [cutX, cdcMid]] }),
      ]
    : [];

  const entries = migrationLegend(m, lang, hasCdc);
  const legendItem = legend(entries, WIDTH - 20 - LEGEND_W, TOP + sourcesH + 24, lang);

  const items = [
    boundary({ id: "sources", x: 0, y: TOP, w: SOURCE_W, h: sourcesH, tone: "legacy", title: t(lang, "arch.d.sources") }),
    ...sources.map((src, i) =>
      box({ id: `source-${src.engine}`, x: 16, y: firstY + i * (SOURCE_H + SOURCE_GAP), w: SOURCE_W - 32, h: SOURCE_H, tone: "legacy", title: t(lang, `arch.d.engine.${src.engine}`), lines: sourceLines(src, lang), questionId: "current_servers" }),
    ),
    box({ id: "load", x: loadX, y: loadY, w: stepW, h: STEP_H, tone: "stream", title: t(lang, "arch.d.load"), lines: [t(lang, "arch.d.loadLine1"), t(lang, "arch.d.loadLine2")] }),
    arrow({ id: "load-in", kind: "sync", points: [[SOURCE_W, loadMid], [loadX, loadMid]] }),
    arrow({ id: "load-out", kind: "sync", points: [[loadX + stepW, loadMid], [cutX, loadMid]] }),
    ...cdcItems,
    box({ id: "cutover", x: cutX, y: loadY, w: cutW, h: cutH, tone: "service", title: t(lang, "arch.d.cutover"), lines: cutLines, questionId: "cutover" }),
    arrow({ id: "cutover-out", kind: "sync", points: [[cutX + cutW, midY], [targetX, midY]] }),
    box({
      id: "target",
      x: targetX,
      y: midY - 70,
      w: WIDTH - 20 - targetX,
      h: 140,
      tone: "data",
      title: t(lang, "arch.d.target"),
      lines: [clusterText, t(lang, "arch.d.targetRam", { gb: m.cluster.nodeRamGB }), t(lang, `arch.platform.${m.platform.kind}`)],
    }),
    legendItem,
  ];
  return finish("migration", items, legendItem.y + legendItem.h);
};

// ---- Text of a scene (tests, labels) ----------------------------------------

export const sceneTexts = (scene) =>
  scene.items.flatMap((i) => {
    switch (i.type) {
      case "box":
        return [i.title, ...i.lines];
      case "actor":
        return [i.title];
      case "note":
        return i.lines;
      case "boundary":
        return [i.title, i.subtitle].filter(Boolean);
      case "arrow":
        return i.label ? [i.label] : [];
      case "legend":
        return [i.title, ...i.entries.map((e) => e.text)];
      default:
        return [];
    }
  });

// ---- SVG -------------------------------------------------------------------

const KINDS = Object.freeze(["sync", "async", "legacy"]);

const label = (text, x, y, cls, anchor = "middle") => s("text", { x, y, class: cls, "text-anchor": anchor, text });

const lines = (item, x, base, step, cls, anchor) => item.map((text, i) => label(text, x, base + i * step, cls, anchor));

const stackedTitle = (item, x, y) => lines(item.titleLines, x, y + 22, TITLE_STEP, "dg-title");

const shape = (tag, props, tone, dashed) => s(tag, { ...props, class: ["dg-shape", `tone-${tone}`, dashed && "is-dashed"] });

const dotRow = (item) =>
  Array.from({ length: item.dots }, (_, i) => {
    const span = (item.dots - 1) * 18;
    return s("circle", { cx: item.x + item.w / 2 - span / 2 + i * 18, cy: item.y + item.h - 22, r: 6, class: "dg-dot" });
  });

const boxNode = (item) => [
  shape("rect", { x: item.x, y: item.y, width: item.w, height: item.h, rx: 10 }, item.tone, item.dashed),
  stackedTitle(item, item.x + item.w / 2, item.y),
  lines(item.rows, item.x + item.w / 2, item.y + 22 + (item.titleLines.length - 1) * TITLE_STEP + 20, LINE_STEP, "dg-text"),
  dotRow(item),
];

const actorNode = (item) => {
  const top = item.cy - ((item.titleLines.length - 1) * TITLE_STEP) / 2 + 4;
  return [shape("circle", { cx: item.cx, cy: item.cy, r: item.r }, item.tone, false), lines(item.titleLines, item.cx, top, TITLE_STEP, "dg-title")];
};

const noteNode = (item) => [
  shape("rect", { x: item.x, y: item.y, width: item.w, height: item.h, rx: 8 }, "note", true),
  lines(item.rows, item.x + 10, item.y + 20, NOTE_LINE, "dg-text", "start"),
];

const boundaryNode = (item) => [
  shape("rect", { x: item.x, y: item.y, width: item.w, height: item.h, rx: 16 }, item.tone, false),
  label(item.title, item.x + 16, item.y + 26, "dg-boundary-title", "start"),
  item.subtitle ? label(item.subtitle, item.x + 16, item.y + 46, "dg-boundary-sub", "start") : null,
];

const arrowNode = (item, idPrefix) => {
  const kind = KINDS.includes(item.kind) ? item.kind : "sync";
  const path = item.points.map(([x, y], i) => `${i === 0 ? "M" : "L"}${x} ${y}`).join(" ");
  const [lx, ly] = item.labelAt ?? [0, 0];
  const first = ly - ((item.labelRows.length - 1) * 13) / 2;
  return [s("path", { d: path, class: ["dg-line", `kind-${kind}`], "marker-end": `url(#${idPrefix}-head-${kind})` }), lines(item.labelRows, lx, first, 13, "dg-label")];
};

const legendEntry = (entry, item, idPrefix, i) => {
  const y = item.y + 48 + i * LEGEND_ROW;
  const x = item.x + 16;
  const swatch =
    entry.kind === "arrow"
      ? s("path", { d: `M${x} ${y} L${x + 36} ${y}`, class: ["dg-line", `kind-${entry.arrow}`], "marker-end": `url(#${idPrefix}-head-${entry.arrow})` })
      : entry.kind === "actor"
        ? shape("circle", { cx: x + 18, cy: y, r: 9 }, entry.tone, false)
        : shape("rect", { x, y: y - 9, width: 36, height: 18, rx: 4 }, entry.tone, entry.dashed === true);
  return [swatch, label(entry.text, x + 52, y + 4, "dg-text", "start")];
};

const legendNode = (item, idPrefix) => [
  s("rect", { x: item.x, y: item.y, width: item.w, height: item.h, rx: 10, class: "dg-shape tone-panel" }),
  label(item.title, item.x + 16, item.y + 24, "dg-title", "start"),
  item.entries.map((entry, i) => legendEntry(entry, item, idPrefix, i)),
];

const markers = (idPrefix) =>
  s(
    "defs",
    {},
    KINDS.map((kind) =>
      s("marker", { id: `${idPrefix}-head-${kind}`, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 10, markerHeight: 10, markerUnits: "userSpaceOnUse", orient: "auto" }, s("path", { d: "M0 0 L10 5 L0 10 Z", class: `dg-head kind-${kind}` })),
    ),
  );

const spokenLabel = (item) => [item.title, ...(item.lines ?? [])].filter(Boolean).join(". ");

// A box with a question becomes a link when the caller can handle the selection.
const interactive = (item, children, onSelect) => {
  if (!onSelect || !item.questionId) return s("g", { class: "dg-node", "data-node": item.id }, children);
  const pick = () => onSelect(item.questionId);
  return s(
    "g",
    {
      class: "dg-node is-link",
      "data-node": item.id,
      role: "link",
      tabindex: 0,
      "aria-label": spokenLabel(item),
      onClick: pick,
      onKeydown: (e) => {
        if (e.key === "Enter" || e.key === " ") {
          // Stop here: the app also reads Enter, and on the new question it would skip ahead.
          e.preventDefault();
          e.stopPropagation();
          pick();
        }
      },
    },
    children,
  );
};

const drawItem = (item, idPrefix, onSelect) => {
  switch (item.type) {
    case "boundary":
      return s("g", { class: "dg-boundary", "data-node": item.id }, boundaryNode(item));
    case "box":
      return interactive(item, boxNode(item), onSelect);
    case "actor":
      return s("g", { class: "dg-node", "data-node": item.id }, actorNode(item));
    case "note":
      return interactive({ ...item, title: "" }, noteNode(item), onSelect);
    case "arrow":
      return s("g", { class: "dg-arrow", "data-node": item.id }, arrowNode(item, idPrefix));
    case "legend":
      return s("g", { class: "dg-legend", "data-node": item.id }, legendNode(item, idPrefix));
    default:
      return null;
  }
};

// Boundaries first, then arrows, then boxes, so a box is never hidden by a line.
const ORDER = Object.freeze({ boundary: 0, arrow: 1, box: 2, actor: 2, note: 2, legend: 2 });

export const renderDiagram = (scene, { idPrefix = "dg", onSelect = null, label: ariaLabel = "", light = false } = {}) =>
  s(
    "svg",
    {
      class: ["diagram", light && "is-light"],
      viewBox: `0 0 ${scene.width} ${scene.height}`,
      role: "group",
      "aria-label": ariaLabel,
      focusable: "false",
    },
    markers(idPrefix),
    [...scene.items].sort((a, b) => ORDER[a.type] - ORDER[b.type]).map((item) => drawItem(item, idPrefix, onSelect)),
  );
