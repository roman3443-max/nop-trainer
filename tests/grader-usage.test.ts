import { describe, expect, it } from "vitest";
import { effectiveUsageFor } from "../src/lib/llm-cost";

describe("effective usage", () => {
  it("uses provider usage when it exists", () => {
    const result = effectiveUsageFor({ input_tokens: 100, output_tokens: 20, total_tokens: 120 }, "i", "p", "o");
    expect(result.usageSource).toBe("provider");
    expect(result.usage).toEqual({ input_tokens: 100, output_tokens: 20, total_tokens: 120 });
  });

  it("falls back to an estimate when usage is missing", () => {
    const result = effectiveUsageFor(null, "123", "456", "123456");
    expect(result.usageSource).toBe("estimated");
    expect(result.usage.total_tokens).toBe(result.usage.input_tokens! + result.usage.output_tokens!);
    expect(result.usage.input_tokens).toBe(3);
    expect(result.usage.output_tokens).toBe(2);
  });
});
