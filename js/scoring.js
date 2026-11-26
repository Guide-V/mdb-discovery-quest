// XP, confidence, quest status and badges. Pure functions of the session.

import { QUESTIONS, QUESTS, questionById, questionsOf } from "./questions.js";
import { answerOf, hasEvidence, isAnswered, isHandled, valueOf } from "./session.js";
import { isNum, sum } from "./util.js";

export const XP = Object.freeze({ confirmed: 10, estimate: 5, followup: 2, evidence: 5 });
export const CONFIDENCE_FACTOR = Object.freeze({ confirmed: 1, estimate: 0.5, followup: 0 });
export const REVEAL_QUESTS = Object.freeze(["landscape", "workload", "growth"]);

export const questionXp = (session, question) =>
  (XP[answerOf(session, question.id).status] ?? 0) + (hasEvidence(session, question) ? XP.evidence : 0);

export const maxQuestionXp = (question) => XP.confirmed + (question.evidence ? XP.evidence : 0);

export const totalXp = (session) => sum(QUESTIONS.map((q) => questionXp(session, q)));
export const maxXp = () => sum(QUESTIONS.map(maxQuestionXp));

export const confidence = (session) =>
  sum(QUESTIONS.map((q) => q.weight * (CONFIDENCE_FACTOR[answerOf(session, q.id).status] ?? 0))) /
  sum(QUESTIONS.map((q) => q.weight));

export const answeredCount = (session) => QUESTIONS.filter((q) => isAnswered(answerOf(session, q.id))).length;
export const followUpCount = (session) => QUESTIONS.filter((q) => answerOf(session, q.id).status === "followup").length;
export const evidenceCount = (session) => QUESTIONS.filter((q) => hasEvidence(session, q)).length;

export const questProgress = (session, questId) => {
  const questions = questionsOf(questId);
  const handled = questions.filter((q) => isHandled(answerOf(session, q.id))).length;
  const status = handled === questions.length ? "complete" : handled > 0 ? "in_progress" : "available";
  return {
    handled,
    total: questions.length,
    status,
    xp: sum(questions.map((q) => questionXp(session, q))),
    maxXp: sum(questions.map(maxQuestionXp)),
  };
};

export const revealUnlocked = (session) => REVEAL_QUESTS.every((id) => questProgress(session, id).status === "complete");

export const openRevealQuestions = (session) =>
  REVEAL_QUESTS.flatMap(questionsOf).filter((q) => !isHandled(answerOf(session, q.id)));

const answered = (session, id) => isAnswered(answerOf(session, id));
const field = (session, id) => valueOf(session, questionById(id));

export const BADGES = Object.freeze([
  { id: "hot_data_hunter", icon: "flame", test: (s) => answered(s, "hot_data") },
  {
    id: "peak_seeker",
    icon: "peak",
    test: (s) => {
      const { read = {}, write = {} } = field(s, "tps").ops ?? {};
      return answered(s, "tps") && (isNum(read.avg) || isNum(write.avg)) && (isNum(read.peak) || isNum(write.peak));
    },
  },
  { id: "time_traveller", icon: "clock", test: (s) => answered(s, "growth") && answered(s, "horizon") },
  {
    id: "resilience_architect",
    icon: "shield",
    test: (s) => {
      const v = field(s, "rpo_rto");
      return answered(s, "rpo_rto") && isNum(v.rpoMin) && isNum(v.rtoMin) && Boolean(v.dr);
    },
  },
  { id: "evidence_bringer", icon: "doc", test: (s) => evidenceCount(s) >= 2 },
  { id: "mission_complete", icon: "flag", test: (s) => QUESTS.every((q) => questProgress(s, q.id).status === "complete") },
].map(Object.freeze));

export const earnedBadges = (session) => BADGES.filter((b) => b.test(session)).map((b) => b.id);

export const newlyEarned = (before, after) => after.filter((id) => !before.includes(id));
