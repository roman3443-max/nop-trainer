import { describe, expect, it } from "vitest";
import { checkAndScoreGrade, validateCriterionSet, type ModelGrade } from "../src/lib/grading";
import { quoteAppearsInStudentMessages } from "../src/lib/text-normalization";
import type { Simulation } from "../src/lib/types";

const simulation = {
  id: "demo",
  sourceId: "С0",
  title: "Demo",
  lessons: "0.1",
  goal: "Goal",
  briefing: "Briefing",
  firstLine: "First",
  speakers: ["Персонаж"],
  rolePrompt: "Role {{1 / 2 / 3}}",
  graderRubric: "Rubric",
  todos: [],
  criteria: Array.from({ length: 6 }, (_, index) => ({
    id: `c${index + 1}` as const,
    title: `Criterion ${index + 1}`,
    text: `Criterion ${index + 1}`,
    score0: "0",
    score1: "1",
    score2: "2"
  })),
  redFlags: [{ id: "f1" as const, text: "Flag" }]
} satisfies Simulation;

function grade(overrides: Partial<ModelGrade> = {}): ModelGrade {
  return {
    scores: simulation.criteria.map((criterion) => ({
      criterionId: criterion.id,
      score: 2,
      quote: "Уточню факты по клиенту",
      comment: "ok"
    })),
    redFlags: [],
    strengths: [],
    growth: [],
    rewrittenLine: { original: "old", improved: "new" },
    hiddenFactors: { revealed: [], missed: [] },
    recommendationNote: "note",
    ...overrides
  };
}

describe("quote normalization", () => {
  it("matches case, yo/e, quotes, dashes and ellipsis variants", () => {
    expect(quoteAppearsInStudentMessages("елочки - лапки...", ["Ёлочки — «лапки»… и дальше текст"])).toBe(true);
  });

  it("rejects empty and too short quotes", () => {
    expect(quoteAppearsInStudentMessages("", ["длинная реплика ученика"])).toBe(false);
    expect(quoteAppearsInStudentMessages("коротко", ["коротко, но реплика длинная"])).toBe(false);
  });
});

describe("grade checks", () => {
  it("zeros a positive criterion score when the quote is absent from student messages", () => {
    const checked = checkAndScoreGrade(simulation, grade(), ["Совсем другая реплика ученика"]);
    expect(checked.scores[0].verifiedScore).toBe(0);
    expect(checked.scores[0].note).toBe("балл обнулён: цитата не найдена");
    expect(checked.rawScore).toBe(0);
  });

  it("counts only red flags confirmed by a student quote", () => {
    const checked = checkAndScoreGrade(
      simulation,
      grade({
        redFlags: [
          { flagId: "f1", quote: "Давайте просто дадим скидку", why: "Без причины", lesson: "0.1" },
          { flagId: "f1", quote: "Этого не говорил ученик", why: "Нет цитаты", lesson: "0.1" }
        ]
      }),
      ["Уточню факты по клиенту", "Давайте просто дадим скидку"]
    );
    expect(checked.rawScore).toBe(12);
    expect(checked.penalty).toBe(2);
    expect(checked.finalScore).toBe(10);
    expect(checked.band).toBe("high");
  });

  it("does not let penalties reduce the final score below zero", () => {
    const checked = checkAndScoreGrade(
      simulation,
      grade({
        scores: simulation.criteria.map((criterion) => ({ criterionId: criterion.id, score: 0, quote: "", comment: "no" })),
        redFlags: [{ flagId: "f1", quote: "Давайте просто дадим скидку", why: "Без причины", lesson: "0.1" }]
      }),
      ["Давайте просто дадим скидку"]
    );
    expect(checked.finalScore).toBe(0);
    expect(checked.recommendation).toBe("level_1");
  });

  it("rejects grader responses with missing, extra or duplicate criteria", () => {
    expect(() => validateCriterionSet(simulation, grade().scores.slice(0, 5))).toThrow(/missing=c6/);
    expect(() =>
      validateCriterionSet(simulation, [...grade().scores, { criterionId: "c7", score: 2, quote: "quote", comment: "extra" }])
    ).toThrow(/extra=c7/);
    expect(() =>
      validateCriterionSet(simulation, [...grade().scores.slice(0, 5), { criterionId: "c1", score: 2, quote: "quote", comment: "dupe" }])
    ).toThrow(/missing=c6/);
  });
});
