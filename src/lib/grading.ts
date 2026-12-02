import { appConfig } from "@/lib/config";
import { normalizeEvidenceText, quoteAppearsInStudentMessages } from "@/lib/text-normalization";
import type { Criterion, Simulation } from "@/lib/types";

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

function missingAnchor(anchors: string[] | undefined, studentMessages: string[]) {
  if (!anchors?.length) {
    return null;
  }
  const messages = studentMessages.map(normalizeEvidenceText);
  const missing = anchors.find((anchor) => {
    const normalizedAnchor = normalizeEvidenceText(anchor);
    return normalizedAnchor.length > 0 && !messages.some((message) => message.includes(normalizedAnchor));
  });
  return missing ?? null;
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

  const criteriaById = new Map<string, Criterion>(simulation.criteria.map((criterion) => [criterion.id, criterion]));
  const scores = grade.scores.map((score): CheckedCriterionScore => {
    const quoteFound = score.score > 0 && quoteAppearsInStudentMessages(score.quote, studentMessages);
    if (score.score > 0 && !quoteFound) {
      return {
        ...score,
        quoteFound,
        verifiedScore: 0,
        note: "балл обнулён: цитата не найдена"
      };
    }
    const anchorMissing = score.score === 2 ? missingAnchor(criteriaById.get(score.criterionId)?.score2Anchors, studentMessages) : null;
    return {
      ...score,
      quoteFound,
      verifiedScore: anchorMissing ? 1 : score.score,
      note: anchorMissing ? `2 не засчитано: в диалоге нет «${anchorMissing}»` : undefined
    };
  });

  // Один и тот же флаг может прийти от модели дважды с разными цитатами.
  // Штраф должен считаться по уникальному flagId, иначе −2 превращается в −4.
  const flagsById = new Map<string, ModelRedFlag[]>();
  for (const flag of grade.redFlags) {
    flagsById.set(flag.flagId, [...(flagsById.get(flag.flagId) ?? []), flag]);
  }
  const redFlags = [...flagsById.values()].map((sameFlag): CheckedRedFlag => {
    const definition = simulation.redFlags.find((flag) => flag.id === sameFlag[0]?.flagId);
    const anchorMissing = missingAnchor(definition?.anchors, studentMessages);
    const checked = sameFlag.map((flag) => ({
      ...flag,
      confirmed: !anchorMissing && quoteAppearsInStudentMessages(flag.quote, studentMessages)
    }));
    const confirmedFlag = checked.find((flag) => flag.confirmed) ?? checked[0];
    return confirmedFlag;
  });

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
