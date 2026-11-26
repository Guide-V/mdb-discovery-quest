// Wrap-up: follow-up panel with inline owner and due date, exports, badges.

import { h } from "./dom.js";
import { icon } from "./icons.js";
import { button } from "./components.js";
import { importControl } from "./transfer.js";
import { loc, t } from "../i18n.js";
import { questionById, questionsOf } from "../questions.js";
import { followUps, setFollowUpField } from "../session.js";
import { BADGES, earnedBadges } from "../scoring.js";

const followUpId = (f, field) => `fu-${f.questionId}-${f.kind}-${field}`;

const followUpInput = (session, actions, f, field, item) =>
  h("input", {
    id: followUpId(f, field),
    type: field === "due" ? "date" : "text",
    class: "text-input",
    value: f[field],
    autocomplete: "off",
    "aria-label": `${t(session.lang, `fu.${field}`)}: ${item}`,
    placeholder: field === "owner" ? t(session.lang, "fu.unassigned") : undefined,
    onInput: (e) => actions.update((s) => setFollowUpField(s, f.questionId, f.kind, field, e.target.value), { render: false }),
  });

const followUpRow = (session, actions, f) => {
  const lang = session.lang;
  const q = questionById(f.questionId);
  const item = f.kind === "evidence" ? loc(lang, f.label) : loc(lang, q);
  const open = () => actions.go({ name: "quest", questId: q.quest, index: questionsOf(q.quest).findIndex((x) => x.id === q.id) });
  return h(
    "tr",
    {},
    h(
      "th",
      { scope: "row" },
      h("button", { type: "button", class: "link-button", onClick: open, text: item }),
      f.kind === "evidence" ? h("span", { class: "muted fu-question", text: loc(lang, q) }) : null,
    ),
    h("td", {}, h("span", { class: ["kind-tag", `kind-${f.kind}`], text: t(lang, `fu.kind.${f.kind}`) })),
    h("td", {}, followUpInput(session, actions, f, "owner", item)),
    h("td", {}, followUpInput(session, actions, f, "due", item)),
  );
};

const followUpPanel = (session, actions) => {
  const lang = session.lang;
  const items = followUps(session);
  return h(
    "article",
    { class: "card", "aria-labelledby": "fu-title" },
    h("h2", { id: "fu-title", text: t(lang, "fu.title") }),
    h("p", { class: "muted", text: t(lang, "fu.intro") }),
    items.length
      ? h(
          "div",
          { class: "table-scroll" },
          h(
            "table",
            { class: "data-table followup-table" },
            h("thead", {}, h("tr", {}, ["fu.item", "fu.kind", "fu.owner", "fu.due"].map((k) => h("th", { scope: "col", text: t(lang, k) })))),
            h("tbody", {}, items.map((f) => followUpRow(session, actions, f))),
          ),
        )
      : h("p", { class: "notice", text: t(lang, "fu.empty") }),
  );
};

const exportPanel = (session, actions) => {
  const lang = session.lang;
  return h(
    "article",
    { class: "card", "aria-labelledby": "export-title" },
    h("h2", { id: "export-title", text: t(lang, "export.title") }),
    h("p", { class: "muted", text: t(lang, "export.intro") }),
    h(
      "div",
      { class: "export-actions" },
      button({ text: t(lang, "export.md"), iconName: "download", variant: "primary", id: "export-md", onClick: actions.exportMarkdown }),
      button({ text: t(lang, "export.json"), iconName: "download", variant: "ghost", id: "export-json", onClick: actions.exportJson }),
      importControl(lang, actions),
      button({ text: t(lang, "export.print"), iconName: "print", variant: "ghost", id: "export-print", onClick: actions.print }),
    ),
  );
};

const badgePanel = (session) => {
  const lang = session.lang;
  const earned = earnedBadges(session);
  return h(
    "article",
    { class: "card", "aria-labelledby": "badges-title" },
    h("h2", { id: "badges-title", text: t(lang, "badges.title") }),
    h(
      "ul",
      { class: "badge-grid" },
      BADGES.map((b) => {
        const isEarned = earned.includes(b.id);
        return h(
          "li",
          { class: ["badge-card", isEarned ? "is-earned" : ""] },
          icon(isEarned ? b.icon : "lock", "icon"),
          h("span", {}, h("strong", { text: t(lang, `badge.${b.id}`) }), t(lang, `badge.${b.id}.desc`)),
        );
      }),
    ),
  );
};

export const renderWrapup = (session, ui, actions) =>
  h(
    "section",
    { class: "screen wrapup" },
    h("div", { class: "screen-head" }, h("h1", { tabindex: -1, "data-autofocus": "", text: t(session.lang, "wrap.title") })),
    h("div", { class: "wrapup-grid" }, followUpPanel(session, actions), h("div", { class: "side-stack" }, exportPanel(session, actions), badgePanel(session))),
  );
