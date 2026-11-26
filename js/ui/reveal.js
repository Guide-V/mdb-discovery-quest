// Sizing reveal: summary, binding constraint, disk and RAM bars, formulas, inputs and assumptions.

import { h } from "./dom.js";
import { icon } from "./icons.js";
import { button, fillTo, iconButton } from "./components.js";
import { loc, t } from "../i18n.js";
import { formatGB, formatNumber, formatTB, parseNumber } from "../format.js";
import { formatSourceValue } from "../describe.js";
import { assumptionRows, costLevers, crossCheck, explainPeriod, sensitivityRows, shardsNeedLine, summaryLines } from "../explain.js";
import { questById, questionsOf } from "../questions.js";
import { computeSizing, MULTI_REGION_NODE_OPTIONS, NODE_RAM_OPTIONS, optimizeCost } from "../sizing.js";
import { relevantSources, resetAssumptions, setAssumption, sizingCaveats, toSizingInputs } from "../session.js";
import { openRevealQuestions, revealUnlocked } from "../scoring.js";
import { isNum } from "../util.js";

const pct = (part, whole) => (whole > 0 ? (part / whole) * 100 : 0);

// ---- Locked ----------------------------------------------------------------

const lockedView = (session, ui, actions) => {
  const lang = session.lang;
  const open = openRevealQuestions(session);
  return h(
    "section",
    { class: "screen reveal is-locked" },
    h("h1", { tabindex: -1, "data-autofocus": "", text: t(lang, "reveal.lockedTitle") }),
    h("p", { class: "lead", text: t(lang, "reveal.lockedBody") }),
    h(
      "ul",
      { class: "plain-list open-list" },
      open.map((q) =>
        h(
          "li",
          {},
          h(
            "button",
            {
              type: "button",
              class: "link-button",
              onClick: () => actions.go({ name: "quest", questId: q.quest, index: questionsOf(q.quest).findIndex((x) => x.id === q.id) }),
            },
            `${loc(lang, questById(q.quest))}: ${loc(lang, q)}`,
          ),
        ),
      ),
    ),
    ui.presenter ? button({ text: t(lang, "reveal.previewAnyway"), iconName: "eye", variant: "ghost", id: "preview-reveal", onClick: () => actions.go({ name: "reveal", preview: true }) }) : null,
  );
};

// ---- Summary ---------------------------------------------------------------

const summary = (result, lang) => {
  const lines = summaryLines(result, lang);
  return h(
    "div",
    { class: "reveal-summary" },
    h(
      "article",
      { class: "card summary-card is-primary" },
      h("p", { class: "summary-big", id: "summary-day1", text: lines.day1 }),
      h("p", { class: "muted", text: lines.day1Nodes }),
    ),
    h(
      "article",
      { class: "card summary-card" },
      h("p", { class: "summary-big", id: "summary-horizon", text: lines.horizon }),
      h("p", { class: "muted", text: lines.horizonNodes }),
    ),
    h(
      "article",
      { class: "card summary-card" },
      h("span", { class: ["binding-pill", `binding-${result.binding}`], id: "binding-label" }, icon(result.binding === "disk" ? "database" : "pulse", "icon icon-sm"), lines.binding),
      h("p", { class: "muted", text: lines.bindingWhy }),
      h("p", { class: "bar-total", text: shardsNeedLine(result.day1, lang) }),
    ),
  );
};

// ---- Controls --------------------------------------------------------------

const segmented = ({ name, legend, options, current, onChange }) =>
  h(
    "fieldset",
    { class: "control-group" },
    h("legend", { class: "field-label", text: legend }),
    h(
      "div",
      { class: "segmented" },
      options.map((o) =>
        h(
          "label",
          { for: `${name}-${o.value}` },
          h("input", { type: "radio", id: `${name}-${o.value}`, name, value: String(o.value), checked: String(o.value) === String(current), onChange: () => onChange(o.value) }),
          h("span", { text: o.label }),
        ),
      ),
    ),
  );

const ramSelector = (session, actions, idPrefix) =>
  segmented({
    name: idPrefix,
    legend: t(session.lang, "reveal.nodeRam"),
    options: NODE_RAM_OPTIONS.map((gb) => ({ value: gb, label: `${gb} GB` })),
    current: session.assumptions.nodeRamGB,
    onChange: (gb) => actions.update((s) => setAssumption(s, "nodeRamGB", gb)),
  });

const multiRegionSelector = (session, actions) =>
  h(
    "div",
    { class: "field" },
    segmented({
      name: "drawer-nodes",
      legend: t(session.lang, "assume.multiRegionNodesPerShard"),
      options: MULTI_REGION_NODE_OPTIONS.map((n) => ({ value: n, label: String(n) })),
      current: session.assumptions.multiRegionNodesPerShard,
      onChange: (n) => actions.update((s) => setAssumption(s, "multiRegionNodesPerShard", n)),
    }),
    h("span", { class: "field-hint", text: t(session.lang, "assume.multiRegionHint") }),
  );

const controls = (session, ui, actions, result, mode) => {
  const lang = session.lang;
  return h(
    "div",
    { class: "reveal-controls" },
    segmented({
      name: "mode",
      legend: t(lang, "reveal.mode"),
      options: [
        { value: "best", label: t(lang, "reveal.mode.best") },
        { value: "cost", label: t(lang, "reveal.mode.cost") },
      ],
      current: mode,
      onChange: (value) => actions.setUi({ mode: value }),
    }),
    ramSelector(session, actions, "ram"),
    segmented({
      name: "period",
      legend: t(lang, "reveal.period"),
      options: [
        { value: "day1", label: t(lang, "reveal.day1") },
        { value: "horizon", label: t(lang, "reveal.yearN", { n: result.horizon.years }) },
      ],
      current: ui.period,
      onChange: (period) => actions.setUi({ period }),
    }),
    button({
      text: t(lang, "reveal.assumptionsOpen"),
      iconName: "sliders",
      variant: "ghost",
      id: "open-assumptions",
      "aria-expanded": String(ui.drawer),
      onClick: () => {
        actions.focusAfterRender("drawer-title");
        actions.setUi({ drawer: true });
      },
    }),
  );
};

// ---- Bars ------------------------------------------------------------------

const stack = (key, segments, total) =>
  h(
    "div",
    { class: "stack", "aria-hidden": "true" },
    segments.map((seg) => fillTo(h("div", { class: ["stack-seg", `seg-${seg.id}`] }), `${key}-${seg.id}`, pct(seg.value, total))),
  );

const legend = (segments, format) =>
  h(
    "ul",
    { class: "legend" },
    segments.map((seg) => h("li", {}, h("span", { class: ["swatch", `seg-${seg.id}`] }), `${seg.label}: ${format(seg.value)}`)),
  );

const bars = (result, period, lang) => {
  const p = result[period];
  const diskSegments = [
    { id: "data", label: t(lang, "reveal.seg.data"), value: p.compressedTB },
    { id: "indexes", label: t(lang, "reveal.seg.indexes"), value: p.indexTB },
    { id: "oplog", label: t(lang, "reveal.seg.oplog"), value: p.oplogTB },
    { id: "headroom", label: t(lang, "reveal.seg.headroom"), value: p.headroomTB },
  ];
  const wsGB = p.workingSetTB * 1000;
  const scale = Math.max(wsGB, p.usableCacheGB);
  const ramSegments = [
    { id: "indexes", label: t(lang, "reveal.seg.indexes"), value: p.indexTB * 1000 },
    { id: "hot", label: t(lang, "reveal.seg.hot"), value: p.hotTB * 1000 },
  ];
  const tb = (v) => formatTB(v, lang);
  const gb = (v) => formatGB(v, lang);
  return h(
    "div",
    { class: "reveal-bars" },
    h(
      "article",
      { class: "card bar-block", "aria-labelledby": "bar-disk-title" },
      h("h2", { class: "bar-title", id: "bar-disk-title" }, t(lang, "reveal.disk"), h("span", { class: "bar-total", text: t(lang, "reveal.provisioned", { v: tb(p.provisionedDiskTB) }) })),
      stack(`disk-${period}`, diskSegments, p.provisionedDiskTB),
      legend(diskSegments, tb),
    ),
    h(
      "article",
      { class: "card bar-block", "aria-labelledby": "bar-ram-title" },
      h("h2", { class: "bar-title", id: "bar-ram-title", text: t(lang, "reveal.ram") }),
      h("div", { class: "stack-row" }, h("p", { class: "stack-label" }, h("span", { text: t(lang, "reveal.workingSet") }), h("span", { text: gb(wsGB) })), stack(`ram-${period}`, ramSegments, scale)),
      h(
        "div",
        { class: "stack-row" },
        h("p", { class: "stack-label" }, h("span", { text: t(lang, "reveal.seg.cache") }), h("span", { text: t(lang, "reveal.cacheTotal", { v: gb(p.usableCacheGB), shards: p.shards }) })),
        stack(`cache-${period}`, [{ id: "cache", value: p.usableCacheGB }], scale),
      ),
      legend([...ramSegments, { id: "cache", label: t(lang, "reveal.seg.cache"), value: p.usableCacheGB }], gb),
    ),
  );
};

// ---- Details ---------------------------------------------------------------

const formulas = (result, period, lang) =>
  h(
    "article",
    { class: "card" },
    h("h2", { text: `${t(lang, "reveal.formulas")} · ${period === "day1" ? t(lang, "reveal.day1") : t(lang, "reveal.yearN", { n: result.horizon.years })}` }),
    h(
      "ol",
      { class: "formula-list" },
      explainPeriod(result, period, lang).map((line) =>
        h("li", { dataset: { id: line.id } }, h("span", { class: "formula", text: line.formula }), h("span", { class: "calc" }, `= ${line.calc} = `, h("strong", { text: line.result }))),
      ),
    ),
  );

const sourceTag = (source, lang) => h("span", { class: ["source-tag", `source-${source}`], text: t(lang, `reveal.source.${source}`) });

const inputsTable = (sources, lang) =>
  h(
    "article",
    { class: "card" },
    h("h2", { text: t(lang, "reveal.inputs") }),
    h(
      "div",
      { class: "table-scroll" },
      h(
        "table",
        { class: "data-table" },
        h("thead", {}, h("tr", {}, ["reveal.input", "reveal.value", "reveal.source"].map((k) => h("th", { scope: "col", text: t(lang, k) })))),
        h(
          "tbody",
          {},
          sources.map((src) => h("tr", {}, h("th", { scope: "row", text: t(lang, `input.${src.key}`) }), h("td", { text: formatSourceValue(src, lang) }), h("td", {}, sourceTag(src.source, lang)))),
        ),
      ),
    ),
  );

const plainTable = (head, rows, className = "data-table") =>
  h(
    "div",
    { class: "table-scroll" },
    h(
      "table",
      { class: className },
      h("thead", {}, h("tr", {}, head.map((c) => h("th", { scope: "col", text: c })))),
      h("tbody", {}, rows.map(([first, ...rest]) => h("tr", {}, h("th", { scope: "row", text: first }), rest.map((c) => h("td", { text: String(c) }))))),
    ),
  );

const crossCheckCard = (result, lang) => {
  const check = crossCheck(result, lang);
  return h(
    "article",
    { class: "card", id: "crosscheck-card" },
    h("h2", { text: t(lang, "reveal.xcheck.title") }),
    h("p", { class: "muted", text: t(lang, "reveal.xcheck.intro") }),
    plainTable(
      [t(lang, "reveal.xcheck.dimension"), t(lang, "reveal.xcheck.formula"), t(lang, "reveal.xcheck.quick"), t(lang, "reveal.xcheck.detailed")],
      check.rows.map((r) => [r.label, `${r.calc} = ${r.result}`, `${r.quickShards} (${r.shardsCalc})`, r.detailedShards]),
    ),
    h("p", { class: "bar-total", id: "crosscheck-total", text: check.total }),
    h("p", { class: ["verdict", `verdict-${check.verdict}`], text: check.verdictText }),
  );
};

const sensitivityCard = (result, lang) =>
  h(
    "article",
    { class: "card", id: "sensitivity-card" },
    h("h2", { text: t(lang, "reveal.sens.title") }),
    h("p", { class: "muted", text: t(lang, "reveal.sens.intro") }),
    plainTable(
      [t(lang, "reveal.sens.bytes"), t(lang, "reveal.sens.index"), t(lang, "reveal.sens.shards"), t(lang, "reveal.sens.binding")],
      sensitivityRows(result, lang).map((r) => [r.current ? `${r.label} (${t(lang, "reveal.sens.current")})` : r.label, r.indexSize, r.shards, r.bindingLabel]),
    ),
  );

const costCard = (opt, lang) =>
  h(
    "article",
    { class: "card cost-card", id: "cost-card" },
    h("h2", { text: t(lang, "cost.levers") }),
    h("p", { class: "muted", text: t(lang, "cost.intro") }),
    h("p", { class: "summary-big cost-compare", id: "cost-compare", text: t(lang, "cost.compare", { best: opt.baseline.day1.shards, opt: opt.result.day1.shards }) }),
    h("p", { class: "muted", text: t(lang, "cost.compareYear", { n: opt.result.horizon.years, best: opt.baseline.horizon.shards, opt: opt.result.horizon.shards }) }),
    plainTable(
      [t(lang, "cost.col.lever"), t(lang, "cost.col.change"), t(lang, "cost.col.saves"), t(lang, "cost.col.risk")],
      costLevers(opt, lang).map((l) => [l.label, l.change, l.saved, l.risk]),
      "data-table cost-table",
    ),
  );

const caveatsCard = (caveats, lang) =>
  caveats.length
    ? h("article", { class: "card" }, h("h2", { text: t(lang, "reveal.caveats") }), h("ul", { class: "plain-list" }, caveats.map((c) => h("li", { text: t(lang, `reveal.caveat.${c.key}`, c.vars) }))))
    : null;

const assumptionsCard = (result, lang) =>
  h(
    "article",
    { class: "card" },
    h("h2", { text: t(lang, "reveal.assumptions") }),
    h(
      "dl",
      { class: "fixed-assumptions" },
      assumptionRows(result, lang).flatMap((row) => [h("dt", { text: row.label }), h("dd", { text: row.value })]),
    ),
  );

// ---- Drawer ----------------------------------------------------------------

const assumptionInput = (session, actions, key, unit, { nullable = false, hint, scale = 1 } = {}) => {
  const lang = session.lang;
  const id = `assume-${key}`;
  const value = session.assumptions[key];
  return h(
    "div",
    { class: "field" },
    h("label", { for: id, class: "field-label", text: t(lang, `assume.${key}`) }),
    h(
      "div",
      { class: "input-unit" },
      h("input", {
        id,
        type: "text",
        inputmode: "decimal",
        autocomplete: "off",
        class: "num-input",
        value: isNum(value) ? formatNumber(value * scale, lang, 6) : "",
        "aria-describedby": hint ? `${id}-hint` : undefined,
        onChange: (e) => {
          const n = parseNumber(e.target.value);
          if (n === null && nullable) actions.update((s) => setAssumption(s, key, null));
          else if (isNum(n)) actions.update((s) => setAssumption(s, key, n / scale));
          else e.target.setAttribute("aria-invalid", "true");
        },
      }),
      h("span", { class: "unit", text: unit }),
    ),
    hint ? h("span", { class: "field-hint", id: `${id}-hint`, text: hint }) : null,
  );
};

const drawer = (session, actions, result) => {
  const lang = session.lang;
  const close = () => {
    actions.focusAfterRender("open-assumptions");
    actions.setUi({ drawer: false });
  };
  return h(
    "aside",
    { class: "drawer", role: "dialog", "aria-labelledby": "drawer-title" },
    h("div", { class: "drawer-head" }, h("h2", { id: "drawer-title", tabindex: -1, text: t(lang, "reveal.assumptions") }), iconButton({ label: t(lang, "reveal.assumptionsClose"), iconName: "x", id: "close-assumptions", onClick: close })),
    assumptionInput(session, actions, "compressionRatio", "×"),
    ramSelector(session, actions, "drawer-ram"),
    assumptionInput(session, actions, "maxDiskPerShardTB", "TB"),
    assumptionInput(session, actions, "writeGrowthPct", "%", { nullable: true, hint: t(lang, "assume.writeGrowthHint", { pct: `${formatNumber(result.inputs.growthPct, lang)}%` }) }),
    assumptionInput(session, actions, "cacheFillTarget", "%", { scale: 100, hint: t(lang, "assume.cacheFillHint") }),
    assumptionInput(session, actions, "indexBytesPerEntry", "B", { hint: t(lang, "assume.indexBytesHint") }),
    multiRegionSelector(session, actions),
    button({ text: t(lang, "reveal.assumptionsReset"), iconName: "reset", variant: "ghost", id: "reset-assumptions", onClick: () => actions.update(resetAssumptions) }),
    h("h3", { text: t(lang, "assume.fixed") }),
    h(
      "dl",
      { class: "fixed-assumptions" },
      assumptionRows(result, lang)
        .filter((row) => !row.editable)
        .flatMap((row) => [h("dt", { text: row.label }), h("dd", { text: row.value })]),
    ),
  );
};

// ---- Screen ----------------------------------------------------------------

export const renderReveal = (session, ui, actions) => {
  const lang = session.lang;
  const unlocked = revealUnlocked(session);
  if (!unlocked && session.screen.preview !== true) return lockedView(session, ui, actions);

  const { inputs, assumptions, sources } = toSizingInputs(session);
  const best = computeSizing(inputs, assumptions);
  const opt = best.ok ? optimizeCost(inputs, assumptions) : null;
  const mode = ui.mode === "cost" && opt?.ok ? "cost" : "best";
  const result = mode === "cost" ? opt.result : best;
  const period = ui.period === "horizon" ? "horizon" : "day1";

  return h(
    "section",
    { class: "screen reveal" },
    h("div", { class: "screen-head" }, h("h1", { tabindex: -1, "data-autofocus": "", text: t(lang, "reveal.title") })),
    h("p", { class: "disclaimer", role: "note" }, icon("flag"), h("span", { text: t(lang, "reveal.disclaimer") })),
    unlocked ? null : h("p", { class: "notice", text: t(lang, "reveal.preview") }),
    mode === "cost" ? h("p", { class: "disclaimer cost-banner", id: "cost-banner", role: "note" }, icon("flag"), h("span", { text: t(lang, "cost.banner") })) : null,
    result.ok
      ? [
          summary(result, lang),
          controls(session, ui, actions, result, mode),
          mode === "cost" ? costCard(opt, lang) : null,
          bars(result, period, lang),
          h("div", { class: "reveal-checks" }, crossCheckCard(result, lang), sensitivityCard(result, lang)),
          h(
            "div",
            { class: "reveal-details" },
            formulas(result, period, lang),
            h("div", { class: "side-stack" }, inputsTable(relevantSources(sources), lang), caveatsCard(sizingCaveats(session, result.warnings, result), lang), assumptionsCard(result, lang)),
          ),
        ]
      : h("div", { class: "notice is-error" }, h("p", { text: t(lang, "reveal.errors") }), h("ul", { class: "plain-list" }, result.errors.map((e) => h("li", { text: t(lang, `err.${e}`) })))),
    h("div", { class: "form-actions" }, button({ text: t(lang, "reveal.toExport"), iconName: "arrowRight", variant: "primary", id: "to-export", onClick: () => actions.go({ name: "wrapup" }) })),
    ui.drawer ? drawer(session, actions, best.ok ? best : result) : null,
  );
};
