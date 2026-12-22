import { z } from "zod";
import { GRADER_TURN_RULES } from "@/lib/grading/transcript";
import type { Simulation } from "@/lib/types";

export const GRADER_JSON_CONTRACT_VERSION = "phase-4.4.1.2";

function stringEnum(values: string[]) {
  if (values.length === 0) {
    throw new Error("Cannot build an empty enum");
  }
  return z.enum(values as [string, ...string[]]);
}

/**
 * Text description of the same contract for providers that only support
 * `response_format: { type: "json_object" }` (Kimi) and do not receive a schema.
 */
export function describeGraderSchema(simulation: Simulation) {
  const criterionIds = simulation.criteria.map((criterion) => criterion.id).join(", ");
  const flagIds = simulation.redFlags.map((flag) => flag.id).join(", ");
  return `ФОРМАТ JSON (все поля обязательны, без markdown и пояснений):
{
  "keyPrompt": "", "keyReply": "",
  "scores": [
    { "criterionId": один из [${criterionIds}], "score": 0 | 1 | 2, "quote": "цитата из реплик НОП", "comment": "..." }
  ],
  "redFlags": [
    { "flagId": один из [${flagIds}], "quote": "цитата из реплик НОП", "why": "...", "lesson": "..." }
  ],
  "strengths": [{ "text": "...", "quote": "..." }],
  "growth": [{ "text": "...", "lesson": "..." }],
  "rewrittenLine": { "original": "...", "improved": "..." },
  "hiddenFactors": { "revealed": ["..."], "missed": [{ "factor": "...", "question": "..." }] },
  "recommendationNote": "..."
}
В scores должно быть ровно ${simulation.criteria.length} элементов — по одному на каждый criterionId.
${GRADER_TURN_RULES}`;
}

export function buildGraderSchema(simulation: Simulation) {
  const criterionId = stringEnum(simulation.criteria.map((criterion) => criterion.id));
  const flagId = stringEnum(simulation.redFlags.map((flag) => flag.id));

  return z
    .object({
      keyPrompt: z.string(),
      keyReply: z.string(),
      scores: z.array(
        z
          .object({
            criterionId,
            score: z.union([z.literal(0), z.literal(1), z.literal(2)]),
            quote: z.string(),
            comment: z.string()
          })
          .strict()
      ),
      redFlags: z.array(
        z
          .object({
            flagId,
            quote: z.string(),
            why: z.string(),
            lesson: z.string()
          })
          .strict()
      ),
      strengths: z
        .array(
          z
            .object({
              text: z.string(),
              quote: z.string()
            })
            .strict()
        )
        .max(3),
      growth: z
        .array(
          z
            .object({
              text: z.string(),
              lesson: z.string()
            })
            .strict()
        )
        .max(3),
      rewrittenLine: z
        .object({
          original: z.string(),
          improved: z.string()
        })
        .strict(),
      hiddenFactors: z
        .object({
          revealed: z.array(z.string()),
          missed: z.array(
            z
              .object({
                factor: z.string(),
                question: z.string()
              })
              .strict()
          )
        })
        .strict(),
      recommendationNote: z.string()
    })
    .strict();
}

/**
 * Provider-facing JSON Schema. Keep this in sync with the Zod contract so
 * scripts/eval.ts and the production chat route request the same fields.
 */
export function buildGraderJsonSchema(simulation: Simulation) {
  const criterionIds = simulation.criteria.map((item) => item.id);
  const flagIds = simulation.redFlags.map((item) => item.id);
  return {
    type: "object",
    additionalProperties: false,
    required: ["keyPrompt", "keyReply", "scores", "redFlags", "strengths", "growth", "rewrittenLine", "hiddenFactors", "recommendationNote"],
    properties: {
      keyPrompt: { type: "string" },
      keyReply: { type: "string" },
      scores: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["criterionId", "score", "quote", "comment"],
          properties: {
            criterionId: { type: "string", enum: criterionIds },
            score: { type: "integer", enum: [0, 1, 2] },
            quote: { type: "string" },
            comment: { type: "string" }
          }
        }
      },
      redFlags: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["flagId", "quote", "why", "lesson"],
          properties: {
            flagId: { type: "string", enum: flagIds },
            quote: { type: "string" },
            why: { type: "string" },
            lesson: { type: "string" }
          }
        }
      },
      strengths: { type: "array", items: { type: "object", additionalProperties: false, required: ["text", "quote"], properties: { text: { type: "string" }, quote: { type: "string" } } } },
      growth: { type: "array", items: { type: "object", additionalProperties: false, required: ["text", "lesson"], properties: { text: { type: "string" }, lesson: { type: "string" } } } },
      rewrittenLine: { type: "object", additionalProperties: false, required: ["original", "improved"], properties: { original: { type: "string" }, improved: { type: "string" } } },
      hiddenFactors: { type: "object", additionalProperties: false, required: ["revealed", "missed"], properties: { revealed: { type: "array", items: { type: "string" } }, missed: { type: "array", items: { type: "object", additionalProperties: false, required: ["factor", "question"], properties: { factor: { type: "string" }, question: { type: "string" } } } } } },
      recommendationNote: { type: "string" }
    }
  };
}
