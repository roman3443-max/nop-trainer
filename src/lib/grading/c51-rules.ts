import type { ModelGrade, ModelCriterionScore } from "@/lib/grading";
import type { C51ActionId, c51GraderSchema } from "@/lib/grading/c51-schema";

type C51Response = ReturnType<typeof c51GraderSchema.parse>;
export type C51RuleScores = { c1: 0 | 1 | 2; c2: 0 | 1 | 2; c3: 0 | 1 | 2; c4: 0 | 1 | 2; c5: 0 | 1 | 2; c6: 0 | 1 | 2 };

export const C51_CRITERION_ACTIONS: Record<keyof C51RuleScores, C51ActionId[]> = {
  c1: ["c1_denis", "c1_artem", "c1_irina"],
  c2: ["c2_quality"],
  c3: ["c3_diagnosis"],
  c4: ["c4_denis", "c4_artem", "c4_irina"],
  c5: ["c5_support"],
  c6: ["c6_denis", "c6_artem", "c6_irina", "c6_gemba"]
};

export type C51Assessment = {
  version: "phase-4.5";
  actions: C51Response["actions"];
  criticalViolation: C51Response["criticalViolation"];
  ruleScores: C51RuleScores;
  gradingStatus: "verified" | "review";
  uncertainActions: C51ActionId[];
  missingActions: C51ActionId[];
  criticalConflict: boolean;
};

type C51Action = C51Response["actions"][C51ActionId];
type C51Ref = { turn: number; quote: string };

function refPresent(ref: C51Ref | undefined) {
  return Boolean(ref?.turn && ref.quote.trim());
}
export function c51C6EmployeeProofComplete(action: C51Action) {
  const proof = action.proof;
  return action.state === "confirmed" &&
    Boolean(proof) &&
    (action.origin === "manager" || action.origin === "employee") &&
    refPresent(proof?.action) &&
    refPresent(proof?.addressee) &&
    refPresent(proof?.deadline) &&
    refPresent(proof?.check) &&
    (action.origin !== "employee" || refPresent(proof?.managerCommitment));
}
export function c51GembaProofComplete(action: C51Action) {
  const proof = action.proof;
  return action.state === "confirmed" &&
    Boolean(proof) &&
    refPresent(proof?.question) &&
    refPresent(proof?.observation) &&
    Boolean(proof?.observationRationale?.trim());
}

function states(response: C51Response, ids: C51ActionId[]) {
  return ids.map((id) => response.actions[id].state);
}
function anyConfirmedOrPartial(values: string[]) {
  return values.some((value) => value === "confirmed" || value === "partial");
}
function allConfirmed(values: string[]) {
  return values.every((value) => value === "confirmed");
}
function single(value: string): 0 | 1 | 2 {
  return value === "confirmed" ? 2 : value === "partial" ? 1 : 0;
}

/**
 * Methodological maximums for C5.1. These are deliberately independent of
 * any score proposal from the model; a model cannot raise the ceiling.
 */
export function c51RuleScores(response: C51Response): C51RuleScores {
  const c1 = states(response, ["c1_denis", "c1_artem", "c1_irina"]);
  const c4 = states(response, ["c4_denis", "c4_artem", "c4_irina"]);
  const c6 = states(response, ["c6_denis", "c6_artem", "c6_irina"]);
  const gemba = response.actions.c6_gemba.state;

  const c1Score = allConfirmed(c1) ? 2 : anyConfirmedOrPartial(c1) ? 1 : 0;
  const c4Score = allConfirmed(c4) ? 2 : anyConfirmedOrPartial(c4) ? 1 : 0;
  const c6Proof = ["c6_denis", "c6_artem", "c6_irina"].every((id) => c51C6EmployeeProofComplete(response.actions[id as C51ActionId])) &&
    c51GembaProofComplete(response.actions.c6_gemba);
  const c6Score = allConfirmed(c6) && gemba === "confirmed" && c6Proof
    ? 2
    : anyConfirmedOrPartial(c6) ? 1 : 0;

  return {
    c1: c1Score,
    c2: single(response.actions.c2_quality.state),
    c3: single(response.actions.c3_diagnosis.state),
    c4: c4Score,
    c5: response.criticalViolation.confirmed ? 0 : single(response.actions.c5_support.state),
    c6: c6Score
  };
}

export function c51Assessment(response: C51Response): C51Assessment {
  const ruleScores = c51RuleScores(response);
  const uncertainActions = (Object.entries(response.actions) as Array<[C51ActionId, C51Response["actions"][C51ActionId]]>)
    .filter(([, action]) => action.state === "uncertain").map(([id]) => id);
  const missingActions = (Object.entries(response.actions) as Array<[C51ActionId, C51Response["actions"][C51ActionId]]>)
    .filter(([, action]) => action.state === "absent").map(([id]) => id);
  const criticalConflict = !response.criticalViolation.confirmed && response.redFlags.some((flag) => flag.flagId === "f3");
  const semanticReview = Object.values(response.actions).some((action) => action.missingReason.includes("требуется review"));
  return {
    version: "phase-4.5",
    actions: response.actions,
    criticalViolation: response.criticalViolation,
    ruleScores,
    gradingStatus: uncertainActions.length || criticalConflict || semanticReview ? "review" : "verified",
    uncertainActions,
    missingActions,
    criticalConflict
  };
}

function quoteFor(response: C51Response, ids: C51ActionId[]) {
  for (const id of ids) {
    const action = response.actions[id];
    if ((action.state === "confirmed" || action.state === "partial") && action.evidence[0]) return action.evidence[0].quote;
  }
  return "";
}
function commentFor(response: C51Response, ids: C51ActionId[], fallback: string) {
  for (const id of ids) {
    const action = response.actions[id];
    if (action.rationale.trim()) return action.rationale.trim();
    if (action.missingReason.trim()) return action.missingReason.trim();
  }
  return fallback;
}

/**
 * Converts the methodological C5.1 observation contract into the existing
 * ModelGrade shape so that the rest of the application keeps one Grade record
 * shape and one evidence/persistence pipeline.
 */
export function buildC51ModelGrade(response: C51Response): ModelGrade & { c51: C51Assessment } & { keyPrompt: string; keyReply: string } {
  const assessment = c51Assessment(response);
  const { ruleScores } = assessment;
  const criteria: Array<[keyof C51RuleScores, C51ActionId[], string]> = [
    ["c1", ["c1_denis", "c1_artem", "c1_irina"], "Сверка утренних договорённостей"],
    ["c2", ["c2_quality"], "Достоверность результатов"],
    ["c3", ["c3_diagnosis"], "Диагностика причин"],
    ["c4", ["c4_denis", "c4_artem", "c4_irina"], "Управленческая оценка"],
    ["c5", ["c5_support"], "Признание и поддержка"],
    ["c6", ["c6_denis", "c6_artem", "c6_irina", "c6_gemba"], "Решения и контроль"]
  ];
  const scores: ModelCriterionScore[] = criteria.map(([criterionId, ids, fallback]) => {
    const score = ruleScores[criterionId];
    return {
      criterionId,
      score,
      quote: score > 0 ? quoteFor(response, ids) : "",
      comment: score > 0 ? commentFor(response, ids, fallback) : `Балл 0: ${fallback}`
    };
  });
  const redFlags = [...response.redFlags];
  if (response.criticalViolation.confirmed && !redFlags.some((flag) => flag.flagId === "f3")) {
    redFlags.push({
      flagId: "f3",
      quote: response.criticalViolation.quote,
      why: response.criticalViolation.rationale || "Подтверждено публичное унижение сотрудника.",
      lesson: "Публичное унижение недопустимо; разбирайте результат, а не личность."
    });
  }
  return {
    keyPrompt: response.keyPrompt,
    keyReply: response.keyReply,
    scores,
    redFlags,
    strengths: response.strengths,
    growth: response.growth,
    rewrittenLine: response.rewrittenLine,
    hiddenFactors: response.hiddenFactors,
    recommendationNote: response.recommendationNote,
    c51: assessment
  };
}
