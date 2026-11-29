// Small shared UI pieces.

import { h } from "./dom.js";
import { icon } from "./icons.js";
import { prefersReducedMotion } from "./dom.js";
import { clamp } from "../util.js";

// Remembers the last width of each keyed bar so a re-rendered bar can
// animate from where it was instead of jumping.
const lastWidths = new Map();

export const fillTo = (el, key, pct) => {
  const target = clamp(pct, 0, 100);
  const from = lastWidths.get(key) ?? 0;
  lastWidths.set(key, target);
  if (prefersReducedMotion() || from === target) {
    el.style.setProperty("width", `${target}%`);
    return el;
  }
  el.style.setProperty("width", `${from}%`);
  requestAnimationFrame(() => requestAnimationFrame(() => el.style.setProperty("width", `${target}%`)));
  return el;
};

export const progressBar = ({ key, value, max, label, className = "" }) => {
  const pct = max > 0 ? (value / max) * 100 : 0;
  return h(
    "div",
    { class: ["progress", className], role: "progressbar", "aria-valuemin": 0, "aria-valuemax": max, "aria-valuenow": value, "aria-label": label },
    fillTo(h("div", { class: "progress-fill" }), key, pct),
  );
};

export const statusPill = (status, text) =>
  h("span", { class: ["status-pill", `status-${status}`] }, status === "complete" ? icon("check", "icon icon-sm") : null, text);

export const button = ({ text, iconName, variant = "", onClick, ...rest }) =>
  h("button", { type: "button", class: ["button", variant], onClick, ...rest }, iconName ? icon(iconName, "icon icon-sm") : null, text ? h("span", { text }) : null);

export const iconButton = ({ label, iconName, onClick, ...rest }) =>
  h("button", { type: "button", class: "icon-button", "aria-label": label, title: label, onClick, ...rest }, icon(iconName, "icon icon-sm"));

export const kbd = (text) => h("kbd", { text });

// A radio group drawn as a segmented control.
export const segmented = ({ name, legend, options, current, onChange }) =>
  h(
    "fieldset",
    { class: "control-group" },
    h("legend", { class: "field-label", text: legend }),
    h(
      "div",
      { class: "segmented" },
      options.map((o) =>
        h(
          "label",
          { for: `${name}-${o.value}` },
          h("input", { type: "radio", id: `${name}-${o.value}`, name, value: String(o.value), checked: String(o.value) === String(current), onChange: () => onChange(o.value) }),
          h("span", { text: o.label }),
        ),
      ),
    ),
  );
