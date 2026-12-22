import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const create = vi.fn();
vi.mock("openai", () => ({
  default: vi.fn().mockImplementation(() => ({
    chat: { completions: { create } }
  }))
}));

describe("Phase 4.6 — chat grader request includes the configured model", () => {
  it("sends the grader model on the actual chat-completions body", async () => {
    process.env.LLM_PROVIDER = "chat";
    process.env.CHAT_API_KEY = "test-key";
    process.env.CHAT_BASE_URL = "http://mock.local/v1";
    process.env.CHAT_JSON_MODE = "json_object";
    process.env.GRADER_MODEL = "openai/gpt-4.1";
    create.mockResolvedValue({
      id: "chatcmpl-test",
      model: "openai/gpt-4.1",
      choices: [{ message: { content: "{}" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 }
    });
    const { createChatGraderResponse } = await import("../src/lib/llm");
    await createChatGraderResponse({
      instructions: "system",
      prompt: "user",
      maxOutputTokens: 100
    });
    expect(create).toHaveBeenCalled();
    expect(create.mock.calls[0]?.[0]).toMatchObject({
      model: "openai/gpt-4.1",
      messages: [{ role: "system", content: "system" }, { role: "user", content: "user" }]
    });
  });
});
