export type CostCurrency = "USD" | "RUB";

export type ModelPrice = {
  inputPer1M: number;
  outputPer1M: number;
  currency: CostCurrency;
};

/**
 * Цены за 1M токенов. Значения можно переопределить через MODEL_PRICES_JSON,
 * чтобы не менять код при смене тарифа или провайдера.
 */
const defaultPrices: Record<string, ModelPrice> = {
  "gpt-4.1": { inputPer1M: 2, outputPer1M: 8, currency: "USD" },
  "gpt-4.1-mini": { inputPer1M: 0.4, outputPer1M: 1.6, currency: "USD" },
  "gpt-4o": { inputPer1M: 2.5, outputPer1M: 10, currency: "USD" },
  "gpt-4o-mini": { inputPer1M: 0.15, outputPer1M: 0.6, currency: "USD" },
  "openai/gpt-4.1": { inputPer1M: 2, outputPer1M: 8, currency: "USD" },
  "openai/gpt-4.1-mini": { inputPer1M: 0.4, outputPer1M: 1.6, currency: "USD" },
  "openai/gpt-4o": { inputPer1M: 2.5, outputPer1M: 10, currency: "USD" },
  "openai/gpt-4o-mini": { inputPer1M: 0.15, outputPer1M: 0.6, currency: "USD" },
  "kimi-k2.5": { inputPer1M: 0.6, outputPer1M: 2.5, currency: "USD" },
  "kimi-k3": { inputPer1M: 0.6, outputPer1M: 2.5, currency: "USD" },
  // Российские модели через RouterAI, цены в рублях за 1M токенов.
  "sber/gigachat-3-pro": { inputPer1M: 87, outputPer1M: 211, currency: "RUB" },
  "sber/gigachat-3.5-ultra": { inputPer1M: 115, outputPer1M: 346, currency: "RUB" },
  "yandex/gpt-pro-5.1": { inputPer1M: 1040, outputPer1M: 1040, currency: "RUB" },
  "yandex/aliceai-llm-flash": { inputPer1M: 130, outputPer1M: 260, currency: "RUB" },
  "yandex/gpt-lite-5": { inputPer1M: 260, outputPer1M: 260, currency: "RUB" }
};

function parsePriceOverrides(): Record<string, ModelPrice> {
  const raw = process.env.MODEL_PRICES_JSON;
  if (!raw) {
    return {};
  }
  try {
    const parsed = JSON.parse(raw) as Record<
      string,
      { inputPer1M?: unknown; outputPer1M?: unknown; currency?: unknown }
    >;
    const overrides: Record<string, ModelPrice> = {};
    for (const [model, price] of Object.entries(parsed)) {
      if (typeof price?.inputPer1M !== "number" || typeof price?.outputPer1M !== "number") {
        continue;
      }
      overrides[model] = {
        inputPer1M: price.inputPer1M,
        outputPer1M: price.outputPer1M,
        currency: price.currency === "RUB" ? "RUB" : "USD"
      };
    }
    return overrides;
  } catch {
    return {};
  }
}

export function providerForModel(model: string) {
  if (model.startsWith("sber/")) return "sber";
  if (model.startsWith("yandex/") || model.startsWith("gpt://")) return "yandex";
  if (model.startsWith("gpt") || model.startsWith("openai/")) return "openai";
  if (model.startsWith("kimi") || model.startsWith("moonshot-")) return "kimi";
  return null;
}

export function priceForModel(model: string): ModelPrice | null {
  const prices = { ...defaultPrices, ...parsePriceOverrides() };
  if (prices[model]) {
    return prices[model];
  }
  const prefix = Object.keys(prices)
    .sort((a, b) => b.length - a.length)
    .find((candidate) => model.startsWith(candidate));
  return prefix ? prices[prefix] : null;
}

/**
 * Грубая оценка нужна только для потоковых ответов провайдера, который
 * не вернул usage. Для точных цифр используется usage провайдера.
 */
export function estimateTokens(text: string) {
  return Math.max(1, Math.ceil(text.length / 3));
}

export function effectiveUsageFor(
  usage: { input_tokens?: number; output_tokens?: number; total_tokens?: number } | null | undefined,
  instructions: string,
  prompt: string,
  outputText: string
) {
  if (usage) {
    return { usage, usageSource: "provider" as const };
  }
  const input_tokens = estimateTokens(`${instructions}\n${prompt}`);
  const output_tokens = estimateTokens(outputText);
  return {
    usage: { input_tokens, output_tokens, total_tokens: input_tokens + output_tokens },
    usageSource: "estimated" as const
  };
}

export type ModelCost = {
  microUsd: bigint;
  microRub: bigint;
};

export function costForModel(
  model: string,
  usage: { input_tokens?: number; output_tokens?: number } | null | undefined
): ModelCost {
  const price = priceForModel(model);
  if (!price) {
    return { microUsd: 0n, microRub: 0n };
  }
  const inputTokens = usage?.input_tokens ?? 0;
  const outputTokens = usage?.output_tokens ?? 0;
  const amount = BigInt(Math.round(inputTokens * price.inputPer1M + outputTokens * price.outputPer1M));
  return price.currency === "RUB" ? { microUsd: 0n, microRub: amount } : { microUsd: amount, microRub: 0n };
}

export function costMicroUsd(
  model: string,
  usage: { input_tokens?: number; output_tokens?: number } | null | undefined
) {
  return costForModel(model, usage).microUsd;
}
