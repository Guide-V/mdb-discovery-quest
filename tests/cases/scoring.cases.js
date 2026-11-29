import { createSession, setAnswerField, setFieldValue, setNote, setStatus } from "../../js/session.js";
import { QUESTIONS, QUESTS } from "../../js/questions.js";
import {
  answeredCount,
  confidence,
  earnedBadges,
  evidenceCount,
  maxXp,
  newlyEarned,
  questProgress,
  questionXp,
  revealUnlocked,
  totalXp,
} from "../../js/scoring.js";

const markAll = (session, ids, status) => ids.reduce((s, id) => setStatus(s, id, status), session);
const idsOf = (questId) => QUESTIONS.filter((q) => q.quest === questId).map((q) => q.id);
const q = (id) => QUESTIONS.find((x) => x.id === id);

export default (test) => {
  test("XP: 10 confirmed, 5 estimate, 2 follow-up, 0 unanswered", (a) => {
    a.equal(questionXp(setStatus(createSession(), "doc_size", "confirmed"), q("doc_size")), 10);
    a.equal(questionXp(setStatus(createSession(), "doc_size", "estimate"), q("doc_size")), 5);
    a.equal(questionXp(setStatus(createSession(), "doc_size", "followup"), q("doc_size")), 2);
    a.equal(questionXp(createSession(), q("doc_size")), 0);
  });

  test("XP: +5 when evidence is promised on an eligible question", (a) => {
    const s = setAnswerField(setStatus(createSession(), "tps", "estimate"), "tps", "evidence", true);
    a.equal(questionXp(s, q("tps")), 10);
    const ineligible = setAnswerField(setStatus(createSession(), "doc_size", "confirmed"), "doc_size", "evidence", true);
    a.equal(questionXp(ineligible, q("doc_size")), 10, "no bonus without an evidence label");
  });

  test("XP: schema evidence comes from the share choice", (a) => {
    const s = setFieldValue(createSession(), "schema_evidence", ["share"], "yes_now");
    a.equal(questionXp(s, q("schema_evidence")), 15);
    const no = setFieldValue(createSession(), "schema_evidence", ["share"], "no");
    a.equal(questionXp(no, q("schema_evidence")), 10);
  });

  test("max XP is 20 questions × 10 plus 4 evidence bonuses × 5", (a) => {
    a.equal(maxXp(), 220);
    a.equal(totalXp(markAll(createSession(), QUESTIONS.map((x) => x.id), "confirmed")), 200);
  });

  test("confidence: 0 when empty, 100% when all confirmed, 50% when all estimates", (a) => {
    a.equal(confidence(createSession()), 0);
    a.equal(confidence(markAll(createSession(), QUESTIONS.map((x) => x.id), "confirmed")), 1);
    a.equal(confidence(markAll(createSession(), QUESTIONS.map((x) => x.id), "estimate")), 0.5);
    a.equal(confidence(markAll(createSession(), QUESTIONS.map((x) => x.id), "followup")), 0);
  });

  test("confidence weights high-impact questions 3×", (a) => {
    a.approx(confidence(setStatus(createSession(), "data_total", "confirmed")), 3 / 38, 1e-12, "weight 3");
    a.approx(confidence(setStatus(createSession(), "doc_size", "confirmed")), 1 / 38, 1e-12, "weight 1");
    a.approx(confidence(setStatus(createSession(), "data_total", "estimate")), 1.5 / 38, 1e-12, "estimate");
  });

  test("answered counts confirmed and estimate, not follow-ups", (a) => {
    let s = setStatus(createSession(), "growth", "confirmed");
    s = setStatus(s, "horizon", "estimate");
    s = setStatus(s, "tps", "followup");
    a.equal(answeredCount(s), 2);
  });

  test("quest status: available, in progress, complete (follow-ups count as handled)", (a) => {
    a.equal(questProgress(createSession(), "growth").status, "available");
    const partial = setStatus(createSession(), "growth", "confirmed");
    a.equal(questProgress(partial, "growth").status, "in_progress");
    const done = markAll(partial, ["horizon", "current_servers"], "followup");
    const p = questProgress(done, "growth");
    a.equal(p.status, "complete");
    a.equal(p.handled, 3);
    a.equal(p.xp, 14);
  });

  test("reveal unlocks only when quests 1 to 3 are complete", (a) => {
    const first3 = ["landscape", "workload", "growth"].flatMap(idsOf);
    a.equal(revealUnlocked(markAll(createSession(), first3.slice(1), "confirmed")), false);
    a.equal(revealUnlocked(markAll(createSession(), first3, "estimate")), true);
  });

  test("badge: Hot Data Hunter needs hot data answered, not followed up", (a) => {
    a.ok(!earnedBadges(setStatus(createSession(), "hot_data", "followup")).includes("hot_data_hunter"));
    a.ok(earnedBadges(setStatus(createSession(), "hot_data", "estimate")).includes("hot_data_hunter"));
  });

  test("badge: Peak Seeker needs an average and a peak", (a) => {
    const avgOnly = setStatus(createSession(), "tps", "confirmed");
    a.ok(!earnedBadges(avgOnly).includes("peak_seeker"), "average only");
    const withPeak = setFieldValue(avgOnly, "tps", ["ops", "write", "peak"], 12000);
    a.ok(earnedBadges(withPeak).includes("peak_seeker"));
  });

  test("badge: Time Traveller needs growth and horizon", (a) => {
    const one = setStatus(createSession(), "growth", "confirmed");
    a.ok(!earnedBadges(one).includes("time_traveller"));
    a.ok(earnedBadges(setStatus(one, "horizon", "confirmed")).includes("time_traveller"));
  });

  test("badge: Resilience Architect needs RPO, RTO and DR", (a) => {
    let s = setFieldValue(createSession(), "rpo_rto", ["rpoMin"], 5);
    s = setFieldValue(s, "rpo_rto", ["rtoMin"], 60);
    a.ok(!earnedBadges(s).includes("resilience_architect"), "no DR yet");
    s = setFieldValue(s, "rpo_rto", ["dr"], "dr_region_standby");
    a.ok(earnedBadges(s).includes("resilience_architect"));
  });

  test("badge: Evidence Bringer needs 2 evidence items", (a) => {
    const one = setAnswerField(createSession(), "tps", "evidence", true);
    a.equal(evidenceCount(one), 1);
    a.ok(!earnedBadges(one).includes("evidence_bringer"));
    const two = setAnswerField(one, "top_queries", "evidence", true);
    a.ok(earnedBadges(two).includes("evidence_bringer"));
  });

  test("badge: Mission Complete needs every quest complete", (a) => {
    const allButOne = markAll(createSession(), QUESTIONS.slice(1).map((x) => x.id), "followup");
    a.ok(!earnedBadges(allButOne).includes("mission_complete"));
    a.ok(earnedBadges(setStatus(allButOne, QUESTIONS[0].id, "followup")).includes("mission_complete"));
    a.equal(QUESTS.every((x) => questProgress(setStatus(allButOne, QUESTIONS[0].id, "followup"), x.id).status === "complete"), true);
  });

  test("newlyEarned returns only badges that were not held before", (a) => {
    a.deepEqual(newlyEarned(["peak_seeker"], ["peak_seeker", "time_traveller"]), ["time_traveller"]);
    a.deepEqual(newlyEarned(["peak_seeker"], []), []);
  });

  test("notes alone give no XP, no confidence and no answered count", (a) => {
    const s = QUESTIONS.reduce((acc, x) => setNote(acc, x.id, "context"), createSession());
    a.equal(totalXp(s), 0, "xp");
    a.equal(confidence(s), 0, "confidence");
    a.equal(answeredCount(s), 0, "answered");
    a.equal(revealUnlocked(s), false, "reveal stays locked");
  });

  test("a note does not change the XP of an answered question", (a) => {
    const base = setStatus(createSession(), "doc_size", "confirmed");
    a.equal(questionXp(setNote(base, "doc_size", "more context"), q("doc_size")), questionXp(base, q("doc_size")));
  });
};
