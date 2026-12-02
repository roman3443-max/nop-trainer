import { describe, expect, it } from "vitest";
import { planAttemptStart } from "../src/lib/attempt-plan";

const base = {
  hasActive: true,
  forceNew: false,
  activePromptVersion: "v1",
  currentPromptVersion: "v1",
  studentMessageCount: 0
};

describe("attempt start plan", () => {
  it("resumes an active attempt with the same prompt version", () => {
    expect(planAttemptStart(base)).toBe("resume");
    expect(planAttemptStart({ ...base, studentMessageCount: 8 })).toBe("resume");
  });

  it("refreshes a stale attempt without student replies", () => {
    expect(planAttemptStart({ ...base, currentPromptVersion: "v2" })).toBe("refresh");
  });

  it("starts a new attempt when stale content already has replies", () => {
    expect(planAttemptStart({ ...base, currentPromptVersion: "v2", studentMessageCount: 1 })).toBe("new");
  });

  it("starts a new attempt for forceNew or no active attempt", () => {
    expect(planAttemptStart({ ...base, forceNew: true })).toBe("new");
    expect(planAttemptStart({ ...base, hasActive: false })).toBe("new");
  });
});
