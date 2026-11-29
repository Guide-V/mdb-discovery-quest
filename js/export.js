// Pure export model and Markdown renderer. The print view renders the same model.

import { loc, t } from "./i18n.js";
import { QUESTIONS, questionById, questionsOf } from "./questions.js";
import { describeAnswer, formatSourceValue } from "./describe.js";
import { assumptionRows, costLevers, crossCheck, explainPeriod, sensitivityRows, shardsNeedLine, summaryLines } from "./explain.js";
import { computeSizing, optimizeCost } from "./sizing.js";
import { answerOf, followUps, hasEvidence, isAnswered, questOrder, relevantSources, sizingCaveats, STATUSES, toSizingInputs } from "./session.js";
import { answeredCount, confidence, maxXp, revealUnlocked, totalXp } from "./scoring.js";

// ---- Model ---------------------------------------------------------------

const statusOf = (answer) => (STATUSES.includes(answer.status) ? answer.status : "unanswered");

const filledTable = (table) => {
  const fixed = table.head[0] === "";
  const rows = table.rows.filter((row) => (fixed ? row.slice(1) : row).some((cell) => cell !== ""));
  return { ...table, rows };
};

const filledField = (field) => (field.table ? field.table.rows.length > 0 : field.text !== "");

const answerFields = (session, q, lang) =>
  isAnswered(answerOf(session, q.id))
    ? describeAnswer(session, q, lang)
        .map((f) => (f.table ? { ...f, table: filledTable(f.table) } : f))
        .filter(filledField)
    : [];

const questionEntry = (session, q, lang) => {
  const answer = answerOf(session, q.id);
  return {
    id: q.id,
    title: loc(lang, q),
    status: statusOf(answer),
    fields: answerFields(session, q, lang),
    owner: answer.owner ?? "",
    due: answer.due ?? "",
    note: answer.note ?? "",
    evidence: hasEvidence(session, q) ? loc(lang, q.evidence) : null,
  };
};

const periodFormulas = (result, period, lang) => ({
  period,
  label: period === "day1" ? t(lang, "reveal.day1") : t(lang, "reveal.yearN", { n: result.horizon.years }),
  lines: explainPeriod(result, period, lang),
});

const optimizeModel = (inputs, assumptions, lang) => {
  const opt = optimizeCost(inputs, assumptions);
  if (!opt.ok) return null;
  const s = summaryLines(opt.result, lang);
  return {
    warning: t(lang, "cost.banner"),
    compare: t(lang, "cost.compare", { best: opt.baseline.day1.shards, opt: opt.result.day1.shards }),
    compareYear: t(lang, "cost.compareYear", { n: opt.result.horizon.years, best: opt.baseline.horizon.shards, opt: opt.result.horizon.shards }),
    summary: { day1: s.day1, day1Nodes: s.day1Nodes, horizon: s.horizon, horizonNodes: s.horizonNodes, binding: s.binding, shardsNeed: shardsNeedLine(opt.result.day1, lang) },
    levers: costLevers(opt, lang),
  };
};

const sizingModel = (session, lang) => {
  const { inputs, assumptions, sources } = toSizingInputs(session);
  const result = computeSizing(inputs, assumptions);
  return {
    unlocked: revealUnlocked(session),
    ok: result.ok,
    errors: result.errors.map((e) => t(lang, `err.${e}`)),
    summary: result.ok ? { ...summaryLines(result, lang), shardsNeed: shardsNeedLine(result.day1, lang) } : null,
    formulas: result.ok ? ["day1", "horizon"].map((p) => periodFormulas(result, p, lang)) : [],
    inputs: relevantSources(sources).map((src) => ({ label: t(lang, `input.${src.key}`), value: formatSourceValue(src, lang), source: t(lang, `reveal.source.${src.source}`) })),
    assumptions: assumptionRows(result, lang).map(({ label, value }) => ({ label, value })),
    caveats: sizingCaveats(session, result.warnings ?? [], result).map((c) => t(lang, `reveal.caveat.${c.key}`, c.vars)),
    crossCheck: result.ok ? crossCheck(result, lang) : null,
    sensitivity: result.ok ? { rows: sensitivityRows(result, lang) } : null,
    optimize: result.ok ? optimizeModel(inputs, assumptions, lang) : null,
  };
};

const followUpEntry = (f, lang) => ({
  ...f,
  item: f.kind === "evidence" ? loc(lang, f.label) : loc(lang, questionById(f.questionId)),
  kindLabel: t(lang, `fu.kind.${f.kind}`),
});

export const exportModel = (session, now) => {
  const lang = session.lang;
  return {
    lang,
    meta: session.meta,
    generatedAt: new Date(now).toISOString(),
    stats: { answered: answeredCount(session), total: QUESTIONS.length, confidencePct: Math.round(confidence(session) * 100), xp: totalXp(session), maxXp: maxXp() },
    quests: questOrder().map((quest) => ({
      id: quest.id,
      order: quest.order,
      title: loc(lang, quest),
      questions: questionsOf(quest.id).map((q) => questionEntry(session, q, lang)),
    })),
    sizing: sizingModel(session, lang),
    followUps: followUps(session).map((f) => followUpEntry(f, lang)),
  };
};

// ---- Markdown ------------------------------------------------------------

export const mdCell = (value) => String(value ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, "<br>");

const mdTable = (head, rows) => [
  `| ${head.map(mdCell).join(" | ")} |`,
  `| ${head.map(() => "---").join(" | ")} |`,
  ...rows.map((row) => `| ${row.map(mdCell).join(" | ")} |`),
  "",
];

const listText = (text) => String(text).replace(/\r?\n/g, "\n  ");

const metaLines = (model) => {
  const { lang, meta } = model;
  const people = meta.attendees.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  return [
    ...["customer", "project", "callDate"].map((key) => `- **${t(lang, `md.${key}`)}:** ${meta[key] || t(lang, "md.empty")}`),
    `- **${t(lang, "md.attendees")}:**${people.length ? "" : ` ${t(lang, "md.empty")}`}`,
    ...people.map((p) => `  - ${p}`),
    `- **${t(lang, "md.generated")}:** ${model.generatedAt.slice(0, 16).replace("T", " ")} UTC`,
    `- **${t(lang, "md.confidence")}:** ${model.stats.confidencePct}%`,
    `- **${t(lang, "md.answered")}:** ${t(lang, "md.answeredValue", { n: model.stats.answered, total: model.stats.total })}`,
    "",
  ];
};

const fieldLines = (field) =>
  field.table
    ? ["", `**${field.label}${field.table.unit ? ` (${field.table.unit})` : ""}**`, "", ...mdTable(field.table.head, field.table.rows)]
    : [`- ${field.label}: ${listText(field.text)}`];

const questionLines = (q, lang) => [
  `#### ${q.title} \`${q.id}\``,
  "",
  `- ${t(lang, "md.status")}: ${t(lang, `md.status.${q.status}`)}`,
  ...q.fields.flatMap(fieldLines),
  ...(q.status === "followup" ? [`- ${t(lang, "fu.owner")}: ${q.owner || t(lang, "fu.unassigned")}`, `- ${t(lang, "fu.due")}: ${q.due || "–"}`] : []),
  ...(q.evidence ? [`- ${t(lang, "md.evidence")}: ${q.evidence}`] : []),
  ...(q.note ? [`- ${t(lang, "md.note")}: ${listText(q.note)}`] : []),
  "",
];

const crossCheckLines = (check, lang) => [
  `### ${t(lang, "reveal.xcheck.title")}`,
  "",
  t(lang, "reveal.xcheck.intro"),
  "",
  ...mdTable(
    [t(lang, "reveal.xcheck.dimension"), t(lang, "reveal.xcheck.formula"), t(lang, "reveal.xcheck.quick"), t(lang, "reveal.xcheck.detailed")],
    check.rows.map((r) => [r.label, `\`${r.formula}\`: ${r.calc} = ${r.result}`, `${r.quickShards} (${r.shardsCalc})`, r.detailedShards]),
  ),
  `**${check.total}** ${check.verdictText}`,
  "",
];

const sensitivityLines = (sens, lang) => [
  `### ${t(lang, "reveal.sens.title")}`,
  "",
  t(lang, "reveal.sens.intro"),
  "",
  ...mdTable(
    [t(lang, "reveal.sens.bytes"), t(lang, "reveal.sens.index"), t(lang, "reveal.sens.shards"), t(lang, "reveal.sens.binding")],
    sens.rows.map((r) => [r.current ? `${r.label} (${t(lang, "reveal.sens.current")})` : r.label, r.indexSize, r.shards, r.bindingLabel]),
  ),
];

const optimizeLines = (opt, lang) => [
  `### ${t(lang, "cost.title")}`,
  "",
  `> **${opt.warning}**`,
  "",
  t(lang, "cost.intro"),
  "",
  `- **${opt.compare}**`,
  `- ${opt.compareYear}`,
  `- **${opt.summary.day1}** (${opt.summary.day1Nodes})`,
  `- **${opt.summary.horizon}** (${opt.summary.horizonNodes})`,
  `- **${opt.summary.binding}:** ${opt.summary.shardsNeed}`,
  "",
  ...mdTable(
    [t(lang, "cost.col.lever"), t(lang, "cost.col.change"), t(lang, "cost.col.saves"), t(lang, "cost.col.risk")],
    opt.levers.map((l) => [l.label, l.change, l.saved, l.risk]),
  ),
];

const sizingLines = (sizing, lang) => [
  `## ${t(lang, "md.sizing")}`,
  "",
  `> **${t(lang, "reveal.disclaimer")}**`,
  "",
  ...(sizing.unlocked ? [] : [`_${t(lang, "md.sizingIncomplete")}_`, ""]),
  ...(sizing.ok
    ? [
        `- **${sizing.summary.day1}** (${sizing.summary.day1Nodes})`,
        `- **${sizing.summary.horizon}** (${sizing.summary.horizonNodes})`,
        `- **${sizing.summary.binding}:** ${sizing.summary.bindingWhy} ${sizing.summary.shardsNeed}`,
        "",
      ]
    : [`${t(lang, "reveal.errors")}`, "", ...sizing.errors.map((e) => `- ${e}`), ""]),
  `### ${t(lang, "reveal.inputs")}`,
  "",
  ...mdTable([t(lang, "reveal.input"), t(lang, "reveal.value"), t(lang, "reveal.source")], sizing.inputs.map((i) => [i.label, i.value, i.source])),
  ...sizing.formulas.flatMap((f) => [
    `### ${t(lang, "reveal.formulas")}: ${f.label}`,
    "",
    ...f.lines.map((line, i) => {
      const marker = `${i + 1}. `;
      return `${marker}\`${line.formula}\`  \n${" ".repeat(marker.length)}${line.calc} = **${line.result}**`;
    }),
    "",
  ]),
  `### ${t(lang, "md.assumptions")}`,
  "",
  ...mdTable([t(lang, "md.assumption"), t(lang, "reveal.value")], sizing.assumptions.map((a) => [a.label, a.value])),
  ...(sizing.caveats.length ? [`### ${t(lang, "reveal.caveats")}`, "", ...sizing.caveats.map((c) => `- ${c}`), ""] : []),
  ...(sizing.crossCheck ? crossCheckLines(sizing.crossCheck, lang) : []),
  ...(sizing.sensitivity ? sensitivityLines(sizing.sensitivity, lang) : []),
  ...(sizing.optimize ? optimizeLines(sizing.optimize, lang) : []),
];

const followUpLines = (items, lang) => [
  `## ${t(lang, "md.followups")}`,
  "",
  ...(items.length
    ? mdTable(
        [t(lang, "fu.item"), t(lang, "fu.kind"), t(lang, "fu.owner"), t(lang, "fu.due")],
        items.map((f) => [f.item, f.kindLabel, f.owner || t(lang, "fu.unassigned"), f.due || "–"]),
      )
    : [t(lang, "md.none"), ""]),
];

export const modelToMarkdown = (model) => {
  const { lang } = model;
  return [
    `# ${t(lang, "md.title")}`,
    "",
    ...metaLines(model),
    `## ${t(lang, "md.answers")}`,
    "",
    ...model.quests.flatMap((quest) => [`### ${quest.order}. ${quest.title}`, "", ...quest.questions.flatMap((q) => questionLines(q, lang))]),
    ...sizingLines(model.sizing, lang),
    ...followUpLines(model.followUps, lang),
  ]
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trimEnd()
    .concat("\n");
};

export const toMarkdown = (session, now) => modelToMarkdown(exportModel(session, now));

// ---- File names ------------------------------------------------------------

const slug = (text) =>
  String(text)
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");

export const exportFileName = (session, ext, now) => {
  const name = slug(session.meta.customer) || "session";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(session.meta.callDate) ? session.meta.callDate : new Date(now).toISOString().slice(0, 10);
  return `sizing-discovery-${name}-${date}.${ext}`;
};
