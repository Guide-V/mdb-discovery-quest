// Number formatting and parsing. Pure; uses Intl only.

import { isNum } from "./util.js";

const LOCALES = Object.freeze({ th: "th-TH", en: "en-US" });

// Fewer decimals as numbers grow: 0.84, 27.7, 1,840.
const autoDigits = (n) => {
  const abs = Math.abs(n);
  if (abs >= 100) return 0;
  if (abs >= 10) return 1;
  return 2;
};

export const formatNumber = (n, lang = "en", maxDigits) =>
  isNum(n)
    ? new Intl.NumberFormat(LOCALES[lang] ?? LOCALES.en, {
        maximumFractionDigits: maxDigits ?? autoDigits(n),
      }).format(n)
    : "–";

export const formatUnit = (n, unit, lang = "en", maxDigits) =>
  unit ? `${formatNumber(n, lang, maxDigits)} ${unit}` : formatNumber(n, lang, maxDigits);

export const formatTB = (n, lang) => formatUnit(n, "TB", lang);
export const formatGB = (n, lang) => formatUnit(n, "GB", lang);
export const formatOps = (n, lang) => formatUnit(n, "ops/s", lang, 0);
export const formatPct = (n, lang, maxDigits = 0) =>
  isNum(n) ? `${formatNumber(n, lang, maxDigits)}%` : "–";

// Accepts "5,000", "5 000", "1_000" and "1.5". Returns null for empty input
// and NaN for anything that is not a number.
export const parseNumber = (text) => {
  const cleaned = String(text ?? "").replace(/[\s,_]/g, "");
  if (cleaned === "") return null;
  if (!/^-?(\d+\.?\d*|\.\d+)(e-?\d+)?$/i.test(cleaned)) return NaN;
  return Number(cleaned);
};

export const formatDuration = (ms) => {
  const totalSeconds = Math.floor(Math.max(0, ms) / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
};
