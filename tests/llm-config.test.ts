import { describe, expect, it } from "vitest";
import { parseHeadersJson, resolveChatJsonMode, resolveProviderName } from "../src/lib/llm-env";

describe("LLM environment", () => {
  it("defaults to openai and recognizes kimi/chat", () => {
    expect(resolveProviderName({})).toBe("openai");
    expect(resolveProviderName({ LLM_PROVIDER: "unknown" })).toBe("openai");
    expect(resolveProviderName({ LLM_PROVIDER: "kimi" })).toBe("kimi");
    expect(resolveProviderName({ LLM_PROVIDER: "chat" })).toBe("chat");
  });

  it("parses headers safely", () => {
    expect(parseHeadersJson('{"X-Test":"1","Authorization":"Bearer x"}')).toEqual({
      "X-Test": "1",
      Authorization: "Bearer x"
    });
    expect(parseHeadersJson("{bad json")).toEqual({});
    expect(parseHeadersJson("[]")).toEqual({});
  });

  it("resolves chat json mode", () => {
    expect(resolveChatJsonMode(undefined)).toBe("json_object");
    expect(resolveChatJsonMode("json_schema")).toBe("json_schema");
    expect(resolveChatJsonMode("none")).toBe("none");
  });
});
