import { describe, expect, it } from "vitest";
import { buildGraderSchema, describeGraderSchema } from "../src/lib/grader-schema";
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

describe("grader schema", () => {
  it("describes every criterion and flag id for json_object providers", () => {
    const description = describeGraderSchema(simulation);
    expect(description).toContain("c1");
    expect(description).toContain("c6");
    expect(description).toContain("f1");
    expect(description).toContain("ровно 6");
    expect(description).toContain("hiddenFactors");
  });

  it("accepts a complete grader response", () => {
    const parsed = buildGraderSchema(simulation).parse({
      scores: simulation.criteria.map((criterion) => ({
        criterionId: criterion.id,
        score: 2,
        quote: "цитата из реплики",
        comment: "ok"
      })),
      redFlags: [],
      strengths: [],
      growth: [],
      rewrittenLine: { original: "old", improved: "new" },
      hiddenFactors: { revealed: [], missed: [] },
      recommendationNote: "note",
      provider: "openai",
      model: "gpt-4.1-2025-04-14",
      usage: { input_tokens: 100, output_tokens: 50, total_tokens: 150 }
    });
    expect(parsed.scores).toHaveLength(6);
    expect(parsed.provider).toBe("openai");
    expect(parsed.model).toBe("gpt-4.1-2025-04-14");
  });

  it("rejects an invalid optional provider", () => {
    expect(() =>
      buildGraderSchema(simulation).parse({
        scores: simulation.criteria.map((criterion) => ({ criterionId: criterion.id, score: 2, quote: "q", comment: "c" })),
        redFlags: [],
        strengths: [],
        growth: [],
        rewrittenLine: { original: "old", improved: "new" },
        hiddenFactors: { revealed: [], missed: [] },
        recommendationNote: "note",
        provider: "unknown"
      })
    ).toThrow();
  });
});
