// One question per card, with answer status, follow-up owner and presenter notes.

import { h } from "./dom.js";
import { icon } from "./icons.js";
import { kbd, progressBar } from "./components.js";
import { renderField } from "./inputs.js";
import { loc, t } from "../i18n.js";
import { questById, questionsOf } from "../questions.js";
import { STATUSES, answerOf, hasEvidence, setAnswerField, setFieldValue, setNote, setStatus, valueOf, visibleFields } from "../session.js";
import { XP, maxQuestionXp, questProgress, questionXp } from "../scoring.js";

const STATUS_ICON = Object.freeze({ confirmed: "check", estimate: "pulse", followup: "flag" });

const presenterNotes = (q, lang) =>
  h(
    "aside",
    { class: "presenter-notes", "aria-label": t(lang, "presenter.title") },
    h("p", {}, h("strong", { text: `${t(lang, "presenter.why")}: ` }), loc(lang, q, "hint")),
    h(
      "p",
      { class: "presenter-meta" },
      h("span", {}, h("strong", { text: `${t(lang, "presenter.weight")}: ` }), t(lang, q.weight === 3 ? "presenter.weightHigh" : "presenter.weightNormal")),
      h(
        "span",
        {},
        h("strong", { text: `${t(lang, "presenter.feeds")}: ` }),
        q.feedsSizing.length ? q.feedsSizing.map((k) => h("code", { text: k })) : t(lang, "presenter.feedsNone"),
      ),
    ),
  );

const statusChooser = (session, actions, q) => {
  const lang = session.lang;
  const current = answerOf(session, q.id).status;
  const name = `status-${q.id}`;
  return h(
    "fieldset",
    { class: "status-set" },
    h("legend", { class: "field-label", text: t(lang, "q.statusLegend") }),
    h(
      "div",
      { class: "status-options" },
      STATUSES.map((status) => {
        const id = `${name}-${status}`;
        return h(
          "label",
          { class: ["status-option", `is-${status}`], for: id },
          h("input", {
            id,
            type: "radio",
            name,
            value: status,
            checked: current === status,
            onChange: () => {
              if (status === "followup") actions.focusAfterRender(`owner-${q.id}`);
              actions.update((s) => setStatus(s, q.id, status));
            },
          }),
          icon(STATUS_ICON[status], "icon icon-sm"),
          h("span", { class: "status-text", text: t(lang, `q.status.${status}`) }),
          h("span", { class: "status-xp", text: `+${XP[status]} XP` }),
        );
      }),
    ),
  );
};

const followUpFields = (session, actions, q) => {
  const lang = session.lang;
  const answer = answerOf(session, q.id);
  const save = (field) => (e) => actions.update((s) => setAnswerField(s, q.id, field, e.target.value), { render: false });
  return h(
    "div",
    { class: "followup-fields" },
    h(
      "div",
      { class: "field" },
      h("label", { for: `owner-${q.id}`, class: "field-label", text: t(lang, "q.owner") }),
      h("input", { id: `owner-${q.id}`, type: "text", class: "text-input", value: answer.owner ?? "", placeholder: t(lang, "q.ownerPlaceholder"), autocomplete: "off", onInput: save("owner") }),
    ),
    h(
      "div",
      { class: "field" },
      h("label", { for: `due-${q.id}`, class: "field-label", text: t(lang, "q.due") }),
      h("input", { id: `due-${q.id}`, type: "date", class: "text-input", value: answer.due ?? "", onInput: save("due") }),
    ),
  );
};

const noteField = (session, actions, q) => {
  const lang = session.lang;
  const id = `note-${q.id}`;
  return h(
    "div",
    { class: "field note-field" },
    h("label", { for: id, class: "field-label", text: t(lang, "q.note") }),
    h("textarea", { id, class: "text-input", rows: 3, placeholder: t(lang, "q.notePlaceholder"), onInput: (e) => actions.update((s) => setNote(s, q.id, e.target.value), { render: false }) }, answerOf(session, q.id).note ?? ""),
  );
};

const evidenceControl = (session, actions, q) => {
  const lang = session.lang;
  const label = t(lang, "q.evidence", { label: loc(lang, q.evidence) });
  const bonus = t(lang, "q.evidenceBonus", { xp: XP.evidence });
  if (q.evidenceWhen) {
    return hasEvidence(session, q) ? h("p", { class: "evidence-note" }, icon("doc", "icon icon-sm"), h("span", { text: label }), h("span", { class: "status-xp", text: bonus })) : null;
  }
  const id = `evidence-${q.id}`;
  return h(
    "label",
    { class: "evidence-toggle", for: id },
    h("input", { id, type: "checkbox", checked: hasEvidence(session, q), onChange: (e) => actions.update((s) => setAnswerField(s, q.id, "evidence", e.target.checked)) }),
    icon("doc", "icon icon-sm"),
    h("span", { text: label }),
    h("span", { class: "status-xp", text: bonus }),
  );
};

const stepDots = (session, actions, questId, questions, index) =>
  h(
    "ol",
    { class: "step-dots" },
    questions.map((q, i) => {
      const status = answerOf(session, q.id).status ?? "open";
      return h(
        "li",
        {},
        h("button", {
          type: "button",
          class: ["step-dot", `is-${status}`],
          "aria-current": i === index ? "step" : undefined,
          "aria-label": `${t(session.lang, "q.counter", { i: i + 1, n: questions.length })}${status === "open" ? "" : `, ${t(session.lang, `q.status.${status}`)}`}`,
          onClick: () => actions.go({ name: "quest", questId, index: i }),
        }),
      );
    }),
  );

export const questNav = (session, actions) => {
  const { questId, index } = session.screen;
  const count = questionsOf(questId).length;
  return {
    next: () => (index < count - 1 ? actions.go({ name: "quest", questId, index: index + 1 }) : actions.go({ name: "map" })),
    back: () => (index > 0 ? actions.go({ name: "quest", questId, index: index - 1 }) : actions.go({ name: "map" })),
  };
};

export const renderQuestion = (session, ui, actions) => {
  const lang = session.lang;
  const { questId, index } = session.screen;
  const quest = questById(questId);
  const questions = questionsOf(questId);
  const q = questions[index];
  const value = valueOf(session, q);
  const progress = questProgress(session, questId);
  const nav = questNav(session, actions);
  const isLast = index === questions.length - 1;

  const ctx = {
    q,
    lang,
    value,
    onInput: (path, v) => {
      const firstEdit = answerOf(actions.get(), q.id).status === null;
      actions.update((s) => setFieldValue(s, q.id, path, v), { render: firstEdit });
    },
    onCommit: (path, v) => actions.update((s) => setFieldValue(s, q.id, path, v)),
    focus: actions.focusAfterRender,
  };

  const fields = visibleFields(q, value);

  const wide = q.fields.some((f) => f.type === "table" && f.addRows && f.columns.length > 4);

  return h(
    "section",
    { class: ["screen", "question-screen", wide && "is-wide"] },
    h(
      "div",
      { class: "quest-head" },
      h("button", { type: "button", class: "button ghost compact", id: "back-to-map", onClick: () => actions.go({ name: "map" }) }, icon("arrowLeft", "icon icon-sm"), h("span", { text: t(lang, "q.backToMap") })),
      h(
        "div",
        { class: "quest-head-text" },
        h("p", { class: "eyebrow" }, icon(quest.icon, "icon icon-sm"), `${t(lang, "map.questN", { n: quest.order })} · ${loc(lang, quest)}`),
        h("p", { class: "q-counter", text: t(lang, "q.counter", { i: index + 1, n: questions.length }) }),
      ),
      progressBar({ key: `quest-${questId}`, value: progress.handled, max: progress.total, label: t(lang, "q.progress"), className: "quest-progress" }),
      stepDots(session, actions, questId, questions, index),
    ),
    h(
      "article",
      { class: "card question-card", "aria-labelledby": `q-title-${q.id}` },
      h(
        "div",
        { class: "q-top" },
        h("span", { class: "xp-chip", text: `${questionXp(session, q)} / ${maxQuestionXp(q)} XP` }),
        ui.presenter && q.weight === 3 ? h("span", { class: "impact-chip", text: t(lang, "presenter.weightHigh") }) : null,
      ),
      h("h1", { id: `q-title-${q.id}`, class: "q-title", tabindex: -1, "data-autofocus": "", text: loc(lang, q) }),
      ui.presenter ? presenterNotes(q, lang) : null,
      h("div", { class: "fields", role: "group", "aria-labelledby": `q-title-${q.id}` }, fields.map((f) => renderField(ctx, f))),
      q.evidence ? evidenceControl(session, actions, q) : null,
      noteField(session, actions, q),
      statusChooser(session, actions, q),
      answerOf(session, q.id).status === "followup" ? followUpFields(session, actions, q) : null,
    ),
    h(
      "div",
      { class: "q-nav" },
      h("button", { type: "button", id: "q-back", class: "button ghost", onClick: nav.back }, icon("arrowLeft", "icon icon-sm"), h("span", { text: t(lang, "q.back") })),
      h("span", { class: "q-hint" }, kbd("Enter"), " ", t(lang, "q.enterHint")),
      h("button", { type: "button", id: "q-next", class: "button primary", onClick: nav.next }, h("span", { text: t(lang, isLast ? "q.finish" : "q.next") }), icon("arrowRight", "icon icon-sm")),
    ),
  );
};
