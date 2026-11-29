// Session model. Every function is pure and returns a new session.

import { QUESTIONS, QUESTS, questionById, questionsOf } from "./questions.js";
import { LANGS, DEFAULT_LANG } from "./i18n.js";
import { DEFAULT_ASSUMPTIONS } from "./sizing.js";
import { ceilSafe, getIn, isNum, isPlainObject, pick, setIn } from "./util.js";

export const SESSION_VERSION = 1;
export const STORAGE_KEY = "sdq.session.v1";
export const APP_ID = "sizing-discovery-quest";
export const STATUSES = Object.freeze(["confirmed", "estimate", "followup"]);
export const THEMES = Object.freeze(["dark", "light"]);
export const SCREENS = Object.freeze(["briefing", "map", "quest", "reveal", "architecture", "wrapup"]);

// Screens that open early in presenter mode (R) and remember that choice.
const PREVIEW_SCREENS = Object.freeze(["reveal", "architecture"]);

export const EDITABLE_ASSUMPTIONS = Object.freeze(pick(DEFAULT_ASSUMPTIONS, ["compressionRatio", "nodeRamGB", "maxDiskPerShardTB", "writeGrowthPct", "cacheFillTarget", "indexBytesPerEntry", "multiRegionNodesPerShard"]));

const EMPTY_ANSWER = Object.freeze({ status: null });

export const createSession = () => ({
  version: SESSION_VERSION,
  meta: { customer: "", project: "", callDate: "", attendees: "" },
  lang: DEFAULT_LANG,
  theme: "dark",
  screen: { name: "briefing" },
  answers: {},
  assumptions: { ...EDITABLE_ASSUMPTIONS },
  timer: { elapsedMs: 0, runningSince: null },
});

// ---- Answers -------------------------------------------------------------

export const defaultValue = (question) =>
  Object.fromEntries(question.fields.filter((f) => f.default !== undefined).map((f) => [f.key, f.default]));

export const answerOf = (session, id) => session.answers[id] ?? EMPTY_ANSWER;

export const valueOf = (session, question) => ({
  ...defaultValue(question),
  ...(answerOf(session, question.id).value ?? {}),
});

export const isAnswered = (answer) => answer?.status === "confirmed" || answer?.status === "estimate";
export const isHandled = (answer) => STATUSES.includes(answer?.status);

export const visibleFields = (question, value) =>
  question.fields.filter((f) => !f.showIf || value[f.showIf.key] === f.showIf.equals);

export const hasEvidence = (session, question) => {
  if (!question.evidence) return false;
  if (question.evidenceWhen) {
    const chosen = valueOf(session, question)[question.evidenceWhen.key];
    return question.evidenceWhen.in.includes(chosen);
  }
  return answerOf(session, question.id).evidence === true;
};

const updateAnswer = (session, id, fn) => ({
  ...session,
  answers: { ...session.answers, [id]: fn(answerOf(session, id)) },
});

export const setFieldValue = (session, id, path, value) =>
  updateAnswer(session, id, (answer) => ({
    ...answer,
    status: answer.status ?? "confirmed",
    value: setIn(valueOf(session, questionById(id)), path, value),
  }));

export const setStatus = (session, id, status) =>
  updateAnswer(session, id, (answer) => ({ ...answer, status: STATUSES.includes(status) ? status : null }));

const ANSWER_FIELDS = Object.freeze(["owner", "due", "evidence", "evidenceOwner", "evidenceDue"]);

export const setAnswerField = (session, id, field, value) =>
  ANSWER_FIELDS.includes(field) ? updateAnswer(session, id, (answer) => ({ ...answer, [field]: value })) : session;

// Free-text context for any question. It never changes the status, so it earns nothing.
export const setNote = (session, id, text) =>
  questionById(id)
    ? updateAnswer(session, id, ({ note, ...rest }) => (String(text) === "" ? rest : { ...rest, note: String(text) }))
    : session;

const FOLLOW_UP_FIELDS = Object.freeze({
  followup: { owner: "owner", due: "due" },
  evidence: { owner: "evidenceOwner", due: "evidenceDue" },
});

export const setFollowUpField = (session, id, kind, field, value) =>
  setAnswerField(session, id, FOLLOW_UP_FIELDS[kind][field], value);

export const followUps = (session) =>
  QUESTIONS.flatMap((q) => {
    const answer = answerOf(session, q.id);
    const open = answer.status === "followup" ? [{ kind: "followup", questionId: q.id, owner: answer.owner ?? "", due: answer.due ?? "" }] : [];
    const evidence = hasEvidence(session, q)
      ? [{ kind: "evidence", questionId: q.id, label: q.evidence, owner: answer.evidenceOwner ?? "", due: answer.evidenceDue ?? "" }]
      : [];
    return [...open, ...evidence];
  });

// ---- Session-level updates ----------------------------------------------

export const setMeta = (session, key, value) => ({ ...session, meta: { ...session.meta, [key]: String(value) } });
export const setScreen = (session, screen) => ({ ...session, screen });
export const setLang = (session, lang) => (LANGS.includes(lang) ? { ...session, lang } : session);
export const setTheme = (session, theme) => (THEMES.includes(theme) ? { ...session, theme } : session);

export const setAssumption = (session, key, value) =>
  key in EDITABLE_ASSUMPTIONS ? { ...session, assumptions: { ...session.assumptions, [key]: value } } : session;

export const resetAssumptions = (session) => ({ ...session, assumptions: { ...EDITABLE_ASSUMPTIONS } });

// ---- Timer ---------------------------------------------------------------

export const CALL_MINUTES = 45;

export const timerElapsed = (timer, now) =>
  timer.elapsedMs + (timer.runningSince === null ? 0 : Math.max(0, now - timer.runningSince));

export const startTimer = (session, now) =>
  session.timer.runningSince === null ? { ...session, timer: { ...session.timer, runningSince: now } } : session;

export const pauseTimer = (session, now) => ({
  ...session,
  timer: { elapsedMs: timerElapsed(session.timer, now), runningSince: null },
});

export const resetTimer = (session) => ({ ...session, timer: { elapsedMs: 0, runningSince: null } });

// ---- Sizing inputs -------------------------------------------------------

// Maps answers to computeSizing() inputs. Unanswered and follow-up questions
// fall back to the question default and are reported as "assumed".
export const SIZING_SOURCES = Object.freeze([
  { key: "dataTB", question: "data_total", path: ["tb"] },
  { key: "docKB", question: "doc_size", path: ["kb"] },
  { key: "indexCount", question: "index_count", path: ["count"] },
  { key: "readAvg", question: "tps", path: ["ops", "read", "avg"] },
  { key: "writeAvg", question: "tps", path: ["ops", "write", "avg"] },
  { key: "readPeak", question: "tps", path: ["ops", "read", "peak"], fallback: null },
  { key: "writePeak", question: "tps", path: ["ops", "write", "peak"], fallback: null },
  { key: "insertPct", question: "write_type", path: ["insertPct"] },
  { key: "updatePayloadKB", question: "write_type", path: ["payloadKB"] },
  { key: "growthPct", question: "growth", path: ["pct"] },
  { key: "horizonYears", question: "horizon", path: ["years"] },
  { key: "retentionYears", question: "retention", path: ["years"] },
  { key: "drMode", question: "rpo_rto", path: ["dr"], fallback: "single_region" },
  { key: "hotMode", question: "hot_data", path: ["mode"] },
  { key: "hotTB", question: "hot_data", path: ["tb"] },
  { key: "hotWindowDays", question: "hot_data", path: ["window"] },
].map(Object.freeze));

const usable = (v) => isNum(v) || (typeof v === "string" && v !== "");

const resolveSource = (session, src) => {
  const question = questionById(src.question);
  const answer = answerOf(session, question.id);
  const value = getIn(valueOf(session, question), src.path);
  const fallback = getIn(defaultValue(question), src.path) ?? src.fallback;
  return isAnswered(answer) && usable(value)
    ? { ...src, value, source: answer.status }
    : { ...src, value: fallback, source: "assumed" };
};

export const toSizingInputs = (session) => {
  const sources = Object.fromEntries(SIZING_SOURCES.map((src) => [src.key, resolveSource(session, src)]));
  const v = (key) => sources[key].value;
  const hot =
    v("hotMode") === "window"
      ? { mode: "window", days: v("hotWindowDays"), retentionYears: v("retentionYears") }
      : { mode: "tb", tb: v("hotTB") };
  const inputs = {
    dataTB: v("dataTB"),
    docKB: v("docKB"),
    indexCount: v("indexCount"),
    readAvg: v("readAvg"),
    writeAvg: v("writeAvg"),
    readPeak: v("readPeak"),
    writePeak: v("writePeak"),
    insertPct: v("insertPct"),
    updatePayloadKB: v("updatePayloadKB"),
    growthPct: v("growthPct"),
    horizonYears: v("horizonYears"),
    drMode: v("drMode"),
    hot,
  };
  return { inputs, assumptions: session.assumptions, sources };
};

// The sources the math uses for the current hot-data mode, in display order.
// Average reads are recorded but do not enter any formula; peaks do.
export const relevantSources = (sources) => {
  const windowMode = sources.hotMode.value === "window";
  const hide = ["hotMode", "readAvg", ...(windowMode ? ["hotTB"] : ["hotWindowDays", "retentionYears"])];
  return Object.values(sources).filter((s) => !hide.includes(s.key));
};

const ARCHIVE_YEARS = Object.freeze({ yes_after_1y: 1, yes_after_2y: 2 });

// Above 2 TB per shard, restore time and the backup guideline become a concern.
const SMALL_SHARD_TB = 2;

const answeredField = (session, id, key) => {
  const q = questionById(id);
  return isAnswered(answerOf(session, id)) ? valueOf(session, q)[key] : undefined;
};

const shardSizeCaveats = (session, result) => {
  if (!result?.ok || result.assumptions.maxDiskPerShardTB <= SMALL_SHARD_TB) return [];
  const { day1, assumptions } = result;
  const rto = answeredField(session, "rpo_rto", "rtoMin");
  return [
    {
      key: "shardDisk",
      vars: {
        max: assumptions.maxDiskPerShardTB,
        now: day1.shardsByDisk,
        alt: ceilSafe(day1.provisionedDiskTB / SMALL_SHARD_TB),
        backup: ceilSafe(day1.dataTB / SMALL_SHARD_TB),
      },
    },
    ...(isNum(rto) ? [{ key: "shardDiskRto", vars: { rto } }] : []),
    ...(answeredField(session, "backup", "pitr") === "yes" ? [{ key: "shardDiskPitr", vars: {} }] : []),
  ];
};

export const sizingCaveats = (session, warnings = [], result = null) => {
  const scope = valueOf(session, questionById("data_total")).scope;
  const archive = valueOf(session, questionById("retention")).archive;
  return [
    ...(scope === "includes_indexes_logs" ? [{ key: "scope", vars: {} }] : []),
    ...(scope === "not_sure" ? [{ key: "scopeUnsure", vars: {} }] : []),
    ...(archive in ARCHIVE_YEARS ? [{ key: "archive", vars: { n: ARCHIVE_YEARS[archive] } }] : []),
    ...(warnings.includes("hot_capped") ? [{ key: "hotCapped", vars: {} }] : []),
    ...shardSizeCaveats(session, result),
  ];
};

// ---- Import and restore --------------------------------------------------

const str = (v) => (v === undefined || v === null ? "" : String(v));
const optStr = (v) => (typeof v === "string" ? v : undefined);

const sanitizeScreen = (screen) => {
  const name = SCREENS.includes(screen?.name) ? screen.name : "map";
  if (name !== "quest") return PREVIEW_SCREENS.includes(name) ? { name, preview: screen.preview === true } : { name };
  const count = questionsOf(screen.questId).length;
  return count > 0 && Number.isInteger(screen.index) && screen.index >= 0 && screen.index < count
    ? { name, questId: screen.questId, index: screen.index }
    : { name: "map" };
};

const sanitizeAnswer = (raw) => {
  const answer = {
    status: STATUSES.includes(raw.status) ? raw.status : null,
    ...(isPlainObject(raw.value) ? { value: raw.value } : {}),
    ...(raw.evidence === true ? { evidence: true } : {}),
  };
  return ["owner", "due", "evidenceOwner", "evidenceDue", "note"].reduce(
    (acc, key) => (optStr(raw[key]) === undefined ? acc : { ...acc, [key]: raw[key] }),
    answer,
  );
};

const sanitizeAssumptions = (raw = {}) =>
  Object.fromEntries(
    Object.entries(EDITABLE_ASSUMPTIONS).map(([key, fallback]) => {
      const v = raw[key];
      const ok = isNum(v) || (key === "writeGrowthPct" && v === null);
      return [key, ok ? v : fallback];
    }),
  );

export const sanitizeSession = (raw) => {
  if (!isPlainObject(raw) || raw.version !== SESSION_VERSION) return null;
  const base = createSession();
  const meta = isPlainObject(raw.meta) ? raw.meta : {};
  const answers = isPlainObject(raw.answers) ? raw.answers : {};
  const timer = isPlainObject(raw.timer) ? raw.timer : {};
  return {
    ...base,
    meta: Object.fromEntries(Object.keys(base.meta).map((k) => [k, str(meta[k])])),
    lang: LANGS.includes(raw.lang) ? raw.lang : base.lang,
    theme: THEMES.includes(raw.theme) ? raw.theme : base.theme,
    screen: sanitizeScreen(raw.screen),
    answers: Object.fromEntries(
      Object.entries(answers)
        .filter(([id, a]) => questionById(id) && isPlainObject(a))
        .map(([id, a]) => [id, sanitizeAnswer(a)]),
    ),
    assumptions: sanitizeAssumptions(isPlainObject(raw.assumptions) ? raw.assumptions : {}),
    timer: { elapsedMs: isNum(timer.elapsedMs) && timer.elapsedMs >= 0 ? timer.elapsedMs : 0, runningSince: null },
  };
};

// Storage keeps a running timer running across a refresh.
export const restoreSession = (raw) => {
  const session = sanitizeSession(raw);
  const since = raw?.timer?.runningSince;
  return session && isNum(since) ? { ...session, timer: { ...session.timer, runningSince: since } } : session;
};

export const toExportJson = (session, now) =>
  JSON.stringify({ app: APP_ID, exportedAt: new Date(now).toISOString(), session }, null, 2);

export const parseImport = (text) => {
  try {
    const parsed = JSON.parse(text);
    const raw = isPlainObject(parsed) && parsed.app === APP_ID ? parsed.session : parsed;
    const session = sanitizeSession(raw);
    return session ? { ok: true, session } : { ok: false, error: "not a version 1 session" };
  } catch (error) {
    return { ok: false, error: error.message };
  }
};

export const questOrder = () => [...QUESTS].sort((a, b) => a.order - b.order);
