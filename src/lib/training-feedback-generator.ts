import { ownerTraining } from "@/lib/owner-training";
import "server-only";

import { zodTextFormat } from "openai/helpers/zod";
import { appConfig } from "@/lib/config";
import { createChatGraderResponse, getOpenAIClient, hasLlmKey, llmConfig } from "@/lib/llm";
import { costForModel, effectiveUsageFor, providerForModel } from "@/lib/llm-cost";
import { createTrainingBudgetedFeedbackResponse } from "@/lib/training-live-budget";
import type { Simulation } from "@/lib/types";
import {
  buildTrainingFeedbackInstructions,
  buildTrainingFeedbackPrompt,
  trainingFeedbackSchema,
  validateTrainingFeedbackResponse,
  type FeedbackSource,
  type TrainingFeedback
} from "@/lib/training-feedback";

type Usage = { input_tokens?: number; output_tokens?: number; total_tokens?: number };

export type GenerateTrainingFeedbackResult =
  | { ok: true; feedback: TrainingFeedback; model: string; provider: string; usage: Usage; usageSource: "provider" | "estimated"; durationMs: number }
  | { ok: false; error: string; model: string; provider: string; usage: Usage | null; usageSource: "provider" | "estimated" | "error"; durationMs: number };

/**
 * One independent feedback generation. There is no verifier model, no hidden
 * repair pass and no automatic second call; a failed validation must surface as
 * an error so the caller can offer an explicit retry.
 */
export async function generateTrainingFeedback(input: {
  simulation: Simulation;
  attemptId: string;
  level: number;
  indexed: FeedbackSource[];
  stopPresent: boolean;
}): Promise<GenerateTrainingFeedbackResult> {
  const model = llmConfig.graderModel;
  const provider = providerForModel(model) ?? llmConfig.provider;
  const instructions = buildTrainingFeedbackInstructions(input.simulation);
  const prompt = buildTrainingFeedbackPrompt(input);
  const startedAt = Date.now();
  if (!hasLlmKey()) {
    return { ok: false, error: "missing_llm_key", model, provider, usage: null, usageSource: "error", durationMs: 0 };
  }

  try {
    let outputText = "";
    let usage: Usage | null = null;
    if (llmConfig.provider === "openai") {
      const response = await getOpenAIClient().responses.create({
        model,
        instructions,
        input: prompt,
        max_output_tokens: appConfig.graderMaxOutputTokens,
        temperature: 0.2,
        text: { format: zodTextFormat(trainingFeedbackSchema, "training_feedback") }
      }, { timeout: 30_000 });
      outputText = response.output_text ?? "";
      usage = response.usage ? {
        input_tokens: response.usage.input_tokens,
        output_tokens: response.usage.output_tokens,
        total_tokens: response.usage.total_tokens
      } : null;
    } else {
      const response =
        !ownerTraining() && process.env.TRAINING_MODE === "1" && process.env.TRAINING_LLM_MODE === "live"
          ? await createTrainingBudgetedFeedbackResponse({
              attemptId: input.attemptId,
              instructions,
              prompt,
              maxOutputTokens: appConfig.graderMaxOutputTokens,
              jsonSchema: trainingFeedbackSchema
            })
          : await createChatGraderResponse({
              instructions,
              prompt,
              maxOutputTokens: appConfig.graderMaxOutputTokens,
              jsonSchema: trainingFeedbackSchema
            });
      outputText = response.outputText ?? "";
      usage = response.usage;
    }
    const effective = effectiveUsageFor(usage, instructions, prompt, outputText);
    if (!outputText.trim()) {
      return { ok: false, error: "feedback_empty_response", model, provider, usage: effective.usage, usageSource: effective.usageSource, durationMs: Date.now() - startedAt };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(outputText);
    } catch {
      return { ok: false, error: "feedback_invalid_json", model, provider, usage: effective.usage, usageSource: effective.usageSource, durationMs: Date.now() - startedAt };
    }
    const validated = validateTrainingFeedbackResponse(parsed, input.simulation, input.indexed);
    if (!validated.ok) {
      if (process.env.TRAINING_DEBUG_FEEDBACK === "1") {
        console.error(`TRAINING_FEEDBACK_INVALID ${attemptIdSafe(input.attemptId)} ${validated.error} ${outputText.slice(0, 1800)}`);
      }
      return { ok: false, error: validated.error, model, provider, usage: effective.usage, usageSource: effective.usageSource, durationMs: Date.now() - startedAt };
    }
    return { ok: true, feedback: validated.feedback, model, provider, usage: effective.usage, usageSource: effective.usageSource, durationMs: Date.now() - startedAt };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : "feedback_provider_error",
      model,
      provider,
      usage: null,
      usageSource: "error",
      durationMs: Date.now() - startedAt
    };
  }
}

function attemptIdSafe(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64);
}

export function trainingFeedbackCost(result: { ok: boolean; model: string; usage: Usage | null }) {
  return costForModel(result.model, result.usage ?? undefined);
}
