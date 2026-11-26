// Renders question fields from their data description in questions.js.
//
// ctx: { q, lang, value, onInput(path, v), onCommit(path, v), focus(id) }
//   onInput: typing; the app saves without re-rendering the card.
//   onCommit: a discrete change; the app re-renders and restores focus.

import { h } from "./dom.js";
import { icon } from "./icons.js";
import { loc, t } from "../i18n.js";
import { formatNumber, formatPct, parseNumber } from "../format.js";
import { unitLabel } from "../describe.js";
import { isNum } from "../util.js";

export const fieldId = (q, ...parts) => ["f", q.id, ...parts].join("-");

const numberText = (v, lang) => (isNum(v) ? formatNumber(v, lang, 6) : "");

const numberInput = ({ id, value, lang, label, describedBy = "", onValue }) => {
  const errorId = `${id}-err`;
  const error = h("span", { id: errorId, class: "field-error", hidden: true, text: t(lang, "q.invalidNumber") });
  const input = h("input", {
    id,
    type: "text",
    inputmode: "decimal",
    autocomplete: "off",
    spellcheck: "false",
    class: "num-input",
    value: numberText(value, lang),
    "aria-label": label,
    "aria-describedby": `${describedBy} ${errorId}`.trim(),
    onInput: (e) => {
      const n = parseNumber(e.target.value);
      const bad = Number.isNaN(n);
      e.target.setAttribute("aria-invalid", String(bad));
      error.hidden = !bad;
      if (!bad) onValue(n);
    },
    onBlur: (e) => {
      const n = parseNumber(e.target.value);
      if (isNum(n)) e.target.value = numberText(n, lang);
    },
  });
  return { input, error };
};

const fieldLabel = (id, text) => h("label", { for: id, class: "field-label", text });

const numberField = (ctx, f) => {
  const id = fieldId(ctx.q, f.key);
  const unitId = `${id}-unit`;
  const unit = unitLabel(ctx.lang, f.unit, ctx.value[f.key]);
  const { input, error } = numberInput({
    id,
    value: ctx.value[f.key],
    lang: ctx.lang,
    describedBy: unit ? unitId : "",
    onValue: (n) => ctx.onInput([f.key], n),
  });
  return h(
    "div",
    { class: "field field-number" },
    fieldLabel(id, loc(ctx.lang, f)),
    h("div", { class: "input-unit" }, input, unit ? h("span", { id: unitId, class: "unit", text: unit }) : null),
    error,
  );
};

const rangeText = (f, n, lang) =>
  f.complement_en ? `${formatPct(n, lang)} · ${loc(lang, f, "complement")} ${formatPct(100 - n, lang)}` : formatPct(n, lang);

const rangeField = (ctx, f) => {
  const id = fieldId(ctx.q, f.key);
  const v = isNum(ctx.value[f.key]) ? ctx.value[f.key] : f.min;
  const out = h("output", { for: id, class: "range-out", text: rangeText(f, v, ctx.lang) });
  const input = h("input", {
    id,
    type: "range",
    min: f.min,
    max: f.max,
    step: f.step ?? 1,
    value: v,
    "aria-valuetext": rangeText(f, v, ctx.lang),
    onInput: (e) => {
      const n = Number(e.target.value);
      out.textContent = rangeText(f, n, ctx.lang);
      e.target.setAttribute("aria-valuetext", out.textContent);
      ctx.onInput([f.key], n);
    },
  });
  return h("div", { class: "field field-range" }, fieldLabel(id, loc(ctx.lang, f)), h("div", { class: "range-row" }, input, out));
};

const sameValue = (a, b) => a !== undefined && a !== null && String(a) === String(b);

const pillGroup = (ctx, f, type, isChecked, onToggle) => {
  const name = fieldId(ctx.q, f.key);
  return h(
    "fieldset",
    { class: "field field-choice" },
    h("legend", { class: "field-label", text: loc(ctx.lang, f) }),
    h(
      "div",
      { class: "pills" },
      f.options.map((o, i) => {
        const id = `${name}-${i}`;
        return h(
          "label",
          { class: "pill", for: id },
          h("input", { id, type, name, value: String(o.value), checked: isChecked(o), onChange: (e) => onToggle(o, e.target.checked) }),
          h("span", { text: loc(ctx.lang, o) }),
        );
      }),
    ),
  );
};

const choiceField = (ctx, f) =>
  pillGroup(ctx, f, "radio", (o) => sameValue(ctx.value[f.key], o.value), (o) => ctx.onCommit([f.key], o.value));

const multiField = (ctx, f) => {
  const current = Array.isArray(ctx.value[f.key]) ? ctx.value[f.key] : [];
  return pillGroup(
    ctx,
    f,
    "checkbox",
    (o) => current.some((v) => sameValue(v, o.value)),
    (o, checked) => ctx.onCommit([f.key], checked ? [...current, o.value] : current.filter((v) => !sameValue(v, o.value))),
  );
};

const textField = (ctx, f) => {
  const id = fieldId(ctx.q, f.key);
  const current = typeof ctx.value[f.key] === "string" ? ctx.value[f.key] : "";
  const common = {
    id,
    class: "text-input",
    placeholder: loc(ctx.lang, f, "placeholder") || undefined,
    onInput: (e) => ctx.onInput([f.key], e.target.value),
  };
  const control = f.multiline ? h("textarea", { ...common, rows: 6 }, current) : h("input", { ...common, type: "text", value: current, autocomplete: "off" });
  return h("div", { class: ["field", "field-text", f.multiline && "is-multiline"] }, fieldLabel(id, loc(ctx.lang, f)), control);
};

const cellControl = (ctx, column, path, value, label) => {
  const id = fieldId(ctx.q, ...path);
  if (column.type === "number") {
    const { input, error } = numberInput({ id, value, lang: ctx.lang, label, onValue: (n) => ctx.onInput(path, n) });
    return [input, error];
  }
  if (column.type === "choice") {
    return h(
      "select",
      { id, class: "cell-select", "aria-label": label, onChange: (e) => ctx.onCommit(path, column.options.find((o) => String(o.value) === e.target.value)?.value ?? null) },
      h("option", { value: "" }, "–"),
      column.options.map((o) => h("option", { value: String(o.value), selected: sameValue(value, o.value) }, loc(ctx.lang, o))),
    );
  }
  return h("input", { id, type: "text", class: "cell-text", value: value ?? "", "aria-label": label, autocomplete: "off", onInput: (e) => ctx.onInput(path, e.target.value) });
};

const legendWithUnit = (ctx, f) =>
  h("legend", { class: "field-label" }, loc(ctx.lang, f), f.unit ? h("span", { class: "unit", text: ` (${f.unit})` }) : null);

const gridTable = (ctx, f) => {
  const v = ctx.value[f.key] ?? {};
  return h(
    "fieldset",
    { class: "field field-table" },
    legendWithUnit(ctx, f),
    h(
      "div",
      { class: "table-scroll" },
      h(
        "table",
        { class: "data-table" },
        h("thead", {}, h("tr", {}, h("td"), f.columns.map((c) => h("th", { scope: "col", text: loc(ctx.lang, c) })))),
        h(
          "tbody",
          {},
          f.fixedRows.map((r) =>
            h(
              "tr",
              {},
              h("th", { scope: "row", text: loc(ctx.lang, r) }),
              f.columns.map((c) => h("td", {}, cellControl(ctx, c, [f.key, r.key, c.key], v?.[r.key]?.[c.key], `${loc(ctx.lang, r)} ${loc(ctx.lang, c)}`))),
            ),
          ),
        ),
      ),
    ),
  );
};

const rowsTable = (ctx, f) => {
  const rows = Array.isArray(ctx.value[f.key]) ? ctx.value[f.key] : [];
  const addRow = () => {
    ctx.focus(fieldId(ctx.q, f.key, rows.length, f.columns[0].key));
    ctx.onCommit([f.key], [...rows, {}]);
  };
  const removeRow = (i) => {
    ctx.focus(fieldId(ctx.q, f.key, "add"));
    ctx.onCommit([f.key], rows.filter((_, j) => j !== i));
  };
  return h(
    "fieldset",
    { class: "field field-table" },
    legendWithUnit(ctx, f),
    h(
      "div",
      { class: "table-scroll" },
      h(
        "table",
        { class: "data-table is-rows" },
        h(
          "thead",
          {},
          h("tr", {}, f.columns.map((c) => h("th", { scope: "col", text: loc(ctx.lang, c) })), h("th", { scope: "col" }, h("span", { class: "sr-only", text: t(ctx.lang, "q.row") }))),
        ),
        h(
          "tbody",
          {},
          rows.map((row, i) =>
            h(
              "tr",
              {},
              f.columns.map((c) => h("td", {}, cellControl(ctx, c, [f.key, i, c.key], row?.[c.key], `${loc(ctx.lang, c)}, ${t(ctx.lang, "q.row")} ${i + 1}`))),
              h(
                "td",
                { class: "cell-action" },
                h("button", { type: "button", class: "icon-button", "aria-label": t(ctx.lang, "q.removeRow", { n: i + 1 }), title: t(ctx.lang, "q.removeRow", { n: i + 1 }), onClick: () => removeRow(i) }, icon("x", "icon icon-sm")),
              ),
            ),
          ),
        ),
      ),
    ),
    h("button", { type: "button", id: fieldId(ctx.q, f.key, "add"), class: "button ghost add-row", onClick: addRow }, icon("plus", "icon icon-sm"), h("span", { text: loc(ctx.lang, f, "add") || t(ctx.lang, "q.addRow") })),
  );
};

const RENDERERS = Object.freeze({
  number: numberField,
  range: rangeField,
  choice: choiceField,
  multichoice: multiField,
  text: textField,
  table: (ctx, f) => (f.fixedRows ? gridTable(ctx, f) : rowsTable(ctx, f)),
});

export const renderField = (ctx, field) => (RENDERERS[field.type] ?? textField)(ctx, field);
