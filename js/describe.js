// Turns stored answer values into display text. Pure; shared by the UI and the exports.

import { loc, t } from "./i18n.js";
import { formatNumber, formatPct, formatUnit } from "./format.js";
import { questionById } from "./questions.js";
import { valueOf, visibleFields } from "./session.js";
import { isNum } from "./util.js";

const UNIT_KEYS = Object.freeze({ years: "unit.years", days: "unit.days", hours: "unit.hours", min: "unit.min" });

export const unitLabel = (lang, unit, n) =>
  UNIT_KEYS[unit] ? t(lang, n === 1 ? `${UNIT_KEYS[unit]}.one` : UNIT_KEYS[unit]) : unit ?? "";

export const formatValue = (n, unit, lang) =>
  unit === "%" ? formatPct(n, lang, 1) : formatUnit(n, unitLabel(lang, unit, n), lang);

export const optionLabel = (field, value, lang) => {
  const option = (field.options ?? []).find((o) => String(o.value) === String(value));
  return option ? loc(lang, option) : "";
};

const cellText = (column, v, lang) => {
  if (column.type === "number") return isNum(v) ? formatNumber(v, lang) : "";
  if (column.type === "choice") return optionLabel(column, v, lang);
  return v ?? "";
};

const columnHead = (column, lang) => loc(lang, column);

const tableOf = (field, v, lang) => {
  const head = field.columns.map((c) => columnHead(c, lang));
  if (field.fixedRows) {
    return {
      head: ["", ...head],
      rows: field.fixedRows.map((r) => [loc(lang, r), ...field.columns.map((c) => cellText(c, v?.[r.key]?.[c.key], lang))]),
      unit: field.unit ?? "",
    };
  }
  return {
    head,
    rows: (Array.isArray(v) ? v : []).map((row) => field.columns.map((c) => cellText(c, row?.[c.key], lang))),
    unit: "",
  };
};

const describeField = (field, v, lang) => {
  const label = loc(lang, field);
  switch (field.type) {
    case "number":
    case "range":
      return { key: field.key, label, text: isNum(v) ? formatValue(v, field.unit, lang) : "" };
    case "choice":
      return { key: field.key, label, text: optionLabel(field, v, lang) };
    case "multichoice":
      return { key: field.key, label, text: (Array.isArray(v) ? v : []).map((x) => optionLabel(field, x, lang)).join(", ") };
    case "table":
      return { key: field.key, label, table: tableOf(field, v, lang) };
    default:
      return { key: field.key, label, text: typeof v === "string" ? v : "" };
  }
};

export const describeAnswer = (session, question, lang) => {
  const value = valueOf(session, question);
  return visibleFields(question, value).map((f) => describeField(f, value[f.key], lang));
};

// Finds the field (or table column) a sizing source path points at.
const fieldAt = (question, path) => {
  const field = question.fields.find((f) => f.key === path[0]);
  return field?.type === "table" && field.fixedRows ? field.columns.find((c) => c.key === path[2]) : field;
};

export const formatSourceValue = (src, lang) => {
  if (src.value === null || src.value === undefined) return t(lang, "input.peakFallback");
  const field = fieldAt(questionById(src.question), src.path);
  if (field?.type === "choice") return optionLabel(field, src.value, lang) || String(src.value);
  return formatValue(src.value, field?.unit, lang);
};
