import "server-only";

import OpenAI from "openai";
import type { ZodTypeAny } from "zod";
import { buildChatGraderRequest } from "@/lib/chat-grader-request";
import { parseHeadersJson, resolveChatJsonMode, resolveProviderName, type LlmProviderName } from "@/lib/llm-env";

export type LlmProvider = LlmProviderName;

let openAiClient: OpenAI | undefined;
let kimiClient: OpenAI | undefined;
let chatClient: OpenAI | undefined;
const provider = resolveProviderName(process.env as { LLM_PROVIDER?: string });

function sdkMaxRetries() {
  if (process.env.TRAINING_MODE === "1") return 0;
  const raw = process.env.LLM_MAX_RETRIES;
  if (raw === undefined || raw === "") return undefined;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : undefined;
}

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
      baseURL: process.env.OPENAI_BASE_URL || undefined,
      maxRetries: sdkMaxRetries()
    });
  }
  return openAiClient;
}

export function getKimiClient() {
  if (!kimiClient) {
    kimiClient = new OpenAI({
      apiKey: process.env.KIMI_API_KEY,
      baseURL: process.env.KIMI_BASE_URL || "https://api.moonshot.ai/v1",
      maxRetries: sdkMaxRetries()
    });
  }
  return kimiClient;
}

export function getChatClient() {
  if (!chatClient) {
    chatClient = new OpenAI({
      apiKey: process.env.CHAT_API_KEY,
      baseURL: process.env.CHAT_BASE_URL || undefined,
      defaultHeaders: parseHeadersJson(process.env.CHAT_DEFAULT_HEADERS_JSON),
      maxRetries: sdkMaxRetries()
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

export { getLlmErrorCode, getLlmUserMessage } from "@/lib/llm-errors";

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

export async function createRoleStream(input: { instructions: string; prompt: string; maxOutputTokens: number; signal?: AbortSignal }): Promise<AsyncIterable<RoleStreamEvent>> {
  if (llmConfig.provider === "openai") {
    const stream = await getOpenAIClient().responses.create(
      { model: llmConfig.roleModel, instructions: input.instructions, input: input.prompt, max_output_tokens: input.maxOutputTokens, stream: true },
      { timeout: 45_000, signal: input.signal }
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
    { timeout: 45_000, signal: input.signal }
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
  const response = await client.chat.completions.create(
    {
      model: llmConfig.graderModel,
      ...buildChatGraderRequest({
        instructions: input.instructions,
        prompt: input.prompt,
        maxOutputTokens: input.maxOutputTokens,
        chatJsonMode: llmConfig.chatJsonMode,
        jsonSchema: input.jsonSchema
      })
    } as never,
    { timeout: 25_000 }
  );
  return {
    outputText: response.choices[0]?.message.content,
    finishReason: response.choices[0]?.finish_reason ?? null,
    id: response.id,
    model: response.model,
    usage: normalizeUsage(response.usage)
  };
}

export const createKimiGraderResponse = createChatGraderResponse;
