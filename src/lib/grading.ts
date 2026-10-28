import { appConfig } from "@/lib/config";
import { quoteAppearsInStudentMessages } from "@/lib/text-normalization";
import type { Simulation } from "@/lib/types";

export type ModelCriterionScore = {
  criterionId: string;
  score: 0 | 1 | 2;
  quote: string;
  comment: string;
};

export type ModelRedFlag = {
  flagId: string;
  quote: string;
  why: string;
  lesson: string;
};

export type ModelGrade = {
  scores: ModelCriterionScore[];
  redFlags: ModelRedFlag[];
  strengths: Array<{ text: string; quote: string }>;
  growth: Array<{ text: string; lesson: string }>;
  rewrittenLine: { original: string; improved: string };
  hiddenFactors: { revealed: string[]; missed: Array<{ factor: string; question: string }> };
  recommendationNote: string;
};

export type CheckedCriterionScore = ModelCriterionScore & {
  verifiedScore: 0 | 1 | 2;
  quoteFound: boolean;
  note?: string;
};

export type CheckedRedFlag = ModelRedFlag & {
  confirmed: boolean;
};

export type CheckedGrade = Omit<ModelGrade, "scores" | "redFlags"> & {
  scores: CheckedCriterionScore[];
  redFlags: CheckedRedFlag[];
  rawScore: number;
  penalty: number;
  finalScore: number;
  band: "high" | "middle" | "low";
  recommendation: "next_level" | "same_level" | "level_1";
};

export function validateCriterionSet(simulation: Simulation, scores: ModelCriterionScore[]) {
  const expected = simulation.criteria.map((criterion) => criterion.id as string);
  const actual = scores.map((score) => score.criterionId);
  const missing = expected.filter((id) => !actual.includes(id));
  const extra = actual.filter((id) => !expected.includes(id));
  const duplicates = actual.filter((id, index) => actual.indexOf(id) !== index);

  if (scores.length !== expected.length || missing.length || extra.length || duplicates.length) {
    throw new Error(
      `Invalid grader criteria: missing=${missing.join(",") || "-"} extra=${extra.join(",") || "-"} duplicates=${
        [...new Set(duplicates)].join(",") || "-"
      }`
    );
  }
}

function bandFor(score: number): CheckedGrade["band"] {
  if (score >= 10) {
    return "high";
  }
  if (score >= 7) {
    return "middle";
  }
  return "low";
}

function recommendationFor(score: number): CheckedGrade["recommendation"] {
  if (score >= appConfig.levelUnlockScore) {
    return "next_level";
  }
  if (score >= 7) {
    return "same_level";
  }
  return "level_1";
}

export function checkAndScoreGrade(simulation: Simulation, grade: ModelGrade, studentMessages: string[]): CheckedGrade {
  validateCriterionSet(simulation, grade.scores);

  const scores = grade.scores.map((score): CheckedCriterionScore => {
    const quoteFound = score.score > 0 && quoteAppearsInStudentMessages(score.quote, studentMessages);
    const verifiedScore = score.score > 0 && !quoteFound ? 0 : score.score;
    return {
      ...score,
      quoteFound,
      verifiedScore,
      note: score.score > 0 && !quoteFound ? "балл обнулён: цитата не найдена" : undefined
    };
  });

  const redFlags = grade.redFlags.map((flag): CheckedRedFlag => ({
    ...flag,
    confirmed: quoteAppearsInStudentMessages(flag.quote, studentMessages)
  }));

  const rawScore = scores.reduce((sum, score) => sum + score.verifiedScore, 0);
  const confirmedFlags = redFlags.filter((flag) => flag.confirmed).length;
  const penalty = confirmedFlags * 2;
  const finalScore = Math.max(0, rawScore - penalty);

  return {
    ...grade,
    scores,
    redFlags,
    rawScore,
    penalty,
    finalScore,
    band: bandFor(finalScore),
    recommendation: recommendationFor(finalScore)
  };
}
