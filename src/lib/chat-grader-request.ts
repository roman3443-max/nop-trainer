import { zodTextFormat } from "openai/helpers/zod";
import type { ZodTypeAny } from "zod";
import type { ChatJsonMode } from "@/lib/llm-env";

export function buildChatGraderRequest(input: {
  instructions: string;
  prompt: string;
  maxOutputTokens: number;
  chatJsonMode: ChatJsonMode;
  jsonSchema?: ZodTypeAny;
}) {
  const responseFormat =
    input.chatJsonMode === "json_schema" && input.jsonSchema
      ? zodTextFormat(input.jsonSchema, "grader_result")
      : input.chatJsonMode === "json_object"
        ? { type: "json_object" as const }
        : undefined;
  return {
    messages: [
      { role: "system" as const, content: input.instructions },
      { role: "user" as const, content: input.prompt }
    ],
    max_tokens: input.maxOutputTokens,
    temperature: 0.2,
    ...(responseFormat ? { response_format: responseFormat as never } : {})
  };
}
