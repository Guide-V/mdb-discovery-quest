import { h } from "./dom.js";
import { t } from "../i18n.js";

export const renderReveal = (session) =>
  h("section", { class: "screen reveal" }, h("h1", { tabindex: -1, "data-autofocus": "", text: t(session.lang, "reveal.title") }));
