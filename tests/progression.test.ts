import { describe, expect, it } from "vitest";
import { bestScoreForLevel, canStartLevel, getLevelStates, levelLockReason, type AttemptProgress } from "../src/lib/progression";

const attempts: AttemptProgress[] = [
  { simulationId: "c1", level: 1, finalScore: 9, status: "graded" },
  { simulationId: "c1", level: 1, finalScore: 10, status: "graded" },
  { simulationId: "c1", level: 2, finalScore: 8, status: "graded" },
  { simulationId: "c2", level: 1, finalScore: 12, status: "active" }
];

describe("level progression", () => {
  it("opens level 1 always and level 2 after 10+ on level 1", () => {
    expect(canStartLevel([], "c1", 1)).toBe(true);
    expect(canStartLevel([{ simulationId: "c1", level: 1, finalScore: 9, status: "graded" }], "c1", 2)).toBe(false);
    expect(canStartLevel(attempts, "c1", 2)).toBe(true);
  });

  it("opens level 3 only after 10+ on level 2", () => {
    expect(canStartLevel(attempts, "c1", 3)).toBe(false);
    expect(canStartLevel([...attempts, { simulationId: "c1", level: 2, finalScore: 10, status: "graded" }], "c1", 3)).toBe(true);
  });

  it("ignores non-graded attempts and reports lock reasons", () => {
    expect(bestScoreForLevel(attempts, "c2", 1)).toBe(-1);
    expect(levelLockReason(3)).toContain("уровне 2");
  });

  it("builds display states from the same rules used by the API", () => {
    expect(getLevelStates(attempts, "c1")).toEqual([
      { level: 1, unlocked: true, bestScore: 10, lockReason: null },
      { level: 2, unlocked: true, bestScore: 8, lockReason: null },
      { level: 3, unlocked: false, bestScore: null, lockReason: "Наберите 10+ на уровне 2, чтобы открыть уровень 3." }
    ]);
  });
});
