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

const provider = process.env.LLM_PROVIDER === "kimi" ? "kimi" : "openai";
const apiKey = (provider === "kimi" ? process.env.KIMI_API_KEY : process.env.OPENAI_API_KEY)?.trim();
if (!apiKey) {
  console.log(JSON.stringify({ ok: false, provider, message: `${provider === "kimi" ? "KIMI_API_KEY" : "OPENAI_API_KEY"} is not set` }, null, 2));
  process.exitCode = 1;
} else {
  const model = process.env.ROLE_MODEL || (provider === "kimi" ? "kimi-k2.5" : "gpt-4.1-mini");
  const client = new OpenAI({
    apiKey,
    baseURL: provider === "kimi" ? (process.env.KIMI_BASE_URL || "https://api.moonshot.ai/v1") : (process.env.OPENAI_BASE_URL || undefined)
  });

  try {
    const response = provider === "kimi"
      ? await client.chat.completions.create({ model, messages: [{ role: "user", content: "Ответь одним словом: ок" }], max_tokens: 20 }, { timeout: 20_000 })
      : await client.responses.create({ model, input: "Ответь одним словом: ок", max_output_tokens: 20 }, { timeout: 20_000 });
    console.log(
      JSON.stringify(
        {
          ok: true,
          provider,
          model,
          responseId: response.id,
          outputText: provider === "kimi" ? response.choices[0]?.message.content : response.output_text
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
