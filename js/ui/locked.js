// The locked view shared by the screens that need quests 1 to 3 (sizing and architecture).

import { h } from "./dom.js";
import { button } from "./components.js";
import { loc, t } from "../i18n.js";
import { questById, questionsOf } from "../questions.js";
import { openRevealQuestions } from "../scoring.js";

export const lockedView = ({ session, ui, actions, screen, prefix, previewKey, previewId }) => {
  const lang = session.lang;
  return h(
    "section",
    { class: ["screen", screen, "is-locked"] },
    h("h1", { tabindex: -1, "data-autofocus": "", text: t(lang, `${prefix}.lockedTitle`) }),
    h("p", { class: "lead", text: t(lang, `${prefix}.lockedBody`) }),
    h(
      "ul",
      { class: "plain-list open-list" },
      openRevealQuestions(session).map((q) =>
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
    ui.presenter ? button({ text: t(lang, previewKey), iconName: "eye", variant: "ghost", id: previewId, onClick: () => actions.go({ name: screen, preview: true }) }) : null,
  );
};
