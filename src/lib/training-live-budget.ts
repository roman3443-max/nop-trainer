import { ownerTraining } from "@/lib/owner-training";
import "server-only";
import { pilotBudget } from "./pilot-budget";

import { resolve } from "node:path";
import {
  PHASE45_QUEUE_LIMITS,
  Phase45Ledger,
  Phase45LedgerError,
  type Phase45Usage
} from "@/lib/phase45-ledger";
import { createChatGraderResponse, createRoleStream, llmConfig, type RoleStreamEvent } from "@/lib/llm";
import { priceForModel } from "@/lib/llm-cost";
import { TrainingBudgetError, trainingBudgetStatus, trainingBudgetUserMessage } from "@/lib/training-budget-errors";

export { TrainingBudgetError, trainingBudgetStatus, trainingBudgetUserMessage } from "@/lib/training-budget-errors";

const queue = "B" as const;
const finishReserveNopMicroRub = 40_000_000n;
const finishReserveStopMicroRub = 30_000_000n;

function budgetError(code: string, status?: number) {
  return new TrainingBudgetError(code, trainingBudgetUserMessage(code) ?? code, status ?? trainingBudgetStatus(code));
}

function mapLedgerError(error: unknown) {
  if (error instanceof TrainingBudgetError) return error;
  if (error instanceof Phase45LedgerError) {
    if (error.code === "request_limit_exhausted") return budgetError("training_budget_total_requests");
    if (error.code === "queue_request_limit_exhausted") return budgetError("training_budget_queue_requests");
    if (error.code === "budget_exhausted") return budgetError("training_budget_total_money");
    if (error.code === "queue_budget_exhausted") return budgetError("training_budget_queue_money");
    if (error.code === "ledger_stopped") return budgetError("training_budget_stopped");
    if (error.code === "ledger_locked" || error.code === "restart_during_inflight") return budgetError("training_budget_locked");
  }
  return budgetError("training_budget_unavailable");
}

function ledgerPath() {
  return process.env.TRAINING_LEDGER_PATH?.trim() || resolve("reports", "phase-4.5", "ledger.json");
}

function rubPrice(model: string) {
  const price = priceForModel(model);
  if (!price || price.currency !== "RUB") throw budgetError("training_live_price_missing");
  return price;
}

function inputTokensUpperBound(instructions: string, prompt: string) {
  // Bytes/2 is deliberately conservative for mixed Russian/English UTF-8;
  // the controller must not rely on a tokenizer assumption.
  return Math.max(1, Math.ceil(Buffer.byteLength(`${instructions}\n${prompt}`, "utf8") / 2));
}

function reserveFor(model: string, instructions: string, prompt: string, maxOutputTokens: number) {
  const price = rubPrice(model);
  return BigInt(Math.ceil(inputTokensUpperBound(instructions, prompt) * price.inputPer1M + maxOutputTokens * price.outputPer1M));
}

function actualFor(model: string, usage: Phase45Usage) {
  const price = rubPrice(model);
  return BigInt(Math.round((usage?.input_tokens ?? 0) * price.inputPer1M + (usage?.output_tokens ?? 0) * price.outputPer1M));
}

function confirmedUsage(usage: Phase45Usage) {
  return !!usage
    && Number.isSafeInteger(usage.input_tokens) && (usage.input_tokens ?? 0) > 0
    && Number.isSafeInteger(usage.output_tokens) && (usage.output_tokens ?? -1) >= 0;
}

function diagnosticLimit(name: string) {
  const parsed = Number(process.env[name] ?? "0");
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Automatic diagnostic runs may opt into a short package cap. A normal user
 * attempt has no package call/money cap: it can use the original 40 NOP turns
 * and the finish/feedback reservation, while the global ledger remains the
 * hard budget authority.
 */
function packageCheck(ledger: Phase45Ledger, attemptId: string, reserve: bigint) {
  const inputId = `training:${attemptId}`;
  const maxCalls = diagnosticLimit("TRAINING_DIAGNOSTIC_PACKAGE_MAX_CALLS");
  const maxMicroRub = BigInt(diagnosticLimit("TRAINING_DIAGNOSTIC_PACKAGE_MAX_MICRO_RUB") || 0);
  if (!maxCalls && !maxMicroRub) return inputId;
  const entries = ledger.snapshot().entries.filter((entry) => entry.inputId === inputId && entry.queue === queue);
  if (maxCalls && entries.length >= maxCalls) throw budgetError("training_package_call_limit");
  const committed = entries.reduce((sum, entry) => sum + BigInt(entry.actualMicroRub ?? entry.reservedMicroRub), 0n);
  if (maxMicroRub && committed + reserve > maxMicroRub) throw budgetError("training_package_money_limit");
  return inputId;
}

/**
 * Before a user NOP/STOP call, keep enough global queue-B requests and money
 * for the remaining finish steps. A NOP keeps STOP + feedback; STOP keeps
 * feedback. This is not a diagnostic cap and does not limit a normal attempt
 * below its original 40-turn configuration.
 */
function reserveFinishCapacity(ledger: Phase45Ledger, reserve: bigint, isStop: boolean) {
  const state = ledger.snapshot();
  const queueB = state.queues.B;
  const remainingFinishCalls = isStop ? 1 : 2;
  if (state.requests + 1 + remainingFinishCalls > state.maxRequests) throw budgetError("training_budget_total_requests");
  if (queueB.requests + 1 + remainingFinishCalls > PHASE45_QUEUE_LIMITS.B.maxRequests) throw budgetError("training_budget_queue_requests");
  const floor = isStop ? finishReserveStopMicroRub : finishReserveNopMicroRub;
  const totalRemaining = BigInt(state.maxRubMicros) - BigInt(state.spentMicroRub) - BigInt(state.unresolvedMicroRub) - reserve;
  const queueRemaining = BigInt(PHASE45_QUEUE_LIMITS.B.maxRub) * 1_000_000n
    - BigInt(queueB.spentMicroRub) - BigInt(queueB.unresolvedMicroRub) - reserve;
  if (totalRemaining < floor || queueRemaining < floor) throw budgetError("training_finish_reserve");
}

// Validate inside the existing ledger lock, just before ledger.reserve.
function checkPilot(ledger: Phase45Ledger, reserve: bigint, kind: "role"|"stop"|"grader") {
  try {
    pilotBudget(ledger.snapshot(), process.env.NOP_PILOT_AUTHORIZATION, reserve,
      kind === "role" ? finishReserveNopMicroRub : kind === "stop" ? finishReserveStopMicroRub : 0n,
      kind === "role" ? 3 : kind === "stop" ? 2 : 1);
  } catch (err) {
    const code = err instanceof Error ? err.message : "";
    if (code === "pilot_calls_exhausted") throw budgetError("pilot_calls_exhausted");
    if (code === "pilot_money_exhausted") throw budgetError("pilot_money_exhausted");
    throw new TrainingBudgetError("training_budget_stopped", "Платные запросы остановлены. Проверьте разрешение пилота и журнал расходов.", 409);
  }
}

function provider() {
  return llmConfig.provider;
}

export function getTrainingBudgetAvailability() {
  if (ownerTraining()) return null;
  if (process.env.TRAINING_MODE !== "1" || process.env.TRAINING_LLM_MODE !== "live") return null;
  try {
    const ledger = Phase45Ledger.open(ledgerPath());
    try {
      const state = ledger.snapshot();
      const queueB = state.queues.B;
      const queueBCalls = PHASE45_QUEUE_LIMITS.B.maxRequests - queueB.requests;
      const queueBMicroRub = BigInt(PHASE45_QUEUE_LIMITS.B.maxRub) * 1_000_000n
        - BigInt(queueB.spentMicroRub) - BigInt(queueB.unresolvedMicroRub);
      const canFinish = queueBCalls >= 2 && queueBMicroRub >= finishReserveNopMicroRub;
      return {
        maxNop: Math.min(40, Math.max(0, queueBCalls - 2)),
        remainingCalls: queueBCalls,
        canFinish,
        finishOnly: queueBCalls <= 2 && canFinish,
        estimated: true,
        note: "Оценка по общему ledger; фактическая доступность проверяется перед каждым платным вызовом."
      };
    } finally {
      ledger.close();
    }
  } catch {
    return null;
  }
}

/**
 * Browser-side live role call through the shared Phase 4.5 ledger. The ledger
 * lock is held for the whole provider stream, so a second browser action or a
 * CLI process cannot spend in parallel. There is no mock fallback here.
 */
export async function createTrainingBudgetedRoleStream(input: {
  attemptId: string;
  instructions: string;
  prompt: string;
  maxOutputTokens: number;
  isStop: boolean;
  signal?: AbortSignal;
}): Promise<AsyncIterable<RoleStreamEvent>> {
  const model = llmConfig.roleModel;
  if (llmConfig.provider !== "chat") throw budgetError("training_live_requires_routerai");
  let ledger: Phase45Ledger;
  try {
    ledger = Phase45Ledger.open(ledgerPath());
  } catch (error) {
    throw mapLedgerError(error);
  }
  let entry: ReturnType<Phase45Ledger["reserve"]>;
  let reservedMicroRub = 0n;
  try {
    const reserve = reserveFor(model, input.instructions, input.prompt, input.maxOutputTokens);
    reservedMicroRub = reserve;
    const inputId = packageCheck(ledger, input.attemptId, reserve);
    reserveFinishCapacity(ledger, reserve, input.isStop);
    checkPilot(ledger, reserve, input.isStop ? "stop" : "role");
    entry = ledger.reserve({
      runId: "phase46-training",
      queue,
      kind: input.isStop ? "stop" : "role",
      inputId,
      reservedMicroRub: reserve,
      model,
      provider: provider()
    });
  } catch (error) {
    ledger.close();
    throw mapLedgerError(error);
  }
  let stream: AsyncIterable<RoleStreamEvent>;
  try {
    stream = await createRoleStream({
      instructions: input.instructions,
      prompt: input.prompt,
      maxOutputTokens: input.maxOutputTokens,
      signal: input.signal
    });
  } catch (error) {
    const cancelled = input.signal?.aborted === true || (error instanceof Error && error.name === "AbortError");
    try {
      ledger.confirm(entry.id, {
        actualMicroRub: cancelled ? reservedMicroRub : null,
        usage: null,
        usageSource: cancelled ? "estimated" : null,
        error: cancelled ? "client_cancelled" : "role_start_failed",
        model,
        provider: provider()
      });
    } finally {
      ledger.close();
    }
    throw error;
  }
  return (async function* () {
    let confirmed = false;
    try {
      for await (const event of stream) {
        if (event.type === "completed") {
          if (!confirmedUsage(event.usage)) {
            ledger.confirm(entry.id, { actualMicroRub: null, usage: event.usage, usageSource: event.usage ? "provider" : null, error: "usage_missing", model, provider: provider() });
            confirmed = true;
            throw new Error("usage_missing");
          }
          ledger.confirm(entry.id, {
            actualMicroRub: actualFor(model, event.usage),
            usage: event.usage,
            usageSource: "provider",
            model,
            provider: provider()
          });
          confirmed = true;
        }
        yield event;
      }
      if (!confirmed) {
        ledger.confirm(entry.id, { actualMicroRub: null, usage: null, usageSource: null, error: "role_stream_incomplete", model, provider: provider() });
        confirmed = true;
      }
    } catch (error) {
      if (!confirmed) {
        try {
          const cancelled = input.signal?.aborted === true || (error instanceof Error && error.name === "AbortError");
          ledger.confirm(entry.id, {
            actualMicroRub: cancelled ? reservedMicroRub : null,
            usage: null,
            usageSource: cancelled ? "estimated" : null,
            error: cancelled ? "client_cancelled" : "role_stream_failed",
            model,
            provider: provider()
          });
        } catch { /* the original error is more useful */ }
        confirmed = true;
      }
      throw error;
    } finally {
      ledger.close();
    }
  })();
}

/** Browser-side live feedback call through the same global ledger. */
export async function createTrainingBudgetedFeedbackResponse(input: {
  attemptId: string;
  instructions: string;
  prompt: string;
  maxOutputTokens: number;
  jsonSchema?: Parameters<typeof createChatGraderResponse>[0]["jsonSchema"];
}) {
  const model = llmConfig.graderModel;
  if (llmConfig.provider !== "chat") throw budgetError("training_live_requires_routerai");
  let ledger: Phase45Ledger;
  try {
    ledger = Phase45Ledger.open(ledgerPath());
  } catch (error) {
    throw mapLedgerError(error);
  }
  let entry: ReturnType<Phase45Ledger["reserve"]>;
  try {
    const reserve = reserveFor(model, input.instructions, input.prompt, input.maxOutputTokens);
    const inputId = packageCheck(ledger, input.attemptId, reserve);
    checkPilot(ledger, reserve, "grader");
    entry = ledger.reserve({
      runId: "phase46-training",
      queue,
      kind: "grader",
      inputId,
      reservedMicroRub: reserve,
      model,
      provider: provider()
    });
  } catch (error) {
    ledger.close();
    throw mapLedgerError(error);
  }
  try {
    const response = await createChatGraderResponse({
      instructions: input.instructions,
      prompt: input.prompt,
      maxOutputTokens: input.maxOutputTokens,
      jsonSchema: input.jsonSchema
    });
    if (!confirmedUsage(response.usage)) {
      ledger.confirm(entry.id, { actualMicroRub: null, usage: response.usage, usageSource: response.usage ? "provider" : null, error: "usage_missing", model, provider: provider() });
      throw new Error("usage_missing");
    }
    ledger.confirm(entry.id, {
      actualMicroRub: actualFor(model, response.usage),
      usage: response.usage,
      usageSource: "provider",
      model,
      provider: provider()
    });
    return response;
  } catch (error) {
    try {
      // If confirm already happened, this is a no-op exception; the ledger
      // retains its stopped/failed state deliberately.
      ledger.confirm(entry.id, { actualMicroRub: null, usage: null, usageSource: null, error: error instanceof Error ? error.message : "feedback_provider_error", model, provider: provider() });
    } catch { /* entry was already confirmed */ }
    throw error;
  } finally {
    ledger.close();
  }
}
