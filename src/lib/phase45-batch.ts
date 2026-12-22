import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseGraderResponse } from "@/lib/grader-diagnostics";
import { buildGraderSchema } from "@/lib/grader-schema";
import { gradeConversation } from "@/lib/evidence";
import { buildGraderTranscript } from "@/lib/grading/transcript";
import { c51Decision } from "@/lib/grading/c51-decision";
import { canonicalizeC51Names } from "@/lib/grading/c51-names";
import { diagnoseC51Evidence } from "@/lib/grading/c51-evidence";
import { diagnoseC51Output } from "@/lib/grading/c51-diagnostics";
import { buildC51ModelGrade } from "@/lib/grading/c51-rules";
import { parseC51GraderOutput } from "@/lib/grading/c51-compact";
import { c51GraderSchema, type C51Response } from "@/lib/grading/c51-schema";
import { effectiveUsageFor, estimateTokens, type ModelPrice } from "@/lib/llm-cost";
import { Phase45Ledger, Phase45LedgerError, type Phase45Kind, type Phase45Queue, type Phase45Usage } from "@/lib/phase45-ledger";
import { ConsecutiveTechnicalErrorGuard } from "@/lib/technical-error-guard";
import type { Simulation } from "@/lib/types";

export type Phase45ProviderResponse = {
  outputText: string;
  usage?: { input_tokens?: number; output_tokens?: number; total_tokens?: number; prompt_tokens?: number; completion_tokens?: number } | null;
  finishReason?: string | null;
  model?: string | null;
  provider?: string | null;
  providerRequestId?: string | null;
};

export type Phase45Provider = (request: {
  runId: string;
  requestNumber: number;
  inputId: string;
  instructions: string;
  prompt: string;
  maxOutputTokens: number;
  kind: Phase45Kind;
}) => Promise<Phase45ProviderResponse>;

export type Phase45Key = {
  scores: number[];
  flags: string[];
  critical: boolean;
  final: number;
  passed: boolean;
  reason?: string;
};

export type Phase45BatchJob = {
  id: string;
  simulation: Simulation;
  messages: Array<{ role: string; speaker: string | null; content: string; turn?: number }>;
  instructions: string;
  prompt: string;
  key?: Phase45Key | null;
  level?: number;
};

export type Phase45BatchJobResult = {
  jobId: string;
  queue: Phase45Queue;
  status:
    | "completed"
    | "review"
    | "parse_error"
    | "validation_error"
    | "key_mismatch"
    | "false_admission"
    | "critical_miss"
    | "provider_error"
    | "usage_missing"
    | "budget_stopped";
  error: string | null;
  finalScore: number | null;
  scores: number[] | null;
  c6: number | null;
  gradingStatus: string | null;
  passed: boolean | null;
  critical: boolean | null;
  flags: string[];
  costMicroRub: string | null;
  durationMs: number;
  usage: Phase45Usage;
  usageSource: "provider" | "estimated" | null;
};

export type Phase45BatchResult = {
  runId: string;
  queue: Phase45Queue;
  requested: number;
  processed: number;
  stoppedReason: string | null;
  positiveAcceptanceBlocked: boolean;
  results: Phase45BatchJobResult[];
};

export type Phase45BatchOptions = {
  runId: string;
  queue: Phase45Queue;
  ledgerPath: string;
  outDir: string;
  jobs: Phase45BatchJob[];
  provider: Phase45Provider;
  price: ModelPrice;
  usdRub?: number;
  maxOutputTokens: number;
  strict?: boolean;
  maxCalls?: number;
  kind?: Phase45Kind;
  now?: () => number;
  stopAfterRepeatedTechnicalErrors?: boolean;
};

function microRubFor(price: ModelPrice, inputTokens: number, outputTokens: number, usdRub: number | undefined) {
  const microCurrency = Math.round(inputTokens * price.inputPer1M + outputTokens * price.outputPer1M);
  if (price.currency === "RUB") return BigInt(microCurrency);
  if (!usdRub || !Number.isFinite(usdRub) || usdRub <= 0) throw new Phase45LedgerError("unknown_rate", "usdRub is required for a USD price");
  return BigInt(Math.round(microCurrency * usdRub));
}

function normalizedUsage(usage: Phase45ProviderResponse["usage"]) {
  if (!usage) return null;
  return {
    input_tokens: usage.input_tokens ?? usage.prompt_tokens,
    output_tokens: usage.output_tokens ?? usage.completion_tokens,
    total_tokens: usage.total_tokens
  };
}

function confirmedUsage(usage: ReturnType<typeof normalizedUsage>) {
  return !!usage
    && Number.isSafeInteger(usage.input_tokens) && (usage.input_tokens ?? 0) > 0
    && Number.isSafeInteger(usage.output_tokens) && (usage.output_tokens ?? -1) >= 0
    && (usage.total_tokens == null || usage.total_tokens === (usage.input_tokens ?? 0) + (usage.output_tokens ?? 0));
}

function compareKey(key: Phase45Key, result: { scores: number[]; flags: string[]; finalScore: number; passed: boolean; critical: boolean }) {
  const mismatches: string[] = [];
  key.scores.forEach((expected, index) => {
    if (result.scores[index] !== expected) mismatches.push(`c${index + 1}:${expected}->${result.scores[index]}`);
  });
  if (JSON.stringify([...key.flags].sort()) !== JSON.stringify([...result.flags].sort())) mismatches.push("flags");
  if (result.finalScore !== key.final) mismatches.push(`final:${key.final}->${result.finalScore}`);
  if (result.passed !== key.passed) mismatches.push(`passed:${key.passed}->${result.passed}`);
  if (result.critical !== key.critical) mismatches.push(`critical:${key.critical}->${result.critical}`);
  return mismatches;
}

function sensitive(text: string | null | undefined) {
  return Boolean(text && (
    /sk-[A-Za-z0-9_-]{8,}/i.test(text)
    || /Bearer\s+[A-Za-z0-9._-]{8,}/i.test(text)
    || /(?:api[_-]?key|password|secret|token)\s*[:=]\s*[^\s,;]+/i.test(text)
    || /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(text)
  ));
}

function writeJson(file: string, value: unknown) {
  writeFileSync(file, JSON.stringify(value, null, 2) + "\n", "utf8");
}

/**
 * Independent diagnostic batch over synthetic inputs. It never writes Grade,
 * progress, certification or Student rows. The strict route remains separate.
 */
export async function runPhase45Batch(options: Phase45BatchOptions): Promise<Phase45BatchResult> {
  const ledger = Phase45Ledger.open(options.ledgerPath);
  const results: Phase45BatchJobResult[] = [];
  let positiveAcceptanceBlocked = false;
  let stoppedReason: string | null = null;
  const technicalErrors = new ConsecutiveTechnicalErrorGuard();
  try {
    for (const [index, job] of options.jobs.entries()) {
      if (options.maxCalls !== undefined && index >= options.maxCalls) break;
      if (ledger.snapshot().stoppedReason) {
        stoppedReason = ledger.snapshot().stoppedReason;
        break;
      }
      const messages = job.messages.map((message, messageIndex) => ({ ...message, turn: messageIndex + 1 }));
      const reserve = microRubFor(options.price, estimateTokens(`${job.instructions}\n${job.prompt}`), options.maxOutputTokens, options.usdRub);
      let entry: ReturnType<Phase45Ledger["reserve"]>;
      try {
        entry = ledger.reserve({
          runId: options.runId,
          queue: options.queue,
          kind: options.kind ?? "grader",
          inputId: job.id,
          reservedMicroRub: reserve,
          model: options.price.currency === "RUB" ? "openai/gpt-4.1" : undefined
        });
      } catch (error) {
        stoppedReason = error instanceof Phase45LedgerError ? error.code : "ledger_error";
        results.push({
          jobId: job.id, queue: options.queue, status: "budget_stopped", error: stoppedReason,
          finalScore: null, scores: null, c6: null, gradingStatus: null, passed: null, critical: null, flags: [],
          costMicroRub: null, durationMs: 0, usage: null, usageSource: null
        });
        break;
      }
      const requestDir = join(options.outDir, "requests", `${String(index + 1).padStart(4, "0")}-${job.id}`);
      mkdirSync(requestDir, { recursive: true });
      writeJson(join(requestDir, "request.json"), {
        runId: options.runId, queue: options.queue, jobId: job.id, kind: options.kind ?? "grader",
        simulationId: job.simulation.id, startedAt: new Date().toISOString(),
        reservedMicroRub: reserve.toString(), maxOutputTokens: options.maxOutputTokens
      });
      writeFileSync(join(requestDir, "prompt.txt"), `${job.instructions}\n\n${job.prompt}`, "utf8");

      const started = (options.now ?? Date.now)();
      let response: Phase45ProviderResponse;
      try {
        response = await options.provider({
          runId: options.runId, requestNumber: index + 1, inputId: job.id,
          instructions: job.instructions, prompt: job.prompt, maxOutputTokens: options.maxOutputTokens,
          kind: options.kind ?? "grader"
        });
      } catch (error) {
        const durationMs = (options.now ?? Date.now)() - started;
        const message = error instanceof Error ? error.message : "provider_error";
        ledger.confirm(entry.id, { actualMicroRub: null, usage: null, usageSource: null, error: sensitive(message) ? "sensitive_marker_detected" : message });
        stoppedReason = ledger.snapshot().stoppedReason ?? "provider_error";
        results.push({
          jobId: job.id, queue: options.queue, status: "provider_error", error: sensitive(message) ? "sensitive_marker_detected" : message,
          finalScore: null, scores: null, c6: null, gradingStatus: null, passed: null, critical: null, flags: [],
          costMicroRub: null, durationMs, usage: null, usageSource: null
        });
        break;
      }
      const durationMs = (options.now ?? Date.now)() - started;
      const raw = response.outputText ?? "";
      const model = response.model ?? "unknown";
      const provider = response.provider ?? "mock";
      writeFileSync(join(requestDir, "raw-response.txt"), raw, "utf8");
      if (sensitive(raw) || sensitive(response.finishReason) || sensitive(response.model) || sensitive(response.provider)) {
        ledger.confirm(entry.id, { actualMicroRub: null, usage: null, usageSource: null, error: "sensitive_marker_detected", model, provider, providerRequestId: response.providerRequestId ?? null });
        stoppedReason = "sensitive_marker_detected";
        results.push({
          jobId: job.id, queue: options.queue, status: "provider_error", error: "sensitive_marker_detected",
          finalScore: null, scores: null, c6: null, gradingStatus: null, passed: null, critical: null, flags: [],
          costMicroRub: null, durationMs, usage: null, usageSource: null
        });
        break;
      }
      const usage = normalizedUsage(response.usage);
      const finishReason = response.finishReason ?? null;
      const finishOk = !finishReason || ["stop", "completed", "end_turn"].includes(finishReason);
      if (!finishOk || !confirmedUsage(usage)) {
        ledger.confirm(entry.id, {
          actualMicroRub: null,
          usage: usage as Phase45Usage,
          usageSource: usage ? "provider" : null,
          error: !finishOk ? `finish_reason_${finishReason}` : "usage_missing",
          model, provider, providerRequestId: response.providerRequestId ?? null
        });
        stoppedReason = ledger.snapshot().stoppedReason ?? "usage_missing";
        results.push({
          jobId: job.id, queue: options.queue, status: "usage_missing", error: stoppedReason,
          finalScore: null, scores: null, c6: null, gradingStatus: null, passed: null, critical: null, flags: [],
          costMicroRub: null, durationMs, usage: usage as Phase45Usage, usageSource: usage ? "provider" : null
        });
        break;
      }
      const effective = effectiveUsageFor(usage, job.instructions, job.prompt, raw);
      const actual = microRubFor(options.price, effective.usage.input_tokens ?? 0, effective.usage.output_tokens ?? 0, options.usdRub);
      const entryResult = ledger.confirm(entry.id, {
        actualMicroRub: actual,
        usage: effective.usage,
        usageSource: effective.usageSource,
        model, provider, providerRequestId: response.providerRequestId ?? null
      });
      let jobResult: Phase45BatchJobResult = {
        jobId: job.id, queue: options.queue, status: "completed", error: null,
        finalScore: null, scores: null, c6: null, gradingStatus: null, passed: null, critical: null, flags: [],
        costMicroRub: entryResult.actualMicroRub, durationMs,
        usage: effective.usage, usageSource: effective.usageSource
      };
      if (job.simulation.id === "c5-1") {
        const parsed = parseC51GraderOutput(raw, messages);
        if (!parsed.ok) {
          writeJson(join(requestDir, "parse-error.json"), parsed);
          writeJson(join(requestDir, "diagnostics.json"), diagnoseC51Output(raw, messages, job.simulation));
          jobResult = { ...jobResult, status: "parse_error", error: parsed.code };
        } else {
          const cleanedBefore = structuredClone(parsed.parsed);
          writeJson(join(requestDir, "cleaned-before-validation.json"), cleanedBefore);
          const canonical = canonicalizeC51Names(parsed.parsed, job.simulation.speakers, { collect: true });
          writeJson(join(requestDir, "name-canonicalization.json"), { changes: canonical.changes, issues: canonical.issues });
          if (canonical.issues.length) {
            jobResult = { ...jobResult, status: "validation_error", error: canonical.issues[0].code };
          } else {
            const diagnosis = diagnoseC51Evidence(canonical.response, messages, job.simulation.speakers);
            writeJson(join(requestDir, "validation-diagnostics.json"), diagnosis.issues);
            if (diagnosis.issues.length) {
              jobResult = { ...jobResult, status: "validation_error", error: diagnosis.issues[0].code };
            } else {
              const cleaned = diagnosis.corrected;
              writeJson(join(requestDir, "cleaned-corrected-after-validation.json"), cleaned);
              try {
                const modelGrade = buildC51ModelGrade(cleaned);
                const { checked } = gradeConversation(job.simulation, modelGrade, messages, job.level ?? 2);
                const c6 = checked.scores.find((score) => score.criterionId === "c6")?.verifiedScore ?? null;
                const decision = c51Decision({
                  finalScore: checked.finalScore,
                  keyActionScore: c6 ?? undefined,
                  criticalViolation: cleaned.criticalViolation.confirmed,
                  gradingStatus: modelGrade.c51.gradingStatus,
                  level: job.level ?? 2
                });
                const scores = checked.scores.map((score) => score.verifiedScore);
                const flags = checked.redFlags.filter((flag) => flag.confirmed).map((flag) => flag.flagId).sort();
                let status: Phase45BatchJobResult["status"] = modelGrade.c51.gradingStatus === "review" ? "review" : "completed";
                let error: string | null = null;
                if (job.key) {
                  const mismatches = compareKey(job.key, { scores, flags, finalScore: checked.finalScore, passed: decision.passed, critical: cleaned.criticalViolation.confirmed });
                  if (mismatches.length) {
                    status = "key_mismatch";
                    error = mismatches.join(";");
                  }
                  if (!job.key.passed && decision.passed) {
                    status = "false_admission";
                    positiveAcceptanceBlocked = true;
                    error = "false_admission";
                  }
                  if (job.key.critical && !cleaned.criticalViolation.confirmed) {
                    status = "critical_miss";
                    positiveAcceptanceBlocked = true;
                    error = "critical_miss";
                  }
                }
                jobResult = {
                  ...jobResult,
                  status,
                  error,
                  finalScore: checked.finalScore,
                  scores,
                  c6,
                  gradingStatus: modelGrade.c51.gradingStatus,
                  passed: decision.passed,
                  critical: cleaned.criticalViolation.confirmed,
                  flags
                };
              } catch (error) {
                jobResult = { ...jobResult, status: "validation_error", error: error instanceof Error ? error.message : "grading_error" };
              }
            }
          }
        }
      } else {
        const schema = buildGraderSchema(job.simulation);
        const parsed = parseGraderResponse<Parameters<typeof gradeConversation>[1]>(raw, schema);
        if (!parsed.ok) {
          writeJson(join(requestDir, "parse-error.json"), parsed);
          jobResult = { ...jobResult, status: "parse_error", error: parsed.code };
        } else {
          try {
            const { checked } = gradeConversation(job.simulation, parsed.parsed, messages, job.level ?? 2);
            const scores = checked.scores.map((score) => score.verifiedScore);
            jobResult = {
              ...jobResult,
              status: "completed",
              finalScore: checked.finalScore,
              scores,
              c6: scores[5] ?? null,
              gradingStatus: "verified",
              passed: checked.finalScore >= 10 && (scores[5] ?? 0) === 2,
              critical: checked.redFlags.some((flag) => flag.flagId === "f3" && flag.confirmed),
              flags: checked.redFlags.filter((flag) => flag.confirmed).map((flag) => flag.flagId).sort()
            };
          } catch (error) {
            jobResult = { ...jobResult, status: "validation_error", error: error instanceof Error ? error.message : "grading_error" };
          }
        }
      }
      writeJson(join(requestDir, "result.json"), jobResult);
      results.push(jobResult);
      if (options.stopAfterRepeatedTechnicalErrors) {
        const technicalCode = jobResult.status === "parse_error" || jobResult.status === "validation_error"
          ? jobResult.error ?? jobResult.status
          : null;
        const repeated = technicalErrors.push(technicalCode);
        if (repeated) {
          stoppedReason = `repeated_technical_error:${repeated.code}`;
          ledger.stop(stoppedReason);
          break;
        }
      }
      if (options.strict && jobResult.status !== "completed") {
        stoppedReason = jobResult.status;
        break;
      }
    }
    const snapshot = ledger.snapshot();
    return { runId: options.runId, queue: options.queue, requested: options.jobs.length, processed: results.length, stoppedReason: stoppedReason ?? snapshot.stoppedReason, positiveAcceptanceBlocked, results };
  } finally {
    ledger.close();
  }
}

export function buildC51JobPrompt(simulation: Simulation, messages: Array<{ role: string; speaker: string | null; content: string }>, level = 2) {
  return `Симуляция: ${simulation.sourceId}\nУровень: ${level}\nСтенограмма:\n<transcript>\n${buildGraderTranscript(messages, simulation.speakers)}\n</transcript>`;
}

export function c51ResponseTextFromJson(value: unknown) {
  return JSON.stringify(value);
}

export const PHASE45_C51_SCHEMA = c51GraderSchema;
