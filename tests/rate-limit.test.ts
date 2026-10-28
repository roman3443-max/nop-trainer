import { describe, expect, it } from "vitest";
import { utcWindowStart } from "../src/lib/rate-window";

describe("rate-limit windows", () => {
  it("rounds daily and hourly counters in UTC", () => {
    const now = new Date("2026-10-28T13:42:59.123Z");
    expect(utcWindowStart("day", now).toISOString()).toBe("2026-10-28T00:00:00.000Z");
    expect(utcWindowStart("hour", now).toISOString()).toBe("2026-10-28T13:00:00.000Z");
  });
});
