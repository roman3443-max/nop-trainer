import { describe, expect, it } from "vitest";
import { resolveClientIp } from "../src/lib/client-ip";

function headers(values: Record<string, string>) {
  return {
    get(name: string) {
      return values[name.toLowerCase()] ?? null;
    }
  };
}

describe("client IP resolution", () => {
  it("uses the last X-Forwarded-For value behind a trusted proxy", () => {
    expect(resolveClientIp(headers({ "x-forwarded-for": " 10.0.0.1, 203.0.113.7 " }), true)).toBe("203.0.113.7");
  });

  it("ignores X-Forwarded-For when the proxy is not trusted", () => {
    expect(resolveClientIp(headers({ "x-forwarded-for": "203.0.113.7", "x-real-ip": "198.51.100.2" }), false)).toBe("198.51.100.2");
  });

  it("returns unknown when no IP headers are present", () => {
    expect(resolveClientIp(headers({}), true)).toBe("unknown");
    expect(resolveClientIp(headers({}), false)).toBe("unknown");
  });
});
