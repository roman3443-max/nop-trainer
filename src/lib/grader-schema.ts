import { z } from "zod";
import type { Simulation } from "@/lib/types";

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
  "recommendationNote": "...",
  "provider": "openai | kimi | sber | yandex (необязательно)",
  "model": "фактическая модель (необязательно)",
  "usage": { "input_tokens": 0, "output_tokens": 0, "total_tokens": 0 }
}
В scores должно быть ровно ${simulation.criteria.length} элементов — по одному на каждый criterionId.`;
}

export function buildGraderSchema(simulation: Simulation) {
  const criterionId = stringEnum(simulation.criteria.map((criterion) => criterion.id));
  const flagId = stringEnum(simulation.redFlags.map((flag) => flag.id));

  return z
    .object({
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
      recommendationNote: z.string(),
      provider: z.enum(["openai", "kimi", "sber", "yandex"]).optional(),
      model: z.string().min(1).optional(),
      usage: z
        .object({
          input_tokens: z.number().int().nonnegative().optional(),
          output_tokens: z.number().int().nonnegative().optional(),
          total_tokens: z.number().int().nonnegative().optional()
        })
        .strict()
        .optional()
    })
    .strict();
}
