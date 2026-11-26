// Mission briefing: customer, project, call date, attendees.

import { h } from "./dom.js";
import { icon } from "./icons.js";
import { importControl } from "./transfer.js";
import { loc, t } from "../i18n.js";
import { setMeta } from "../session.js";
import { QUESTS } from "../questions.js";

const metaField = (session, actions, key, { type = "text", multiline = false, hintKey } = {}) => {
  const lang = session.lang;
  const id = `meta-${key}`;
  const hintId = hintKey ? `${id}-hint` : undefined;
  const onInput = (e) => actions.update((s) => setMeta(s, key, e.target.value), { render: false });
  const common = { id, name: key, class: "text-input", "aria-describedby": hintId, onInput };
  const control = multiline
    ? h("textarea", { ...common, rows: 5 }, session.meta[key])
    : h("input", { ...common, type, value: session.meta[key], autocomplete: "off" });
  return h(
    "div",
    { class: ["field", multiline && "is-wide"] },
    h("label", { for: id, class: "field-label", text: t(lang, `briefing.${key}`) }),
    control,
    hintKey ? h("span", { id: hintId, class: "field-hint", text: t(lang, hintKey) }) : null,
  );
};

export const renderBriefing = (session, ui, actions) => {
  const lang = session.lang;
  const started = Object.keys(session.answers).length > 0;
  const start = () => actions.go({ name: "map" });

  return h(
    "section",
    { class: "screen briefing" },
    h(
      "div",
      { class: "briefing-hero" },
      h("p", { class: "eyebrow", text: t(lang, "app.tagline") }),
      h("h1", { tabindex: -1, "data-autofocus": "", text: t(lang, "briefing.title") }),
      h("p", { class: "lead", text: t(lang, "briefing.intro") }),
      h(
        "ol",
        { class: "quest-trail", "aria-label": t(lang, "briefing.flow") },
        [...QUESTS].sort((a, b) => a.order - b.order).map((q) => h("li", {}, h("span", { class: "trail-icon" }, icon(q.icon, "icon icon-sm")), h("span", { text: loc(lang, q) }))),
      ),
    ),
    h(
      "form",
      {
        class: "card briefing-form",
        novalidate: true,
        onSubmit: (e) => {
          e.preventDefault();
          start();
        },
      },
      h(
        "div",
        { class: "form-grid" },
        metaField(session, actions, "customer"),
        metaField(session, actions, "project"),
        metaField(session, actions, "callDate", { type: "date" }),
        metaField(session, actions, "attendees", { multiline: true, hintKey: "briefing.attendeesHint" }),
      ),
      h(
        "div",
        { class: "form-actions" },
        h("button", { type: "submit", id: "start-mission", class: "button primary large" }, h("span", { text: t(lang, started ? "briefing.resume" : "briefing.start") }), icon("arrowRight", "icon icon-sm")),
        importControl(lang, actions, "briefing.import"),
      ),
    ),
  );
};
