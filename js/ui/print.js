// Print view: the export model rendered as plain document markup into #print-root.

import { h, replaceChildren } from "./dom.js";
import { t } from "../i18n.js";
import { exportModel } from "../export.js";

const table = (head, rows) =>
  h("table", {}, h("thead", {}, h("tr", {}, head.map((c) => h("th", { scope: "col", text: c })))), h("tbody", {}, rows.map((r) => h("tr", {}, r.map((c) => h("td", { text: c }))))));

const metaList = (model) => {
  const { lang, meta } = model;
  const rows = [
    ["md.customer", meta.customer],
    ["md.project", meta.project],
    ["md.callDate", meta.callDate],
    ["md.attendees", meta.attendees],
    ["md.generated", `${model.generatedAt.slice(0, 16).replace("T", " ")} UTC`],
    ["md.confidence", `${model.stats.confidencePct}%`],
    ["md.answered", t(lang, "md.answeredValue", { n: model.stats.answered, total: model.stats.total })],
  ];
  return table([t(lang, "fu.item"), t(lang, "reveal.value")], rows.map(([k, v]) => [t(lang, k), v || t(lang, "md.empty")]));
};

const sizingSection = (sizing, lang) =>
  h(
    "section",
    {},
    h("h2", { text: t(lang, "md.sizing") }),
    h("p", { class: "print-disclaimer", text: t(lang, "reveal.disclaimer") }),
    sizing.unlocked ? null : h("p", { text: t(lang, "md.sizingIncomplete") }),
    sizing.ok
      ? h(
          "ul",
          {},
          h("li", {}, h("strong", { text: sizing.summary.day1 }), ` (${sizing.summary.day1Nodes})`),
          h("li", {}, h("strong", { text: sizing.summary.horizon }), ` (${sizing.summary.horizonNodes})`),
          h("li", {}, h("strong", { text: `${sizing.summary.binding}: ` }), `${sizing.summary.bindingWhy} ${sizing.summary.shardsNeed}`),
        )
      : h("ul", {}, sizing.errors.map((e) => h("li", { text: e }))),
    h("h3", { text: t(lang, "reveal.inputs") }),
    table([t(lang, "reveal.input"), t(lang, "reveal.value"), t(lang, "reveal.source")], sizing.inputs.map((i) => [i.label, i.value, i.source])),
    sizing.formulas.map((f) => [
      h("h3", { text: `${t(lang, "reveal.formulas")}: ${f.label}` }),
      table(["", ""], f.lines.map((l) => [l.formula, `${l.calc} = ${l.result}`])),
    ]),
    h("h3", { text: t(lang, "md.assumptions") }),
    table([t(lang, "md.assumption"), t(lang, "reveal.value")], sizing.assumptions.map((a) => [a.label, a.value])),
    sizing.caveats.length ? [h("h3", { text: t(lang, "reveal.caveats") }), h("ul", {}, sizing.caveats.map((c) => h("li", { text: c })))] : null,
  );

const fieldNode = (field) =>
  field.table
    ? [h("p", { text: `${field.label}${field.table.unit ? ` (${field.table.unit})` : ""}` }), table(field.table.head, field.table.rows)]
    : h("pre", { text: `${field.label}: ${field.text}` });

const questionNode = (q, lang) =>
  h(
    "div",
    { class: "print-question" },
    h("h3", { text: `${q.title} (${q.id})` }),
    h("p", { class: "print-status", text: t(lang, `md.status.${q.status}`) }),
    q.fields.map(fieldNode),
    q.status === "followup" ? h("p", { text: `${t(lang, "fu.owner")}: ${q.owner || t(lang, "fu.unassigned")} · ${t(lang, "fu.due")}: ${q.due || "–"}` }) : null,
    q.evidence ? h("p", { text: `${t(lang, "md.evidence")}: ${q.evidence}` }) : null,
  );

export const renderPrint = (session, now) => {
  const model = exportModel(session, now);
  const { lang } = model;
  return h(
    "article",
    { lang },
    h("h1", { text: t(lang, "md.title") }),
    metaList(model),
    sizingSection(model.sizing, lang),
    h(
      "section",
      {},
      h("h2", { text: t(lang, "md.followups") }),
      model.followUps.length
        ? table([t(lang, "fu.item"), t(lang, "fu.kind"), t(lang, "fu.owner"), t(lang, "fu.due")], model.followUps.map((f) => [f.item, f.kindLabel, f.owner || t(lang, "fu.unassigned"), f.due || "–"]))
        : h("p", { text: t(lang, "md.none") }),
    ),
    h("h2", { text: t(lang, "md.answers") }),
    model.quests.map((quest) => h("section", {}, h("h2", { text: `${quest.order}. ${quest.title}` }), quest.questions.map((q) => questionNode(q, lang)))),
  );
};

export const preparePrint = (session) => replaceChildren(document.getElementById("print-root"), renderPrint(session, Date.now()));
