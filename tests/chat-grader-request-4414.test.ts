import { describe, expect, it } from "vitest";
import OpenAI from "openai";
import { buildChatGraderRequest } from "../src/lib/chat-grader-request";
import { resolveChatJsonMode } from "../src/lib/llm-env";

describe("Phase 4.4.14 — actual chat grader response_format", () => {
  it("sends json_object over a mock transport and never assumes strict JSON Schema", async () => {
    const bodies: Array<Record<string, unknown>> = [];
    const client = new OpenAI({
      apiKey: "test-not-a-real-key",
      baseURL: "http://mock.local/v1",
      maxRetries: 0,
      fetch: (async (_url: string | URL | Request, init?: RequestInit) => {
        bodies.push(JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>);
        return new Response(JSON.stringify({
          id: "chatcmpl-mock",
          object: "chat.completion",
          created: 1,
          model: "gpt-4.1",
          choices: [{ index: 0, message: { role: "assistant", content: "{}" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
        }), { status: 200, headers: { "content-type": "application/json" } });
      }) as typeof fetch
    });

    await client.chat.completions.create({
      model: "openai/gpt-4.1",
      ...buildChatGraderRequest({
        instructions: "system",
        prompt: "user",
        maxOutputTokens: 5000,
        chatJsonMode: resolveChatJsonMode("json_object")
      })
    } as never);

    expect(bodies).toHaveLength(1);
    expect(bodies[0]?.model).toBe("openai/gpt-4.1");
    expect(bodies[0]?.response_format).toEqual({ type: "json_object" });
    expect(JSON.stringify(bodies[0])).not.toContain("json_schema");
    expect(bodies[0]?.max_tokens).toBe(5000);
    expect(bodies[0]?.temperature).toBe(0.2);
  });
});
