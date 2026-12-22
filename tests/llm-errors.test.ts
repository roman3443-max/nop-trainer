import { describe, expect, it } from "vitest";
import { getLlmErrorCode, getLlmUserMessage } from "../src/lib/llm-errors";

function errorWith(status: number, message = "") {
  return Object.assign(new Error(message), { status });
}

describe("LLM provider errors", () => {
  it("returns Russian messages for auth, rate-limit and upstream failures", () => {
    for (const status of [401, 403, 429, 500, 502, 503]) {
      const message = getLlmUserMessage(errorWith(status), "fallback");
      expect(message).toMatch(/[А-Яа-яЁё]/);
      expect(message).not.toBe("fallback");
    }
  });

  it("does not leak API keys or provider payloads", () => {
    const message = getLlmUserMessage(errorWith(401, "sk-secret-key wrong bearer"), "fallback");
    expect(message).not.toContain("sk-secret-key");
    expect(message).not.toContain("bearer");
  });

  it("records status and timeout codes without exposing them to the user", () => {
    expect(getLlmErrorCode(errorWith(429), "role_start_failed")).toBe("role_start_failed_http_429");
    expect(getLlmErrorCode(new Error("request timed out"), "grading_failed")).toBe("grading_failed_timeout");
    expect(getLlmUserMessage(errorWith(429), "fallback")).not.toContain("429");
  });

  it("keeps the generic fallback for unknown errors", () => {
    expect(getLlmUserMessage(new Error("unknown"), "Диалог сохранён.")).toBe("Диалог сохранён.");
  });
});
