import { describe, expect, it } from "vitest";
import { earnedBadgeIds } from "../src/lib/achievements";
import { certificationCooldownUntil, certificationSlots } from "../src/lib/certification";

const graded = (simulationId: string, level: number, score: number, rawScore = score, penalty = 0) => ({
  simulationId, level, status: "graded", finalScore: score, rawScore, penalty, gradedAt: new Date("2026-10-20T10:00:00Z")
});

describe("achievements and certification", () => {
  it("calculates slots from the strongest qualifying level-three attempts", () => {
    const slots = certificationSlots([graded("c1", 3, 9), graded("c4-1", 3, 9), graded("c5-2", 3, 12)]);
    expect(slots.every((slot) => slot.complete)).toBe(true);
  });

  it("does not accept a score with a confirmed-flag penalty and applies the cooldown", () => {
    const failed = { ...graded("c1", 3, 7, 9, 2), gradedAt: new Date("2026-10-27T10:00:00Z") };
    expect(certificationSlots([failed])[0].complete).toBe(false);
    expect(certificationCooldownUntil([failed], "c1", new Date("2026-10-28T10:00:00Z"))?.toISOString()).toBe("2026-10-30T10:00:00.000Z");
  });

  it("awards badges from persisted, graded outcomes", () => {
    const earned = earnedBadgeIds([graded("c0", 1, 7), graded("c0", 1, 12), graded("c1", 2, 10)]);
    expect([...earned]).toEqual(expect.arrayContaining(["first-dialog", "module-0", "clean-12", "persistence"]));
  });
});
