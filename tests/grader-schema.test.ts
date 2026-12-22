import { describe, expect, it } from "vitest";
import { buildGraderSchema, describeGraderSchema } from "../src/lib/grader-schema";
import { parseGraderResponse } from "../src/lib/grader-diagnostics";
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
      keyPrompt: "", keyReply: "",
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
      recommendationNote: "note"
    });
    expect(parsed.scores).toHaveLength(6);
    expect(parsed).not.toHaveProperty("provider");
    expect(parsed).not.toHaveProperty("model");
    expect(parsed).not.toHaveProperty("usage");
  });

  it("ignores reserved provider metadata at the boundary but rejects other unknown fields", () => {
    const content = {
      keyPrompt: "", keyReply: "",
      scores: simulation.criteria.map((criterion) => ({ criterionId: criterion.id, score: 2, quote: "q", comment: "c" })),
      redFlags: [], strengths: [], growth: [],
      rewrittenLine: { original: "old", improved: "new" },
      hiddenFactors: { revealed: [], missed: [] },
      recommendationNote: "note"
    };
    const withMetadata = parseGraderResponse(JSON.stringify({ ...content, provider: "openai", model: "gpt-4.1", usage: { input_tokens: 1 } }), buildGraderSchema(simulation));
    expect(withMetadata.ok).toBe(true);
    const withUnknown = parseGraderResponse(JSON.stringify({ ...content, unknownField: true }), buildGraderSchema(simulation));
    expect(withUnknown).toMatchObject({ ok: false, code: "schema_validation_failed" });
  });
});
