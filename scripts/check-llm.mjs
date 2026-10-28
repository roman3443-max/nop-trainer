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

function errorPayload(error) {
  if (!(error instanceof Error)) {
    return { ok: false, message: "unknown_error" };
  }
  return {
    ok: false,
    name: error.name,
    status: error.status,
    code: error.code,
    type: error.type,
    message: error.message
  };
}

loadDotEnv();

const apiKey = process.env.OPENAI_API_KEY?.trim();
if (!apiKey) {
  console.log(JSON.stringify({ ok: false, message: "OPENAI_API_KEY is not set" }, null, 2));
  process.exitCode = 1;
} else {
  const model = process.env.ROLE_MODEL || "gpt-4.1-mini";
  const client = new OpenAI({
    apiKey,
    baseURL: process.env.OPENAI_BASE_URL || undefined
  });

  try {
    const response = await client.responses.create(
      {
        model,
        input: "Ответь одним словом: ок",
        max_output_tokens: 20
      },
      { timeout: 20_000 }
    );
    console.log(
      JSON.stringify(
        {
          ok: true,
          model,
          responseId: response.id,
          outputText: response.output_text
        },
        null,
        2
      )
    );
  } catch (error) {
    console.log(JSON.stringify(errorPayload(error), null, 2));
    process.exitCode = 1;
  }
}
