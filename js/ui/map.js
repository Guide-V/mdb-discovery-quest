// Quest map: five quest cards and the sizing reveal card.

import { h } from "./dom.js";
import { icon } from "./icons.js";
import { progressBar, statusPill } from "./components.js";
import { loc, t } from "../i18n.js";
import { questionsOf } from "../questions.js";
import { answerOf, isHandled, questOrder } from "../session.js";
import { questProgress, revealUnlocked } from "../scoring.js";

const ACTION_KEY = Object.freeze({ available: "map.start", in_progress: "map.continue", complete: "map.review" });

const firstOpenIndex = (session, questId) => {
  const i = questionsOf(questId).findIndex((q) => !isHandled(answerOf(session, q.id)));
  return i === -1 ? 0 : i;
};

const questCard = (session, actions, quest) => {
  const lang = session.lang;
  const p = questProgress(session, quest.id);
  const titleId = `quest-${quest.id}-title`;
  return h(
    "article",
    { class: ["card", "quest-card", `is-${p.status}`], "aria-labelledby": titleId },
    h("div", { class: "quest-card-top" }, h("span", { class: "quest-icon" }, icon(quest.icon)), statusPill(p.status, t(lang, `status.${p.status}`))),
    h("p", { class: "eyebrow", text: t(lang, "map.questN", { n: quest.order }) }),
    h("h2", { id: titleId, class: "quest-title", text: loc(lang, quest) }),
    h("p", { class: "quest-summary", text: loc(lang, quest, "summary") }),
    progressBar({ key: `map-${quest.id}`, value: p.handled, max: p.total, label: t(lang, "map.progress", { n: p.handled, total: p.total }) }),
    h(
      "p",
      { class: "quest-meta" },
      h("span", { text: t(lang, "map.progress", { n: p.handled, total: p.total }) }),
      h("span", { class: "quest-xp", text: t(lang, "map.xp", { xp: p.xp, max: p.maxXp }) }),
    ),
    h(
      "button",
      {
        type: "button",
        id: `open-${quest.id}`,
        class: ["button", p.status === "available" ? "primary" : "ghost"],
        "aria-describedby": titleId,
        onClick: () => actions.go({ name: "quest", questId: quest.id, index: firstOpenIndex(session, quest.id) }),
      },
      h("span", { text: t(lang, ACTION_KEY[p.status]) }),
      icon("arrowRight", "icon icon-sm"),
    ),
  );
};

const revealCard = (session, actions) => {
  const lang = session.lang;
  const unlocked = revealUnlocked(session);
  return h(
    "article",
    { class: ["card", "reveal-card", unlocked ? "is-unlocked" : "is-locked"] },
    h("span", { class: "quest-icon" }, icon(unlocked ? "sliders" : "lock")),
    h("div", { class: "reveal-card-text" }, h("h2", { text: t(lang, "map.revealTitle") }), h("p", { text: t(lang, unlocked ? "map.revealReady" : "map.revealLocked") })),
    h(
      "button",
      { type: "button", id: "open-reveal", class: ["button", unlocked ? "primary" : "ghost"], disabled: !unlocked, onClick: () => actions.go({ name: "reveal", preview: false }) },
      h("span", { text: t(lang, "map.revealOpen") }),
    ),
  );
};

export const renderMap = (session, ui, actions) => {
  const lang = session.lang;
  return h(
    "section",
    { class: "screen map" },
    h("div", { class: "screen-head" }, h("h1", { tabindex: -1, "data-autofocus": "", text: t(lang, "map.title") }), h("p", { class: "lead", text: t(lang, "map.intro") })),
    h("div", { class: "quest-grid" }, questOrder().map((quest) => questCard(session, actions, quest))),
    revealCard(session, actions),
  );
};
