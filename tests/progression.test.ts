import { describe, expect, it } from "vitest";
import { bestScoreForLevel, canStartLevel, getLevelStates, levelLockReason, type AttemptProgress } from "../src/lib/progression";

const attempts: AttemptProgress[] = [
  { simulationId: "c1", level: 1, finalScore: 9, status: "graded" },
  { simulationId: "c1", level: 1, finalScore: 10, status: "graded", keyActionDone: true },
  { simulationId: "c1", level: 2, finalScore: 8, status: "graded" },
  { simulationId: "c2", level: 1, finalScore: 12, status: "active" }
];

describe("level progression", () => {
  it("opens level 1 always and level 2 after 10 of 12 and the key action on level 1", () => {
    expect(canStartLevel([], "c1", 1)).toBe(true);
    expect(canStartLevel([{ simulationId: "c1", level: 1, finalScore: 9, status: "graded" }], "c1", 2)).toBe(false);
    expect(canStartLevel(attempts, "c1", 2)).toBe(true);
  });

  it("opens level 3 only after 10 of 12 and the key action on level 2", () => {
    expect(canStartLevel(attempts, "c1", 3)).toBe(false);
    expect(canStartLevel([...attempts, { simulationId: "c1", level: 2, finalScore: 10, status: "graded", keyActionDone: true }], "c1", 3)).toBe(true);
  });

  it("ignores non-graded attempts and reports lock reasons", () => {
    expect(bestScoreForLevel(attempts, "c2", 1)).toBe(-1);
    expect(levelLockReason(3)).toContain("уровне 2");
  });

  it("builds display states from the same rules used by the API", () => {
    expect(getLevelStates(attempts, "c1")).toEqual([
      { level: 1, unlocked: true, bestScore: 10, scoreMissing: false, keyActionMissing: false, sameAttemptMissing: false, lockReason: null },
      { level: 2, unlocked: true, bestScore: 8, scoreMissing: false, keyActionMissing: false, sameAttemptMissing: false, lockReason: null },
      {
        level: 3,
        unlocked: false,
        bestScore: null,
        scoreMissing: true,
        keyActionMissing: true,
        sameAttemptMissing: false,
        lockReason: "Для перехода нужны минимум 10 из 12 баллов и 2 из 2 за ключевое действие на предыдущем уровне (уровне 2)."
      }
    ]);
  });

  it("does not unlock the next level without the key action", () => {
    const noAction: AttemptProgress[] = [{ simulationId: "c2", level: 1, finalScore: 10, status: "graded", keyActionDone: false }];
    const withAction: AttemptProgress[] = [{ simulationId: "c2", level: 1, finalScore: 10, status: "graded", keyActionDone: true }];
    expect(canStartLevel(noAction, "c2", 2)).toBe(false);
    expect(getLevelStates(noAction, "c2")[1]).toMatchObject({ unlocked: false, keyActionMissing: true, scoreMissing: false });
    expect(canStartLevel(withAction, "c2", 2)).toBe(true);
  });

  it("explains the c4-1 counterexample as missing practice", () => {
    const attempts: AttemptProgress[] = [{ simulationId: "c4-1", level: 1, finalScore: 10, status: "graded", keyActionDone: false }];
    expect(getLevelStates(attempts, "c4-1")[1].lockReason).toContain("Не было отработки навыка");
  });

  it("keeps 9/12 on the current level and never offers level 4", () => {
    expect(canStartLevel([{ simulationId: "c2", level: 1, finalScore: 9, status: "graded", keyActionDone: true }], "c2", 2)).toBe(false);
    expect(canStartLevel([{ simulationId: "c2", level: 3, finalScore: 12, status: "graded", keyActionDone: true }], "c2", 4)).toBe(false);
  });

  it.each([
    [9, 2, false],
    [10, 0, false],
    [10, 1, false],
    [10, 2, true],
    [11, 1, false],
    [11, 2, true],
    [12, 2, true]
  ])("score %i with key action %i is %s", (score, keyAction, expected) => {
    const attempt: AttemptProgress = { simulationId: "c2", level: 1, finalScore: score, status: "graded", keyActionDone: keyAction === 2 };
    expect(canStartLevel([attempt], "c2", 2)).toBe(expected);
  });

  it("blocks 10/12 with key action when criticalViolation is confirmed", () => {
    const attempt: AttemptProgress = { simulationId: "c5-1", level: 1, finalScore: 10, status: "graded", keyActionDone: true, criticalViolation: true, gradingStatus: "verified" };
    expect(canStartLevel([attempt], "c5-1", 2)).toBe(false);
    expect(getLevelStates([attempt], "c5-1")[1]).toMatchObject({ unlocked: false, criticalViolation: true });
  });

  it("keeps the level closed while grading needs manual review", () => {
    const attempt: AttemptProgress = { simulationId: "c5-1", level: 1, finalScore: 12, status: "graded", keyActionDone: true, gradingStatus: "review" };
    expect(canStartLevel([attempt], "c5-1", 2)).toBe(false);
    expect(getLevelStates([attempt], "c5-1")[1]).toMatchObject({ unlocked: false, reviewRequired: true });
  });

  it("closes the level without key-action data and for non-graded attempts", () => {
    expect(canStartLevel([{ simulationId: "c2", level: 1, finalScore: 12, status: "graded" }], "c2", 2)).toBe(false);
    expect(canStartLevel([{ simulationId: "c2", level: 1, finalScore: 12, status: "active", keyActionDone: true }], "c2", 2)).toBe(false);
    expect(canStartLevel([{ simulationId: "c2", level: 1, finalScore: 12, status: "grading_failed", keyActionDone: true }], "c2", 2)).toBe(false);
  });

  it("does not combine results from different attempts", () => {
    const attempts: AttemptProgress[] = [
      { simulationId: "c2", level: 1, finalScore: 10, status: "graded", keyActionDone: false },
      { simulationId: "c2", level: 1, finalScore: 9, status: "graded", keyActionDone: true }
    ];
    expect(canStartLevel(attempts, "c2", 2)).toBe(false);
    expect(getLevelStates(attempts, "c2")[1].sameAttemptMissing).toBe(true);
  });

  it("requires both conditions in one attempt for all nine scenarios on levels 1 → 2 and 2 → 3", () => {
    for (const simulationId of ["c0", "c1", "c2", "c2-2", "c3", "c4-1", "c4-2", "c5-1", "c5-2"]) {
      for (const level of [1, 2]) {
        expect(canStartLevel([{ simulationId, level, finalScore: 10, status: "graded", keyActionDone: false }], simulationId, level + 1)).toBe(false);
        expect(canStartLevel([{ simulationId, level, finalScore: 10, status: "graded", keyActionDone: true }], simulationId, level + 1)).toBe(true);
      }
    }
  });
});
