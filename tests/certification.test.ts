import { describe, expect, it } from "vitest";
import { certificationCooldownUntil, isCertificationPass, type CertificationAttempt } from "../src/lib/certification";

const now = new Date("2026-01-10T12:00:00.000Z");

function attempt(overrides: Partial<CertificationAttempt> = {}): CertificationAttempt {
  return {
    simulationId: "c1",
    level: 3,
    status: "graded",
    rawScore: 6,
    penalty: 0,
    gradedAt: new Date("2026-01-09T12:00:00.000Z"),
    ...overrides
  };
}

describe("certification pass gates", () => {
  it("blocks a critical violation even with a qualifying raw score", () => {
    expect(isCertificationPass(attempt({ rawScore: 9, criticalViolation: true }))).toBe(false);
  });

  it("blocks a review attempt until it is verified", () => {
    expect(isCertificationPass(attempt({ rawScore: 9, gradingStatus: "review" }))).toBe(false);
    expect(isCertificationPass(attempt({ rawScore: 9, gradingStatus: "verified" }))).toBe(true);
  });

  it("keeps historical records without new fields compatible", () => {
    expect(isCertificationPass(attempt({ rawScore: 9 }))).toBe(true);
  });
});

describe("certification cooldown", () => {
  it("applies after a graded certification failure", () => {
    expect(certificationCooldownUntil([attempt()], "c1", now)?.toISOString()).toBe("2026-01-12T12:00:00.000Z");
  });

  it("does not apply after a successful certification", () => {
    expect(certificationCooldownUntil([attempt({ rawScore: 9 })], "c1", now)).toBeNull();
  });

  it("ignores a closed attempt with fewer than six student messages", () => {
    expect(
      certificationCooldownUntil(
        [attempt({ status: "finished", rawScore: null, gradedAt: null, finishedAt: new Date("2026-01-09T12:00:00.000Z"), studentMessageCount: 5 })],
        "c1",
        now
      )
    ).toBeNull();
  });

  it("applies to a closed attempt with at least six student messages", () => {
    expect(
      certificationCooldownUntil(
        [attempt({ status: "abandoned", rawScore: null, gradedAt: null, finishedAt: new Date("2026-01-09T12:00:00.000Z"), studentMessageCount: 6 })],
        "c1",
        now
      )?.toISOString()
    ).toBe("2026-01-12T12:00:00.000Z");
  });

  it("expires after the cooldown period", () => {
    expect(certificationCooldownUntil([attempt({ gradedAt: new Date("2026-01-01T12:00:00.000Z") })], "c1", now)).toBeNull();
  });

  it("does not apply to non-certification simulations or lower levels", () => {
    expect(certificationCooldownUntil([attempt({ simulationId: "c2" })], "c2", now)).toBeNull();
    expect(certificationCooldownUntil([attempt({ level: 2 })], "c1", now)).toBeNull();
  });
});
