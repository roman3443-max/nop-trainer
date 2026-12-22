import { describe, expect, it } from "vitest";
import { appConfig } from "../src/lib/config";
import { utcWindowStart } from "../src/lib/rate-window";

describe("rate-limit windows", () => {
  it("rounds daily and hourly counters in UTC", () => {
    const now = new Date("2026-10-28T13:42:59.123Z");
    expect(utcWindowStart("day", now).toISOString()).toBe("2026-10-28T00:00:00.000Z");
    expect(utcWindowStart("hour", now).toISOString()).toBe("2026-10-28T13:00:00.000Z");
  });

  it("keeps the approved attempt and message limits unchanged", () => {
    expect(appConfig.maxAttemptsPerDay).toBe(15);
    expect(appConfig.maxMessagesPerDay).toBe(400);
    expect(appConfig.maxGradesPerHour).toBe(5);
    expect(appConfig.maxStudentMessagesPerAttempt).toBe(40);
    expect(appConfig.maxStudentMessageChars).toBe(2000);
    expect(appConfig.minStudentMessagesForGrading).toBe(6);
  });
});
