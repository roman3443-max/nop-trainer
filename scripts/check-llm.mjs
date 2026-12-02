import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import OpenAI from "openai";

function loadDotEnv() {
  const envPath = resolve(process.cwd(), ".env");
  if (!existsSync(envPath)) {
    return;
  }
  const lines = readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) {
      continue;
    }
    const [key, ...rest] = trimmed.split("=");
    if (process.env[key]) {
      continue;
    }
    let value = rest.join("=").trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

function redactErrorMessage(message) {
  return String(message)
    .replace(/\b(?:sk|ak)-[a-zA-Z0-9_-]+\b/g, "[redacted]")
    .replace(/Bearer\s+[^\s,;]+/gi, "Bearer [redacted]");
}

function errorPayload(error, provider) {
  if (!(error instanceof Error)) {
    return { ok: false, provider, message: "unknown_error" };
  }
  return {
    ok: false,
    provider,
    name: error.name,
    status: error.status,
    code: error.code,
    type: error.type,
    message: redactErrorMessage(error.message)
  };
}

loadDotEnv();

const provider = process.env.LLM_PROVIDER === "kimi" ? "kimi" : process.env.LLM_PROVIDER === "chat" ? "chat" : "openai";
const keyName = provider === "kimi" ? "KIMI_API_KEY" : provider === "chat" ? "CHAT_API_KEY" : "OPENAI_API_KEY";
const apiKey = process.env[keyName]?.trim();
if (!apiKey) {
  console.log(JSON.stringify({ ok: false, provider, message: `${keyName} is not set` }, null, 2));
  process.exitCode = 1;
} else {
  const model = process.env.ROLE_MODEL || (provider === "kimi" ? "kimi-k2.5" : provider === "chat" ? "" : "gpt-4.1");
  let defaultHeaders = {};
  if (provider === "chat" && process.env.CHAT_DEFAULT_HEADERS_JSON) {
    try {
      const parsed = JSON.parse(process.env.CHAT_DEFAULT_HEADERS_JSON);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        defaultHeaders = Object.fromEntries(Object.entries(parsed).filter(([, value]) => typeof value === "string"));
      }
    } catch {
      console.error("CHAT_DEFAULT_HEADERS_JSON_INVALID");
      process.exitCode = 1;
    }
  }
  if (!model) {
    console.log(JSON.stringify({ ok: false, provider, message: "ROLE_MODEL is not set" }, null, 2));
    process.exitCode = 1;
  } else {
    const client = new OpenAI({
      apiKey,
      baseURL:
        provider === "kimi"
          ? process.env.KIMI_BASE_URL || "https://api.moonshot.ai/v1"
          : provider === "chat"
            ? process.env.CHAT_BASE_URL || undefined
            : process.env.OPENAI_BASE_URL || undefined,
      defaultHeaders
    });

    try {
      const response =
        provider === "openai"
          ? await client.responses.create({ model, input: "Ответь одним словом: ок", max_output_tokens: 20 }, { timeout: 20_000 })
          : await client.chat.completions.create({ model, messages: [{ role: "user", content: "Ответь одним словом: ок" }], max_tokens: 20 }, { timeout: 20_000 });
      console.log(
        JSON.stringify(
          {
            ok: true,
            provider,
            model,
            responseId: response.id,
            outputText: provider === "openai" ? response.output_text : response.choices[0]?.message.content
          },
          null,
          2
        )
      );
    } catch (error) {
      console.log(JSON.stringify(errorPayload(error, provider), null, 2));
      process.exitCode = 1;
    }
  }
}
