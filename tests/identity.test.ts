import { describe, expect, it } from "vitest";
import {
  getStudentIdentityMode,
  isValidPin,
  loginLabelForMode,
  normalizeDisplayName,
  normalizeStudentName,
  parseCourseAccessCodes,
  resolveGroupByAccessCode
} from "../src/lib/identity";

describe("student identity helpers", () => {
  it("normalizes display and lookup names consistently", () => {
    expect(normalizeDisplayName("  Иван   Ёлкин  ")).toBe("Иван Ёлкин");
    expect(normalizeStudentName("  Иван   Ёлкин  ")).toBe("иван елкин");
  });

  it("parses course access codes and resolves the group by code", () => {
    const codes = parseCourseAccessCodes("alpha:1111, beta : 2222, broken");
    expect(codes).toEqual([
      { group: "alpha", code: "1111" },
      { group: "beta", code: "2222" }
    ]);
    expect(resolveGroupByAccessCode("2222", codes)).toBe("beta");
    expect(resolveGroupByAccessCode("3333", codes)).toBeNull();
  });

  it("uses fullname mode by default and nickname mode only when requested", () => {
    expect(getStudentIdentityMode(undefined)).toBe("fullname");
    expect(getStudentIdentityMode("fullname")).toBe("fullname");
    expect(getStudentIdentityMode("nickname")).toBe("nickname");
    expect(loginLabelForMode("nickname")).toBe("Ник");
  });

  it("accepts only four digit pins", () => {
    expect(isValidPin("1234")).toBe(true);
    expect(isValidPin("12345")).toBe(false);
    expect(isValidPin("12a4")).toBe(false);
  });
});
