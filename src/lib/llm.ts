import "server-only";

import OpenAI from "openai";

let client: OpenAI | undefined;

export function getOpenAIClient() {
  if (!client) {
    client = new OpenAI({
      apiKey: process.env.OPENAI_API_KEY,
      baseURL: process.env.OPENAI_BASE_URL || undefined
    });
  }
  return client;
}

export function hasOpenAIKey() {
  return Boolean(process.env.OPENAI_API_KEY?.trim());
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
  if (message.includes("timeout")) {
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
  if (text.includes("incorrect api key") || text.includes("invalid_api_key")) {
    return "Ключ OpenAI недействителен или отозван. Проверьте OPENAI_API_KEY на сервере.";
  }
  return fallback;
}

export const llmConfig = {
  roleModel: process.env.ROLE_MODEL || "gpt-4.1",
  graderModel: process.env.GRADER_MODEL || "gpt-4.1"
};
