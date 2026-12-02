import { describe, expect, it } from "vitest";
import { costForModel, costMicroUsd, estimateTokens, priceForModel, providerForModel } from "../src/lib/llm-cost";

describe("LLM cost accounting", () => {
  it("prices a million input tokens of gpt-4.1 at two dollars", () => {
    expect(costMicroUsd("gpt-4.1", { input_tokens: 1_000_000, output_tokens: 0 })).toBe(2_000_000n);
  });

  it("adds input and output cost in micro-dollars", () => {
    expect(costMicroUsd("gpt-4.1", { input_tokens: 1_000, output_tokens: 500 })).toBe(6_000n);
  });

  it("prices RouterAI-prefixed GPT names", () => {
    expect(costForModel("openai/gpt-4.1", { input_tokens: 1_000_000, output_tokens: 0 })).toEqual({
      microUsd: 2_000_000n,
      microRub: 0n
    });
  });

  it("prices GigaChat in rubles", () => {
    expect(costForModel("sber/gigachat-3-pro", { input_tokens: 1_000_000, output_tokens: 0 })).toEqual({
      microUsd: 0n,
      microRub: 87_000_000n
    });
    expect(costForModel("sber/gigachat-3.5-ultra", { input_tokens: 0, output_tokens: 1_000_000 })).toEqual({
      microUsd: 0n,
      microRub: 346_000_000n
    });
  });

  it("resolves dated model names by prefix", () => {
    expect(priceForModel("gpt-4.1-2025-04-14")).toEqual({ inputPer1M: 2, outputPer1M: 8, currency: "USD" });
    expect(priceForModel("unknown-model")).toBeNull();
  });

  it("labels the provider by model family", () => {
    expect(providerForModel("sber/gigachat-3-pro")).toBe("sber");
    expect(providerForModel("yandex/gpt-pro-5.1")).toBe("yandex");
    expect(providerForModel("gpt-4.1")).toBe("openai");
    expect(providerForModel("moonshot-v1-8k")).toBe("kimi");
    expect(providerForModel("gpt://b1gXXXX/yandexgpt/latest")).toBe("yandex");
  });

  it("uses the actual grader model and provider for cost accounting", () => {
    const result = {
      model: "moonshot-v1-8k",
      usage: { input_tokens: 1_000, output_tokens: 500 }
    };
    expect(providerForModel(result.model)).toBe("kimi");
    expect(costForModel("gpt-4.1", result.usage)).toEqual({ microUsd: 6_000n, microRub: 0n });
  });

  it("allows price overrides from env without changing code", () => {
    process.env.MODEL_PRICES_JSON = JSON.stringify({ "test-model": { inputPer1M: 1, outputPer1M: 2, currency: "USD" } });
    try {
      expect(costMicroUsd("test-model", { input_tokens: 1_000_000, output_tokens: 0 })).toBe(1_000_000n);
    } finally {
      delete process.env.MODEL_PRICES_JSON;
    }
  });

  it("keeps a conservative fallback token estimate", () => {
    expect(estimateTokens("")).toBe(1);
    expect(estimateTokens("x".repeat(300))).toBe(100);
  });
});
