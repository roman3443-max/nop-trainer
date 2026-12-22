export type LlmProviderName = "openai" | "kimi" | "chat";

export function resolveProviderName(env: { LLM_PROVIDER?: string } = process.env as { LLM_PROVIDER?: string }): LlmProviderName {
  if (env.LLM_PROVIDER === "kimi") return "kimi";
  if (env.LLM_PROVIDER === "chat") return "chat";
  return "openai";
}

export function parseHeadersJson(raw: string | undefined): Record<string, string> {
  if (!raw?.trim()) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(
      Object.entries(parsed)
        .filter((entry): entry is [string, string] => typeof entry[1] === "string")
        .map(([key, value]) => [key, value])
    );
  } catch {
    console.warn("CHAT_DEFAULT_HEADERS_JSON_INVALID");
    return {};
  }
}

export type ChatJsonMode = "json_object" | "json_schema" | "none";

export function resolveChatJsonMode(raw: string | undefined): ChatJsonMode {
  if (raw === "json_schema" || raw === "none") return raw;
  return "json_object";
}
