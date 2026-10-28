import { describe, expect, it } from "vitest";
import { toPublicGrade } from "../src/lib/grade-visibility";
import type { CheckedGrade } from "../src/lib/grading";

const grade = {
  scores: [],
  redFlags: [],
  strengths: [],
  growth: [],
  rewrittenLine: { original: "", improved: "" },
  hiddenFactors: { revealed: ["one"], missed: [{ factor: "two", question: "?" }] },
  recommendationNote: "",
  rawScore: 10,
  penalty: 0,
  finalScore: 10,
  band: "high",
  recommendation: "next_level"
} satisfies CheckedGrade;

describe("grade visibility", () => {
  it("keeps hidden factors for non-certification levels 1-2", () => {
    expect(toPublicGrade(grade, { level: 2, isCertification: false })).toHaveProperty("hiddenFactors");
  });

  it("removes hidden factors for level 3 and certification attempts", () => {
    expect(toPublicGrade(grade, { level: 3, isCertification: false })).not.toHaveProperty("hiddenFactors");
    expect(toPublicGrade(grade, { level: 1, isCertification: true })).not.toHaveProperty("hiddenFactors");
  });
});
