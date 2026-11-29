// Header: brand, navigation, toggles and the stats strip.

import { h, prefersReducedMotion, replaceChildren, s } from "./dom.js";
import { icon } from "./icons.js";
import { iconButton } from "./components.js";
import { t } from "../i18n.js";
import { formatDuration, formatNumber } from "../format.js";
import { CALL_MINUTES, followUps, timerElapsed } from "../session.js";
import { QUESTIONS } from "../questions.js";
import { BADGES, answeredCount, confidence, earnedBadges, followUpCount, maxXp, revealUnlocked, totalXp } from "../scoring.js";

const NAV = Object.freeze([
  { screen: "briefing", key: "nav.briefing", iconName: "flag" },
  { screen: "map", key: "nav.map", iconName: "map" },
  { screen: "reveal", key: "nav.reveal", iconName: "sliders" },
  { screen: "architecture", key: "nav.architecture", iconName: "topology" },
  { screen: "wrapup", key: "nav.wrapup", iconName: "doc" },
]);

// Sizing and architecture open together: both need quests 1 to 3.
const LOCKABLE = Object.freeze(["reveal", "architecture"]);

const navTarget = (screen) => (LOCKABLE.includes(screen) ? { name: screen, preview: false } : { name: screen });

export const renderHeaderBar = (session, ui, actions) => {
  const lang = session.lang;
  const current = session.screen.name === "quest" ? "map" : session.screen.name;
  const otherLang = lang === "th" ? "en" : "th";
  const nextTheme = session.theme === "dark" ? "light" : "dark";
  const customer = session.meta.customer.trim();

  return h(
    "div",
    { class: "header-bar" },
    h(
      "div",
      { class: "brand" },
      h("span", { class: "brand-mark" }, icon("compass")),
      h("span", { class: "brand-name", text: t(lang, "app.name") }),
      customer ? h("span", { class: "brand-customer", text: customer }) : null,
    ),
    h(
      "nav",
      { class: "nav", "aria-label": t(lang, "nav.label") },
      NAV.map((item) =>
        h(
          "button",
          {
            type: "button",
            class: "nav-button",
            id: `nav-${item.screen}`,
            "aria-current": item.screen === current ? "page" : undefined,
            onClick: () => actions.go(navTarget(item.screen)),
          },
          icon(LOCKABLE.includes(item.screen) && !revealUnlocked(session) ? "lock" : item.iconName, "icon icon-sm"),
          h("span", { text: t(lang, item.key, { n: followUps(session).length }) }),
        ),
      ),
    ),
    h(
      "div",
      { class: "controls" },
      ui.presenter ? h("span", { class: "presenter-pill", title: t(lang, "header.presenter") }, icon("eye", "icon icon-sm"), h("span", { class: "sr-only", text: t(lang, "header.presenter") })) : null,
      h(
        "button",
        { type: "button", id: "lang-toggle", class: "button ghost compact", lang: otherLang, "aria-label": t(lang, "header.langLabel"), onClick: () => actions.setLang(otherLang) },
        icon("globe", "icon icon-sm"),
        h("span", { text: t(lang, "header.lang") }),
      ),
      iconButton({
        id: "theme-toggle",
        label: t(lang, "header.themeLabel", { theme: t(lang, nextTheme === "light" ? "header.themeLight" : "header.themeDark") }),
        iconName: nextTheme === "light" ? "sun" : "moon",
        onClick: () => actions.setTheme(nextTheme),
      }),
      iconButton({ id: "reset-session", label: t(lang, "header.reset"), iconName: "reset", onClick: actions.reset }),
    ),
  );
};

// ---- Stats strip: built once, then updated in place so transitions run. ----

const RING_R = 18;
const RING_C = 2 * Math.PI * RING_R;
const XP_MS = 350;

export const createStats = (actions) => {
  const ring = s("circle", { class: "gauge-fill", cx: 22, cy: 22, r: RING_R, "stroke-dasharray": RING_C, "stroke-dashoffset": RING_C });
  const gaugeValue = h("span", { class: "gauge-value" });
  const gaugeLabel = h("span", { class: "stat-label" });
  const gauge = h(
    "div",
    { class: "stat gauge", role: "img" },
    s("svg", { class: "gauge-ring", viewBox: "0 0 44 44", width: 44, height: 44, "aria-hidden": "true" }, s("circle", { class: "gauge-track", cx: 22, cy: 22, r: RING_R }), ring),
    h("div", { class: "stat-text" }, gaugeValue, gaugeLabel),
  );

  const xpValue = h("span", { class: "xp-value" });
  const xpMax = h("span", { class: "xp-max" });
  const xp = h("div", { class: "stat xp" }, h("span", { class: "xp-badge", text: "XP" }), h("div", { class: "stat-text" }, h("span", {}, xpValue, xpMax), h("span", { class: "stat-label", text: "" })));

  const answered = h("span", { class: "stat-strong" });
  const pending = h("span", { class: "stat-label" });
  const counter = h("div", { class: "stat counter" }, h("div", { class: "stat-text" }, answered, pending));

  const timerText = h("span", { class: "timer-text", id: "timer-text" });
  const timerLabel = h("span", { class: "stat-label" });
  const timerFill = h("div", { class: "progress-fill" });
  const timerBar = h("div", { class: "progress timer-bar", "aria-hidden": "true" }, timerFill);
  const timerToggle = h("button", { type: "button", id: "timer-toggle", class: "icon-button", onClick: () => actions.toggleTimer() });
  const timerReset = h("button", { type: "button", id: "timer-reset", class: "icon-button", onClick: () => actions.resetTimer() }, icon("reset", "icon icon-sm"));
  const timer = h("div", { class: "stat timer" }, h("div", { class: "stat-text" }, timerText, timerLabel, timerBar), timerToggle, timerReset);

  const badgeList = h("ul", { class: "badge-strip" });

  const el = h("div", { class: "stats" }, gauge, xp, counter, timer, badgeList);

  let shownXp = null;
  let raf = 0;

  const countXp = (target, lang) => {
    const show = (v) => {
      xpValue.textContent = formatNumber(v, lang, 0);
    };
    if (shownXp === null || prefersReducedMotion() || target === shownXp) {
      cancelAnimationFrame(raf);
      shownXp = target;
      show(target);
      return;
    }
    const from = shownXp;
    const start = performance.now();
    cancelAnimationFrame(raf);
    shownXp = target;
    if (target > from) {
      xp.classList.remove("is-bumped");
      void xp.offsetWidth;
      xp.classList.add("is-bumped");
    }
    const step = (now) => {
      const p = Math.min(1, (now - start) / XP_MS);
      show(Math.round(from + (target - from) * (1 - (1 - p) ** 3)));
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
  };

  const updateTimer = (session, now = Date.now()) => {
    const lang = session.lang;
    const elapsed = timerElapsed(session.timer, now);
    const limit = CALL_MINUTES * 60 * 1000;
    const running = session.timer.runningSince !== null;
    timerText.textContent = `${formatDuration(elapsed)} / ${formatDuration(limit)}`;
    timer.classList.toggle("is-over", elapsed > limit);
    timer.classList.toggle("is-running", running);
    timerLabel.textContent = elapsed > limit ? `${t(lang, "stats.timer")} · ${t(lang, "stats.timerOver")}` : t(lang, "stats.timer");
    timerFill.style.setProperty("width", `${Math.min(100, (elapsed / limit) * 100)}%`);
    const toggleLabel = t(lang, running ? "stats.timerPause" : "stats.timerStart");
    timerToggle.setAttribute("aria-label", toggleLabel);
    timerToggle.setAttribute("title", toggleLabel);
    timerToggle.setAttribute("aria-pressed", String(running));
    if (timerToggle.dataset.running !== String(running)) {
      timerToggle.dataset.running = String(running);
      replaceChildren(timerToggle, icon(running ? "pause" : "play", "icon icon-sm"));
    }
    timerReset.setAttribute("aria-label", t(lang, "stats.timerReset"));
    timerReset.setAttribute("title", t(lang, "stats.timerReset"));
  };

  const update = (session) => {
    const lang = session.lang;
    const pct = Math.round(confidence(session) * 100);
    ring.setAttribute("stroke-dashoffset", String(RING_C * (1 - pct / 100)));
    gaugeValue.textContent = `${pct}%`;
    gaugeLabel.textContent = t(lang, "stats.confidence");
    gauge.setAttribute("aria-label", `${t(lang, "stats.confidence")} ${pct}%`);

    countXp(totalXp(session), lang);
    xpMax.textContent = ` / ${formatNumber(maxXp(), lang, 0)}`;
    xp.setAttribute("aria-label", `${totalXp(session)} / ${maxXp()} XP`);

    answered.textContent = t(lang, "stats.answered", { n: answeredCount(session), total: QUESTIONS.length });
    const open = followUpCount(session);
    pending.textContent = open > 0 ? t(lang, "stats.followups", { n: open }) : "";

    updateTimer(session);

    const earned = earnedBadges(session);
    badgeList.setAttribute("aria-label", t(lang, "badges.title"));
    replaceChildren(
      badgeList,
      BADGES.map((b) => {
        const has = earned.includes(b.id);
        const label = `${t(lang, `badge.${b.id}`)}: ${t(lang, `badge.${b.id}.desc`)}`;
        return h("li", { class: ["badge-chip", has && "is-earned"], title: label }, icon(b.icon, "icon icon-sm"), h("span", { class: "sr-only", text: `${label}${has ? " ✓" : ""}` }));
      }),
    );
  };

  return { el, update, updateTimer };
};
