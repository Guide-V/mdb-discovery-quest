// Architecture screen: a diagram drawn from the sizing and the answers, in two views.

import { h } from "./dom.js";
import { icon } from "./icons.js";
import { button, segmented } from "./components.js";
import { lockedView } from "./locked.js";
import { buildMigrationScene, buildTargetScene, renderDiagram } from "./diagram.js";
import { loc, t } from "../i18n.js";
import { architectureRows, buildArchitecture } from "../architecture.js";
import { questById, questionById, questionsOf } from "../questions.js";

const VIEWS = Object.freeze(["target", "migration"]);

export const sceneFor = (view, model, lang) => (view === "migration" ? buildMigrationScene(model, lang) : buildTargetScene(model, lang));

export const altText = (view, model, lang) =>
  view === "migration"
    ? t(lang, "arch.alt.migration", { sources: model.migration.sources.map((src) => t(lang, `arch.d.engine.${src.engine}`)).join(", ") })
    : t(lang, `arch.alt.${model.cluster.topology}`, { shards: model.cluster.shards, nodes: model.cluster.nodes });

// The table is the text twin of the diagram, so it works for screen readers and in print.
export const summaryTable = (model, lang) =>
  h(
    "div",
    { class: "table-scroll" },
    h(
      "table",
      { class: "data-table arch-table" },
      h("caption", { class: "sr-only", text: t(lang, "arch.summary") }),
      h("tbody", {}, architectureRows(model, lang).map((row) => h("tr", {}, h("th", { scope: "row", text: row.label }), h("td", { text: row.value })))),
    ),
  );

const questionTarget = (id) => {
  const q = questionById(id);
  return q ? { name: "quest", questId: q.quest, index: questionsOf(q.quest).findIndex((x) => x.id === id) } : null;
};

const controls = (session, ui, actions, model) => {
  const lang = session.lang;
  return h(
    "div",
    { class: "reveal-controls arch-controls" },
    segmented({
      name: "arch-view",
      legend: t(lang, "arch.view"),
      options: VIEWS.map((v) => ({ value: v, label: t(lang, `arch.view.${v}`) })),
      current: ui.archView,
      onChange: (archView) => actions.setUi({ archView }),
    }),
    segmented({
      name: "mode",
      legend: t(lang, "reveal.mode"),
      options: [
        { value: "best", label: t(lang, "reveal.mode.best") },
        { value: "cost", label: t(lang, "reveal.mode.cost") },
      ],
      current: model.mode,
      onChange: (mode) => actions.setUi({ mode }),
    }),
    segmented({
      name: "period",
      legend: t(lang, "reveal.period"),
      options: [
        { value: "day1", label: t(lang, "reveal.day1") },
        { value: "horizon", label: t(lang, "reveal.yearN", { n: model.cluster.years }) },
      ],
      current: model.period,
      onChange: (period) => actions.setUi({ period }),
    }),
  );
};

const openCard = (ids, lang, actions) =>
  ids.length === 0
    ? null
    : h(
        "article",
        { class: "card", id: "arch-open" },
        h("h2", { text: t(lang, "arch.openTitle") }),
        h("p", { class: "muted", text: t(lang, "arch.openIntro") }),
        h(
          "ul",
          { class: "plain-list open-list" },
          ids.map((id) => {
            const q = questionById(id);
            const target = questionTarget(id);
            return h(
              "li",
              {},
              h("button", { type: "button", class: "link-button", onClick: () => actions.go(target) }, t(lang, "arch.questionLink", { quest: loc(lang, questById(q.quest)), question: loc(lang, q) })),
            );
          }),
        ),
      );

const diagramCard = (session, ui, actions, model) => {
  const lang = session.lang;
  const view = VIEWS.includes(ui.archView) ? ui.archView : "target";
  const scene = sceneFor(view, model, lang);
  return h(
    "article",
    { class: "card diagram-card", id: "diagram-card", "aria-labelledby": "diagram-title" },
    h("h2", { id: "diagram-title", text: t(lang, `arch.view.${view}`) }),
    h("p", { class: "muted", text: t(lang, "arch.linkHint") }),
    h(
      "div",
      { class: "diagram-wrap" },
      renderDiagram(scene, {
        idPrefix: `dg-${view}`,
        label: altText(view, model, lang),
        onSelect: (id) => {
          const target = questionTarget(id);
          if (target) actions.go(target);
        },
      }),
    ),
  );
};

export const renderArchitecture = (session, ui, actions) => {
  const lang = session.lang;
  const unlocked = buildArchitecture(session).unlocked;
  if (!unlocked && session.screen.preview !== true) {
    return lockedView({ session, ui, actions, screen: "architecture", prefix: "arch", previewKey: "arch.previewAnyway", previewId: "preview-architecture" });
  }

  const model = buildArchitecture(session, { period: ui.period, mode: ui.mode });
  return h(
    "section",
    { class: "screen architecture" },
    h("div", { class: "screen-head" }, h("h1", { tabindex: -1, "data-autofocus": "", text: t(lang, "arch.title") })),
    h("p", { class: "disclaimer", role: "note" }, icon("flag"), h("span", { text: t(lang, "arch.disclaimer") })),
    unlocked ? null : h("p", { class: "notice", text: t(lang, "arch.preview") }),
    model.ok && model.mode === "cost" ? h("p", { class: "disclaimer cost-banner", id: "cost-banner", role: "note" }, icon("flag"), h("span", { text: t(lang, "cost.banner") })) : null,
    model.ok
      ? [
          controls(session, ui, actions, model),
          diagramCard(session, ui, actions, model),
          h("article", { class: "card", id: "arch-summary" }, h("h2", { text: t(lang, "arch.summary") }), summaryTable(model, lang)),
          openCard(model.openAssumptions, lang, actions),
        ]
      : h("div", { class: "notice is-error" }, h("p", { text: t(lang, "arch.errors") }), h("ul", { class: "plain-list" }, model.errors.map((e) => h("li", { text: t(lang, `err.${e}`) })))),
    h(
      "div",
      { class: "form-actions" },
      button({ text: t(lang, "arch.toSizing"), iconName: "arrowLeft", variant: "ghost", id: "back-to-sizing", onClick: () => actions.go({ name: "reveal", preview: !unlocked }) }),
      model.ok ? button({ text: t(lang, "arch.printDiagram"), iconName: "print", id: "print-diagram", onClick: () => actions.print() }) : null,
      button({ text: t(lang, "reveal.toExport"), iconName: "arrowRight", variant: "primary", id: "to-export", onClick: () => actions.go({ name: "wrapup" }) }),
    ),
  );
};
