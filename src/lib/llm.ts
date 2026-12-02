import "server-only";

import OpenAI from "openai";

export type LlmProvider = "openai" | "kimi";

let openAiClient: OpenAI | undefined;
let kimiClient: OpenAI | undefined;
const provider = process.env.LLM_PROVIDER === "kimi" ? "kimi" : "openai";

export const llmConfig = {
  provider: provider as LlmProvider,
  roleModel: process.env.ROLE_MODEL || (provider === "kimi" ? "kimi-k2.5" : "gpt-4.1"),
  graderModel: process.env.GRADER_MODEL || (provider === "kimi" ? "kimi-k2.5" : "gpt-4.1")
};

export function getOpenAIClient() {
  if (!openAiClient) {
    openAiClient = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
      baseURL: process.env.OPENAI_BASE_URL || undefined
    });
  }
  return openAiClient;
}

export function getKimiClient() {
  if (!kimiClient) {
    kimiClient = new OpenAI({
      apiKey: process.env.KIMI_API_KEY,
      baseURL: process.env.KIMI_BASE_URL || "https://api.moonshot.ai/v1"
    });
  }
  return kimiClient;
}

export function hasLlmKey() {
  return llmConfig.provider === "kimi" ? Boolean(process.env.KIMI_API_KEY?.trim()) : Boolean(process.env.OPENAI_API_KEY?.trim());
}

export function getMissingLlmKeyMessage() {
  return llmConfig.provider === "kimi"
    ? "KIMI_API_KEY не задан в .env. Добавьте ключ Kimi и перезапустите сервер."
    : "OPENAI_API_KEY не задан в .env. Добавьте ключ и перезапустите сервер.";
}

export function getLlmErrorCode(error: unknown, fallback: string) {
  if (!(error instanceof Error)) {
    return fallback;
  }
  const details = error as Error & { code?: string; status?: number; type?: string };
  const message = error.message.toLowerCase();
  if (details.status) {
    return `${fallback}_http_${details.status}`;
  }
  if (details.code) {
    return `${fallback}_${details.code}`;
  }
  if (details.type) {
    return `${fallback}_${details.type}`;
  }
  if (message.includes("connection")) {
    return `${fallback}_connection_error`;
  }
  if (message.includes("timeout") || message.includes("timed out")) {
    return `${fallback}_timeout`;
  }
  return fallback;
}

export function getLlmUserMessage(error: unknown, fallback: string) {
  const details = error as { code?: string; message?: string } | null;
  const text = `${details?.code ?? ""} ${details?.message ?? ""}`.toLowerCase();
  if (text.includes("unsupported_country_region_territory") || text.includes("country, region, or territory not supported")) {
    return "OpenAI не принимает запросы с текущего региона сервера. Локально повтор не поможет: используйте развёрнутую версию с сервером в поддерживаемом регионе.";
  }
  if (text.includes("expired_secret_key") || text.includes("api key has expired") || text.includes("expired api key")) {
    return llmConfig.provider === "kimi"
      ? "Срок действия ключа Kimi истёк. Создайте новый ключ, обновите KIMI_API_KEY в .env и перезапустите сервер."
      : "Срок действия ключа LLM истёк. Создайте новый ключ, обновите OPENAI_API_KEY в .env и перезапустите сервер.";
  }
  if (text.includes("incorrect api key") || text.includes("invalid_api_key")) {
    return llmConfig.provider === "kimi"
      ? "Ключ Kimi недействителен или отозван. Проверьте KIMI_API_KEY на сервере."
      : "Ключ OpenAI недействителен или отозван. Проверьте OPENAI_API_KEY на сервере.";
  }
  if (text.includes("exceeded_current_quota_error") || text.includes("insufficient balance")) {
    return llmConfig.provider === "kimi"
      ? "На API-балансе Kimi недостаточно средств. Пополните баланс в Kimi Open Platform и повторите попытку."
      : "Для OpenAI API исчерпан доступный баланс или лимит расходов. Проверьте биллинг аккаунта.";
  }
  return fallback;
}

export type LlmUsage = { input_tokens?: number; output_tokens?: number; total_tokens?: number } | null;

function normalizeUsage(usage: { input_tokens?: number; output_tokens?: number; total_tokens?: number; prompt_tokens?: number; completion_tokens?: number } | null | undefined): LlmUsage {
  if (!usage) return null;
  return {
    input_tokens: usage.input_tokens ?? usage.prompt_tokens,
    output_tokens: usage.output_tokens ?? usage.completion_tokens,
    total_tokens: usage.total_tokens
  };
}
export type RoleStreamEvent = { type: "delta"; delta: string } | { type: "completed"; usage: LlmUsage };

export async function createRoleStream(input: { instructions: string; prompt: string; maxOutputTokens: number }): Promise<AsyncIterable<RoleStreamEvent>> {
  if (llmConfig.provider === "openai") {
    const stream = await getOpenAIClient().responses.create(
      { model: llmConfig.roleModel, instructions: input.instructions, input: input.prompt, max_output_tokens: input.maxOutputTokens, stream: true },
      { timeout: 45_000 }
    );
    return (async function* () {
      for await (const event of stream) {
        if (event.type === "response.output_text.delta") yield { type: "delta" as const, delta: event.delta };
        if (event.type === "response.completed") yield { type: "completed" as const, usage: normalizeUsage(event.response.usage) };
        if (event.type === "response.failed" || event.type === "error") {
          throw new Error("role_stream_failed");
        }
      }
    })();
  }

  const stream = await getKimiClient().chat.completions.create(
    {
      model: llmConfig.roleModel,
      messages: [{ role: "system", content: input.instructions }, { role: "user", content: input.prompt }],
      max_tokens: input.maxOutputTokens,
      stream: true,
      stream_options: { include_usage: true }
    },
    { timeout: 45_000 }
  );
  return (async function* () {
    let usage: LlmUsage = null;
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content;
      if (delta) yield { type: "delta" as const, delta };
      if (chunk.usage) usage = normalizeUsage(chunk.usage);
    }
    yield { type: "completed" as const, usage };
  })();
}

export async function createKimiGraderResponse(input: { instructions: string; prompt: string; maxOutputTokens: number }) {
  const response = await getKimiClient().chat.completions.create(
    {
      model: llmConfig.graderModel,
      messages: [{ role: "system", content: input.instructions }, { role: "user", content: input.prompt }],
      max_tokens: input.maxOutputTokens,
      temperature: 0.2,
      response_format: { type: "json_object" }
    },
    { timeout: 25_000 }
  );
  return {
    outputText: response.choices[0]?.message.content,
    id: response.id,
    model: response.model,
    usage: normalizeUsage(response.usage)
  };
}
