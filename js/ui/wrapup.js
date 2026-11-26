import { h } from "./dom.js";
import { t } from "../i18n.js";

export const renderWrapup = (session) =>
  h("section", { class: "screen wrapup" }, h("h1", { tabindex: -1, "data-autofocus": "", text: t(session.lang, "fu.title") }));
