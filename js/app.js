// App shell: owns the one mutable session cell, persistence, rendering and shortcuts.

import { t } from "./i18n.js";
import { earnedBadges, newlyEarned, BADGES } from "./scoring.js";
import { clearSession, loadSession, saveSession } from "./storage.js";
import { createSession, parseImport, pauseTimer, resetTimer, setLang, setScreen, setTheme, startTimer, toExportJson } from "./session.js";
import { exportFileName, toMarkdown } from "./export.js";
import { captureFocus, download, isTypingTarget, replaceChildren, restoreFocus } from "./ui/dom.js";
import { preparePrint } from "./ui/print.js";
import { createStats, renderHeaderBar } from "./ui/header.js";
import { confirmDialog, showToast, wireDialog } from "./ui/feedback.js";
import { renderBriefing } from "./ui/briefing.js";
import { renderMap } from "./ui/map.js";
import { questNav, renderQuestion } from "./ui/question.js";
import { renderArchitecture } from "./ui/architecture.js";
import { renderReveal } from "./ui/reveal.js";
import { renderWrapup } from "./ui/wrapup.js";

const SCREENS = Object.freeze({
  briefing: renderBriefing,
  map: renderMap,
  quest: renderQuestion,
  reveal: renderReveal,
  architecture: renderArchitecture,
  wrapup: renderWrapup,
});

const els = {
  header: document.getElementById("app-header"),
  main: document.getElementById("main"),
};

let session = loadSession() ?? createSession();

// View-only state. Presenter mode is never persisted so the customer view is the default.
const ui = { presenter: false, drawer: false, period: "day1", mode: "best", archView: "target", focusId: null, lastScreen: null };

const screenKey = (screen) => JSON.stringify(screen);

// The heading takes focus (not the first input) so P and R keep working.
const focusForNewScreen = () => {
  els.main.querySelector("[data-autofocus]")?.focus({ preventScroll: true });
  window.scrollTo({ top: 0 });
};

let stats = null;

const renderApp = () => {
  const root = document.documentElement;
  root.lang = session.lang;
  root.dataset.theme = session.theme;
  document.title = t(session.lang, "app.name");

  const focus = captureFocus();
  replaceChildren(els.header, renderHeaderBar(session, ui, actions), stats.el);
  stats.update(session);

  const key = screenKey(session.screen);
  const changed = key !== ui.lastScreen;
  ui.lastScreen = key;
  replaceChildren(els.main, (SCREENS[session.screen.name] ?? renderMap)(session, ui, actions));

  if (ui.focusId && document.getElementById(ui.focusId)) {
    document.getElementById(ui.focusId).focus({ preventScroll: false });
  } else if (changed) {
    focusForNewScreen();
  } else {
    restoreFocus(focus);
  }
  ui.focusId = null;
};

const announceBadges = (before, after) =>
  newlyEarned(before, after).forEach((id) => {
    const badge = BADGES.find((b) => b.id === id);
    showToast({
      title: `${t(session.lang, "badge.earned")}: ${t(session.lang, `badge.${id}`)}`,
      body: t(session.lang, `badge.${id}.desc`),
      iconName: badge.icon,
      tone: "badge",
    });
  });

const commit = (next, { render = true } = {}) => {
  if (next === session) return;
  const before = earnedBadges(session);
  session = next;
  saveSession(session);
  if (render) renderApp();
  else stats.update(session);
  announceBadges(before, earnedBadges(session));
};

const replaceSession = (next) => {
  session = next;
  saveSession(session);
  ui.lastScreen = null;
  renderApp();
};

const saveFile = (ext, text, mime) => {
  const file = exportFileName(session, ext, Date.now());
  download(file, text, mime);
  showToast({ title: t(session.lang, "export.done", { file }), iconName: "download" });
};

const actions = {
  get: () => session,
  update: (fn, opts) => commit(fn(session), opts),
  go: (screen) => commit(setScreen(session, screen)),
  focusAfterRender: (id) => {
    ui.focusId = id;
  },
  setUi: (patch) => {
    Object.assign(ui, patch);
    renderApp();
  },
  setLang: (lang) => commit(setLang(session, lang)),
  setTheme: (theme) => commit(setTheme(session, theme)),
  toggleTimer: () => {
    const now = Date.now();
    commit(session.timer.runningSince === null ? startTimer(session, now) : pauseTimer(session, now), { render: false });
  },
  resetTimer: () => commit(resetTimer(pauseTimer(session, Date.now())), { render: false }),
  toast: showToast,
  exportMarkdown: () => saveFile("md", toMarkdown(session, Date.now()), "text/markdown;charset=utf-8"),
  exportJson: () => saveFile("json", toExportJson(session, Date.now()), "application/json"),
  print: () => window.print(),
  reset: async () => {
    const lang = session.lang;
    const ok = await confirmDialog({ message: t(lang, "reset.confirm"), confirmText: t(lang, "header.reset"), cancelText: t(lang, "dialog.cancel") });
    if (!ok) return;
    clearSession();
    replaceSession({ ...createSession(), lang, theme: session.theme });
    showToast({ title: t(lang, "reset.ok"), iconName: "reset" });
  },
  importFile: async (file) => {
    const lang = session.lang;
    const parsed = parseImport(await file.text());
    if (!parsed.ok) {
      showToast({ title: t(lang, "import.error", { reason: parsed.error }), iconName: "x", tone: "warn" });
      return;
    }
    const hasWork = Object.keys(session.answers).length > 0;
    const ok = !hasWork || (await confirmDialog({ message: t(lang, "import.confirm"), confirmText: t(lang, "dialog.confirm"), cancelText: t(lang, "dialog.cancel") }));
    if (!ok) return;
    replaceSession(parsed.session);
    showToast({ title: t(parsed.session.lang, "import.ok"), iconName: "upload" });
  },
};

// ---- Keyboard ------------------------------------------------------------

const onKeydown = (e) => {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]")) return;
  const target = e.target;
  const typing = isTypingTarget(target);

  if (e.key === "Enter" && session.screen.name === "quest") {
    const native = target instanceof HTMLButtonElement || target instanceof HTMLAnchorElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;
    if (native || e.isComposing) return;
    e.preventDefault();
    questNav(session, actions).next();
    return;
  }
  if (e.key === "Escape" && ui.drawer) {
    actions.focusAfterRender("open-assumptions");
    actions.setUi({ drawer: false });
    return;
  }
  if (typing) return;

  if (e.key === "p" || e.key === "P") {
    e.preventDefault();
    const presenter = !ui.presenter;
    actions.setUi({ presenter });
    showToast({ title: t(session.lang, presenter ? "presenter.on" : "presenter.off"), iconName: "eye", tone: "info" });
  } else if ((e.key === "r" || e.key === "R") && ui.presenter) {
    e.preventDefault();
    actions.go({ name: "reveal", preview: true });
  }
};

// ---- Boot ----------------------------------------------------------------

document.getElementById("boot-notice")?.remove();
stats = createStats(actions);
wireDialog();
document.addEventListener("keydown", onKeydown);
window.addEventListener("beforeprint", () => preparePrint(session));
setInterval(() => {
  if (session.timer.runningSince !== null) stats.updateTimer(session);
}, 250);
renderApp();
