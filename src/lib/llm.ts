import "server-only";

import OpenAI from "openai";
import { zodTextFormat } from "openai/helpers/zod";
import type { ZodTypeAny } from "zod";
import { parseHeadersJson, resolveChatJsonMode, resolveProviderName, type LlmProviderName } from "@/lib/llm-env";

export type LlmProvider = LlmProviderName;

let openAiClient: OpenAI | undefined;
let kimiClient: OpenAI | undefined;
let chatClient: OpenAI | undefined;
const provider = resolveProviderName(process.env as { LLM_PROVIDER?: string });

export const llmConfig = {
  provider: provider as LlmProvider,
  roleModel: process.env.ROLE_MODEL || (provider === "openai" ? "gpt-4.1" : provider === "kimi" ? "kimi-k2.5" : ""),
  graderModel: process.env.GRADER_MODEL || (provider === "openai" ? "gpt-4.1" : provider === "kimi" ? "kimi-k2.5" : ""),
  chatJsonMode: resolveChatJsonMode(process.env.CHAT_JSON_MODE)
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

export function getChatClient() {
  if (!chatClient) {
    chatClient = new OpenAI({
      apiKey: process.env.CHAT_API_KEY,
      baseURL: process.env.CHAT_BASE_URL || undefined,
      defaultHeaders: parseHeadersJson(process.env.CHAT_DEFAULT_HEADERS_JSON)
    });
  }
  return chatClient;
}

export function hasLlmKey() {
  if (llmConfig.provider === "kimi") return Boolean(process.env.KIMI_API_KEY?.trim());
  if (llmConfig.provider === "chat") return Boolean(process.env.CHAT_API_KEY?.trim());
  return Boolean(process.env.OPENAI_API_KEY?.trim());
}

export function getMissingLlmKeyMessage() {
  if (llmConfig.provider === "kimi") {
    return "KIMI_API_KEY не задан в .env. Добавьте ключ Kimi и перезапустите сервер.";
  }
  if (llmConfig.provider === "chat") {
    return "CHAT_API_KEY не задан в .env. Добавьте ключ провайдера Chat Completions и перезапустите сервер.";
  }
  return "OPENAI_API_KEY не задан в .env. Добавьте ключ и перезапустите сервер.";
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
    const keyName = llmConfig.provider === "kimi" ? "KIMI_API_KEY" : llmConfig.provider === "chat" ? "CHAT_API_KEY" : "OPENAI_API_KEY";
    return `Срок действия ключа LLM истёк. Создайте новый ключ, обновите ${keyName} в .env и перезапустите сервер.`;
  }
  if (text.includes("incorrect api key") || text.includes("invalid_api_key")) {
    const keyName = llmConfig.provider === "kimi" ? "KIMI_API_KEY" : llmConfig.provider === "chat" ? "CHAT_API_KEY" : "OPENAI_API_KEY";
    return `Ключ LLM недействителен или отозван. Проверьте ${keyName} на сервере.`;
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

  const client = llmConfig.provider === "kimi" ? getKimiClient() : getChatClient();
  const streamOptions = process.env.CHAT_STREAM_USAGE !== "false" ? { include_usage: true } : undefined;
  const stream = await client.chat.completions.create(
    {
      model: llmConfig.roleModel,
      messages: [{ role: "system", content: input.instructions }, { role: "user", content: input.prompt }],
      max_tokens: input.maxOutputTokens,
      stream: true,
      ...(streamOptions ? { stream_options: streamOptions } : {})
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

export async function createChatGraderResponse(input: {
  instructions: string;
  prompt: string;
  maxOutputTokens: number;
  jsonSchema?: ZodTypeAny;
}) {
  const client = llmConfig.provider === "kimi" ? getKimiClient() : getChatClient();
  const responseFormat =
    llmConfig.chatJsonMode === "json_schema" && input.jsonSchema
      ? zodTextFormat(input.jsonSchema, "grader_result")
      : llmConfig.chatJsonMode === "json_object"
        ? { type: "json_object" as const }
        : undefined;
  const response = await client.chat.completions.create(
    {
      model: llmConfig.graderModel,
      messages: [{ role: "system", content: input.instructions }, { role: "user", content: input.prompt }],
      max_tokens: input.maxOutputTokens,
      temperature: 0.2,
      ...(responseFormat ? { response_format: responseFormat as never } : {})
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

export const createKimiGraderResponse = createChatGraderResponse;
