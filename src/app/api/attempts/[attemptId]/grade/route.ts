import { NextResponse, type NextRequest } from "next/server";
import type { Prisma } from "@prisma/client";
import { zodTextFormat } from "openai/helpers/zod";
import { getSessionStudent } from "@/lib/auth";
import { appConfig } from "@/lib/config";
import { getGraderPrompt, getSimulation } from "@/lib/content";
import { prisma } from "@/lib/db";
import { toPublicGrade } from "@/lib/grade-visibility";
import { evidenceInstructions, gradeConversation } from "@/lib/evidence";
import { buildGraderSchema, describeGraderSchema } from "@/lib/grader-schema";
import { createChatGraderResponse, getLlmUserMessage, getMissingLlmKeyMessage, getOpenAIClient, hasLlmKey, llmConfig } from "@/lib/llm";
import { costForModel, effectiveUsageFor, providerForModel } from "@/lib/llm-cost";
import { hasDailyTokenBudget, takeRateLimit } from "@/lib/rate-limit";
import { earnedBadgeIds } from "@/lib/achievements";
import { classifyEvidenceError, classifyProviderError, parseGraderResponse, type GraderDiagnosticCode } from "@/lib/grader-diagnostics";
import { c51Decision, c51MetaFromPublicJson } from "@/lib/grading/c51-decision";
import { buildC51GraderSchema, describeC51GraderSchema, type C51Response } from "@/lib/grading/c51-schema";
import { c51CriticalConfirmed, validateC51Evidence } from "@/lib/grading/c51-evidence";
import { buildC51ModelGrade } from "@/lib/grading/c51-rules";
import { buildGraderTranscript } from "@/lib/grading/transcript";
import { canonicalizeC51Names, C51NameError, type C51NameChange } from "@/lib/grading/c51-names";
import { parseC51GraderOutput } from "@/lib/grading/c51-compact";

export const runtime = "nodejs";
export const maxDuration = 60;

const inFlightStaleMs = 2 * 60 * 1000;
const graderTimeoutMs = 25_000;

type GraderUsage = { input_tokens?: number; output_tokens?: number; total_tokens?: number };

class GraderParseError extends Error {
  usage: GraderUsage;
  usageSource: "provider" | "estimated";
  model: string;
  code: GraderDiagnosticCode;
  diagnostic?: unknown;

  constructor(
    message: string,
    usage: GraderUsage,
    usageSource: "provider" | "estimated",
    model: string,
    code: GraderDiagnosticCode,
    diagnostic?: unknown
  ) {
    super(message);
    this.name = "GraderParseError";
    this.usage = usage;
    this.usageSource = usageSource;
    this.model = model;
    this.code = code;
    this.diagnostic = diagnostic;
  }
}

function canonicalizeC51Response(
  parsed: C51Response,
  speakers: string[],
  usage: GraderUsage,
  usageSource: "provider" | "estimated",
  model: string
): { response: C51Response; changes: C51NameChange[] } {
  try {
    const result = canonicalizeC51Names(parsed, speakers);
    return { response: result.response, changes: result.changes };
  } catch (error) {
    if (error instanceof C51NameError) {
      throw new GraderParseError(error.message, usage, usageSource, model, "invalid_score_evidence", {
        code: error.code,
        path: error.issue.path,
        value: error.issue.value,
        candidates: error.issue.candidates
      });
    }
    throw error;
  }
}

type Props = {
  params: Promise<{ attemptId: string }>;
};

function jsonValue(value: unknown) {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

async function releaseAttempt(attemptId: string, lockAt: Date) {
  await prisma.attempt
    .updateMany({
      where: { id: attemptId, inFlight: true, inFlightAt: lockAt },
      data: { inFlight: false, inFlightAt: null }
    })
    .catch(() => undefined);
}

async function awardBadges(studentId: string) {
  try {
    const allAttempts = await prisma.attempt.findMany({
      where: { studentId },
      select: { simulationId: true, level: true, status: true, rawScore: true, penalty: true, finalScore: true, gradedAt: true, grade: { select: { publicJson: true } } }
    });
    const earned = earnedBadgeIds(allAttempts.map((attempt) => ({
      ...attempt,
      ...c51MetaFromPublicJson(attempt.grade?.publicJson)
    })));
    if (earned.size) {
      await prisma.studentBadge.createMany({
        data: [...earned].map((badgeId) => ({ studentId, badgeId })),
        skipDuplicates: true
      });
    }
  } catch {
    // Бейджи не должны отменять уже сохранённый разбор.
  }
}

async function callGrader(input: {
  simulation: ReturnType<typeof getSimulation>;
  level: number;
  transcript: string;
  messages: Array<{ role: string; speaker: string | null; content: string; turn: number }>;
}) {
  const isC51 = input.simulation.id === "c5-1";
  const schema = isC51 ? buildC51GraderSchema() : buildGraderSchema(input.simulation);
  const schemaDescription = isC51 ? describeC51GraderSchema(input.simulation) : describeGraderSchema(input.simulation);
  const instructions = `${getGraderPrompt()}

${input.simulation.graderRubric}

${schemaDescription}

${evidenceInstructions(input.simulation.id)}`;
  const prompt = `Симуляция: ${input.simulation.sourceId}
Уровень: ${input.level}
Стенограмма:
<transcript>
${input.transcript}
</transcript>`;
  if (llmConfig.provider !== "openai") {
    let response: Awaited<ReturnType<typeof createChatGraderResponse>>;
    try {
      response = await createChatGraderResponse({
        instructions,
        prompt,
        maxOutputTokens: appConfig.graderMaxOutputTokens,
        jsonSchema: schema
      });
    } catch (error) {
      if (error instanceof Error) {
        (error as Error & { graderCode?: GraderDiagnosticCode }).graderCode = classifyProviderError(error);
      }
      throw error;
    }
    const actualModel = response.model || llmConfig.graderModel;
    if (!response.outputText) {
      const effective = effectiveUsageFor(response.usage, instructions, prompt, "");
      throw new GraderParseError(
        "Provider returned empty content.",
        effective.usage,
        effective.usageSource,
        actualModel,
        "empty_response"
      );
    }
    const effective = effectiveUsageFor(response.usage, instructions, prompt, response.outputText);
    const parsed = isC51
      ? parseC51GraderOutput(response.outputText, input.messages)
      : parseGraderResponse<ReturnType<typeof schema.parse>>(response.outputText, schema);
    if (!parsed.ok) {
      throw new GraderParseError(
        parsed.safeReason,
        effective.usage,
        effective.usageSource,
        actualModel,
        parsed.code,
        { code: parsed.code, safeReason: parsed.safeReason, jsonError: parsed.jsonError, issues: parsed.issues }
      );
    }
    const canonical = isC51
      ? canonicalizeC51Response(parsed.parsed as C51Response, input.simulation.speakers, effective.usage, effective.usageSource, actualModel)
      : { response: parsed.parsed, changes: [] };
    return {
      parsed: canonical.response,
      nameCanonicalization: canonical.changes,
      modelInfo: {
        id: response.id,
        model: actualModel,
        provider: providerForModel(actualModel) ?? llmConfig.provider,
        usage: effective.usage,
        usageSource: effective.usageSource
      }
    };
  }
  const response = await getOpenAIClient().responses.create(
    {
      model: llmConfig.graderModel,
      instructions,
      input: prompt,
      max_output_tokens: appConfig.graderMaxOutputTokens,
      temperature: 0.2,
      text: {
        format: zodTextFormat(schema, "grader_result")
      }
    },
    { timeout: graderTimeoutMs }
  );
  const outputText = response.output_text;
  const usage = response.usage
    ? {
        input_tokens: response.usage.input_tokens,
        output_tokens: response.usage.output_tokens,
        total_tokens: response.usage.total_tokens
      }
    : null;
  const actualModel = response.model || llmConfig.graderModel;
  const effective = effectiveUsageFor(usage, instructions, prompt, outputText ?? "");
  if (!outputText) {
    throw new GraderParseError(
      "Provider returned empty content.",
      effective.usage,
      effective.usageSource,
      actualModel,
      "empty_response"
    );
  }
  const parsed = isC51
    ? parseC51GraderOutput(outputText, input.messages)
    : parseGraderResponse<ReturnType<typeof schema.parse>>(outputText, schema);
  if (!parsed.ok) {
    throw new GraderParseError(
      parsed.safeReason,
      effective.usage,
      effective.usageSource,
      actualModel,
      parsed.code,
      { code: parsed.code, safeReason: parsed.safeReason, jsonError: parsed.jsonError, issues: parsed.issues }
    );
  }
  const canonical = isC51
    ? canonicalizeC51Response(parsed.parsed as C51Response, input.simulation.speakers, effective.usage, effective.usageSource, actualModel)
    : { response: parsed.parsed, changes: [] };
  return {
    parsed: canonical.response,
    nameCanonicalization: canonical.changes,
    modelInfo: {
      id: response.id,
      model: actualModel,
      provider: providerForModel(actualModel) ?? llmConfig.provider,
      usage: effective.usage,
      usageSource: effective.usageSource
    }
  };
}

async function recordGraderCall(input: {
  attemptId: string;
  usage: GraderUsage | null;
  usageSource: string;
  model: string;
  durationMs: number;
  error: string;
}) {
  const cost = costForModel(input.model, input.usage);
  await prisma.llmCall.create({
    data: {
      attemptId: input.attemptId,
      type: "grader",
      provider: providerForModel(input.model) ?? llmConfig.provider,
      model: input.model,
      durationMs: input.durationMs,
      promptTokens: input.usage?.input_tokens ?? null,
      outputTokens: input.usage?.output_tokens ?? null,
      totalTokens: input.usage?.total_tokens ?? null,
      costMicroUsd: cost.microUsd,
      costRubMicro: cost.microRub,
      usageSource: input.usageSource,
      error: input.error
    }
  });
}

export async function POST(request: NextRequest, { params }: Props) {
  const student = await getSessionStudent(request);
  if (!student) {
    return NextResponse.json({ error: "Нужен вход." }, { status: 401 });
  }

  const { attemptId } = await params;
  const attempt = await prisma.attempt.findFirst({
    where: { id: attemptId, studentId: student.id },
    include: { messages: { orderBy: [{ turn: "asc" }, { createdAt: "asc" }, { id: "asc" }] } }
  });
  if (!attempt) {
    return NextResponse.json({ error: "Попытка не найдена." }, { status: 404 });
  }
  if (attempt.status !== "finished" && attempt.status !== "grading_failed") {
    return NextResponse.json(
      { error: attempt.status === "graded" ? "Разбор уже готов." : "Сначала завершите попытку." },
      { status: 409 }
    );
  }

  const studentMessages = attempt.messages.filter((message) => message.role === "student");
  if (studentMessages.length < appConfig.minStudentMessagesForGrading) {
    return NextResponse.json({ error: "Разбор доступен после 6 реплик НОП." }, { status: 409 });
  }
  if (!hasLlmKey()) {
    return NextResponse.json(
      { error: getMissingLlmKeyMessage() },
      { status: 503 }
    );
  }
  if (!(await hasDailyTokenBudget())) {
    return NextResponse.json({ error: "На сегодня исчерпан общий лимит токенов тренажёра. Попробуйте завтра." }, { status: 429 });
  }
  const withinGradeLimit = await takeRateLimit({
    scope: "grades",
    key: student.id,
    window: "hour",
    limit: appConfig.maxGradesPerHour
  });
  if (!withinGradeLimit) {
    return NextResponse.json({ error: "Достигнут лимит разборов: 5 за час. Попробуйте немного позже." }, { status: 429 });
  }

  const simulation = getSimulation(attempt.simulationId);
  const transcript = buildGraderTranscript(attempt.messages, simulation.speakers);
  const gradingStartedAt = Date.now();
  let lastError = "grading_failed";
  let userError = "Не удалось получить разбор. Диалог сохранён, попробуйте повторить разбор.";
  const attemptDurationsMs: number[] = [];
  let lastAttemptDurationMs = 0;

  // Один разбор на попытку: второй параллельный запрос получает 409.
  const lockAt = new Date();
  const claimed = await prisma.attempt.updateMany({
    where: {
      id: attempt.id,
      studentId: student.id,
      status: { in: ["finished", "grading_failed"] },
      OR: [{ inFlight: false }, { inFlightAt: null }, { inFlightAt: { lt: new Date(Date.now() - inFlightStaleMs) } }]
    },
    data: { inFlight: true, inFlightAt: lockAt }
  });
  if (!claimed.count) {
    return NextResponse.json({ error: "Разбор уже выполняется." }, { status: 409 });
  }

  let recordedLastCall = false;
  try {
    for (let tryIndex = 0; tryIndex < 2; tryIndex += 1) {
      recordedLastCall = false;
      const attemptStartedAt = Date.now();
      let result: Awaited<ReturnType<typeof callGrader>>;
      try {
        result = await callGrader({ simulation, level: attempt.level, transcript, messages: attempt.messages });
      } catch (error) {
        const attemptDurationMs = Date.now() - attemptStartedAt;
        attemptDurationsMs.push(attemptDurationMs);
        lastAttemptDurationMs = attemptDurationMs;
        if (error instanceof GraderParseError) {
          lastError = error.code;
          await recordGraderCall({
            attemptId: attempt.id,
            usage: error.usage,
            usageSource: error.usageSource,
            model: error.model,
            durationMs: attemptDurationMs,
            error: lastError
          });
          recordedLastCall = true;
        } else {
          lastError = (error as { graderCode?: GraderDiagnosticCode }).graderCode ?? classifyProviderError(error);
        }
        userError = getLlmUserMessage(error, userError);
        continue;
      }
      lastAttemptDurationMs = Date.now() - attemptStartedAt;
      attemptDurationsMs.push(lastAttemptDurationMs);

      let evidence: ReturnType<typeof gradeConversation>;
      try {
        if (simulation.id === "c5-1") {
          const c51Response = result.parsed as C51Response;
          validateC51Evidence(c51Response, attempt.messages, simulation.speakers);
          const c51Model = buildC51ModelGrade(c51Response);
          evidence = gradeConversation(simulation, c51Model, attempt.messages, attempt.level);
          const c51 = c51Model.c51;
          const keyScore = evidence.checked.scores.find((score) => score.criterionId === "c6")?.verifiedScore;
          const decision = c51Decision({
            finalScore: evidence.checked.finalScore,
            keyActionScore: keyScore,
            criticalViolation: c51CriticalConfirmed(c51Response),
            gradingStatus: c51.gradingStatus,
            level: attempt.level
          });
          const checkedWithC51 = evidence.checked as typeof evidence.checked & {
            criticalViolation?: boolean;
            gradingStatus?: "verified" | "review";
            c51?: typeof c51 & { decision: typeof decision };
          };
          checkedWithC51.criticalViolation = decision.criticalViolation;
          checkedWithC51.gradingStatus = decision.gradingStatus;
          checkedWithC51.c51 = { ...c51, decision };
          if (!decision.passed && checkedWithC51.recommendation === "next_level") checkedWithC51.recommendation = "same_level";
        } else {
          evidence = gradeConversation(simulation, result.parsed as Parameters<typeof gradeConversation>[1], attempt.messages, attempt.level);
        }
      } catch (error) {
        lastError = classifyEvidenceError(error);
        userError = getLlmUserMessage(error, userError);
        await recordGraderCall({
          attemptId: attempt.id,
          usage: result.modelInfo.usage,
          usageSource: result.modelInfo.usageSource,
          model: result.modelInfo.model,
          durationMs: lastAttemptDurationMs,
          error: lastError
        });
        recordedLastCall = true;
        continue;
      }

      const { checked, audit } = evidence;
      let publicGrade: ReturnType<typeof toPublicGrade>;
      let rawJson: Prisma.InputJsonValue;
      let publicJson: Prisma.InputJsonValue;
      let modelJson: Prisma.InputJsonValue;
      try {
        publicGrade = toPublicGrade(checked, { level: attempt.level, isCertification: attempt.isCertification });
        rawJson = jsonValue({ ...checked, evidence: audit });
        publicJson = jsonValue(publicGrade);
        modelJson = jsonValue({
          ...result.modelInfo,
          nameCanonicalization: result.nameCanonicalization ?? [],
          gradingDurationMs: Date.now() - gradingStartedAt,
          attemptDurationsMs: [...attemptDurationsMs, Date.now() - attemptStartedAt]
        });
      } catch {
        lastError = "grade_persistence_failed";
        userError = "Не удалось сохранить разбор. Попробуйте ещё раз.";
        continue;
      }

      const cost = costForModel(result.modelInfo.model, result.modelInfo.usage);
      try {
        await prisma.$transaction(async (tx) => {
          // Сначала атомарно подтверждаем владение блокировкой и меняем статус.
          // Опоздавший обработчик не сможет перезаписать более новый разбор.
          const owned = await tx.attempt.updateMany({
            where: {
              id: attempt.id,
              studentId: student.id,
              status: { in: ["finished", "grading_failed"] },
              inFlight: true,
              inFlightAt: lockAt
            },
            data: {
              status: "graded",
              gradedAt: new Date(),
              rawScore: checked.rawScore,
              penalty: checked.penalty,
              finalScore: checked.finalScore,
              band: checked.band,
              graderModel: llmConfig.graderModel,
              inFlight: false,
              inFlightAt: null
            }
          });
          if (!owned.count) {
            throw new Error("attempt_lock_lost");
          }
          await tx.grade.upsert({
            where: { attemptId: attempt.id },
            create: {
              attemptId: attempt.id,
              rawJson,
              publicJson,
              modelJson
            },
            update: {
              rawJson,
              publicJson,
              modelJson
            }
          });
          await tx.llmCall.create({
            data: {
              attemptId: attempt.id,
              type: "grader",
              provider: result.modelInfo.provider,
              model: result.modelInfo.model,
              durationMs: lastAttemptDurationMs,
              promptTokens: result.modelInfo.usage?.input_tokens ?? null,
              outputTokens: result.modelInfo.usage?.output_tokens ?? null,
              totalTokens: result.modelInfo.usage?.total_tokens ?? null,
              costMicroUsd: cost.microUsd,
              costRubMicro: cost.microRub,
              usageSource: result.modelInfo.usageSource
            }
          });
        });
      } catch (error) {
        if (error instanceof Error && error.message === "attempt_lock_lost") {
          lastError = "grading_lock_lost";
          userError = "Разбор уже выполняется другим запросом. Обновите страницу.";
          break;
        }
        lastError = "grade_persistence_failed";
        userError = "Не удалось сохранить разбор. Диалог сохранён, попробуйте ещё раз.";
        continue;
      }

      await awardBadges(student.id);
      return NextResponse.json({ grade: publicGrade });
    }

    await prisma.$transaction(async (tx) => {
      const owned = await tx.attempt.updateMany({
        where: {
          id: attempt.id,
          studentId: student.id,
          status: { in: ["finished", "grading_failed"] },
          inFlight: true,
          inFlightAt: lockAt
        },
        data: { status: "grading_failed", inFlight: false, inFlightAt: null }
      });
      if (!owned.count) {
        return;
      }
      if (!recordedLastCall) {
        await tx.llmCall.create({
          data: {
            attemptId: attempt.id,
            type: "grader",
            provider: providerForModel(llmConfig.graderModel) ?? llmConfig.provider,
            model: llmConfig.graderModel,
            usageSource: "error",
            durationMs: lastAttemptDurationMs,
            error: lastError
          }
        });
      }
    });
    return NextResponse.json({ error: userError }, { status: 502 });
  } finally {
    await releaseAttempt(attempt.id, lockAt);
  }
}
