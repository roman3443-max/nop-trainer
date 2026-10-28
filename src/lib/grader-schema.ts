import { z } from "zod";
import type { Simulation } from "@/lib/types";

function stringEnum(values: string[]) {
  if (values.length === 0) {
    throw new Error("Cannot build an empty enum");
  }
  return z.enum(values as [string, ...string[]]);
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
      recommendationNote: z.string()
    })
    .strict();
}
