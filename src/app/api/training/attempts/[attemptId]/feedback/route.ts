import { promptVersionFor } from "@/lib/prompt-version";
import { NextResponse, type NextRequest } from "next/server";
import { getSessionStudent } from "@/lib/auth";
import { appConfig } from "@/lib/config";
import { getSimulation } from "@/lib/content";
import { prisma } from "@/lib/db";
import { costForModel, providerForModel } from "@/lib/llm-cost";
import { llmConfig } from "@/lib/llm";
import { buildTrainingFeedbackIndex, TRAINING_FEEDBACK_VERSION } from "@/lib/training-feedback";
import { generateTrainingFeedback } from "@/lib/training-feedback-generator";
import { readTrainingFeedback, writeTrainingFeedback } from "@/lib/training-feedback-store";
import { assertTrainingDatabase, pilotOnly } from "@/lib/training-db";
import { trainingBudgetStatus, trainingBudgetUserMessage } from "@/lib/training-live-budget";

export const runtime = "nodejs";
export const maxDuration = 60;

const inFlightStaleMs = 2 * 60 * 1000;

type Props = { params: Promise<{ attemptId: string }> };

export async function POST(request: NextRequest, { params }: Props) {
  try {
    await assertTrainingDatabase();
  } catch {
    return NextResponse.json({ error: "Тренировочный контур недоступен." }, { status: 503 });
  }
  const student = await getSessionStudent(request);
  if (!student) return NextResponse.json({ error: "Нужен вход." }, { status: 401 });
  const { attemptId } = await params;
  const attempt = await prisma.attempt.findFirst({
    where: { id: attemptId, studentId: student.id },
    include: { messages: { orderBy: [{ turn: "asc" }, { createdAt: "asc" }, { id: "asc" }] } }
  });
  if (!attempt) return NextResponse.json({ error: "Попытка не найдена." }, { status: 404 });
  const existing = readTrainingFeedback(attempt.id);
  if (existing) return NextResponse.json({ feedback: existing });
  if (pilotOnly() && attempt.level !== 1) return NextResponse.json({error: "В пилоте доступен только первый уровень."}, {status: 403});
  const simulation = getSimulation(attempt.simulationId);
  if (process.env.TRAINING_MODE === "1" && attempt.promptVersion !== promptVersionFor(simulation, {roleLevel: attempt.level})) {
    return NextResponse.json({ error: "Версия тренировки изменилась. Начните новую попытку с актуальными правилами.", studentMessageSaved: false }, {status: 409});
  }
  if (attempt.status !== "finished" && attempt.status !== "grading_failed") {
    return NextResponse.json({ error: attempt.status === "active" ? "Сначала завершите диалог через СТОП." : "Попытка закрыта." }, { status: 409 });
  }
  const studentMessages = attempt.messages.filter((message) => message.role === "student");
  if (studentMessages.length < appConfig.minStudentMessagesForGrading) {
    return NextResponse.json({ error: `Для разбора нужно минимум ${appConfig.minStudentMessagesForGrading} реплик НОП.` }, { status: 409 });
  }
  if (attempt.inFlight && Date.now() - (attempt.inFlightAt?.getTime() ?? 0) < inFlightStaleMs) {
    return NextResponse.json({ error: "Разбор уже формируется." }, { status: 409 });
  }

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
  if (!claimed.count) return NextResponse.json({ error: "Разбор уже формируется." }, { status: 409 });


  const { indexed, stopIndex } = buildTrainingFeedbackIndex(attempt.messages);
  try {
    const result = await generateTrainingFeedback({
      simulation,
      attemptId: attempt.id,
      level: attempt.level,
      indexed,
      stopPresent: stopIndex >= 0
    });
    const cost = costForModel(result.model, result.usage ?? undefined);
    try {
      await prisma.llmCall.create({
        data: {
          attemptId: attempt.id,
          type: "grader",
          provider: result.provider || providerForModel(result.model) || llmConfig.provider,
          model: result.model,
          promptTokens: result.usage?.input_tokens ?? null,
          outputTokens: result.usage?.output_tokens ?? null,
          totalTokens: result.usage?.total_tokens ?? null,
          costMicroUsd: cost.microUsd,
          costRubMicro: cost.microRub,
          usageSource: result.usageSource,
          durationMs: result.durationMs,
          error: result.ok ? undefined : result.error
        }
      });
    } catch {
      // The dialogue and the feedback file are more important than the audit row.
    }
    if (!result.ok) {
      const budgetMessage = trainingBudgetUserMessage(result.error);
      return NextResponse.json({
        error: budgetMessage ?? "Разбор пока недоступен. Диалог сохранён, можно повторить разбор.",
        code: result.error,
        unavailable: true
      }, { status: budgetMessage ? trainingBudgetStatus(result.error) : 502 });
    }
    const file = {
      version: TRAINING_FEEDBACK_VERSION,
      attemptId: attempt.id,
      createdAt: new Date().toISOString(),
      sources: indexed,
      feedback: result.feedback
    } as const;
    writeTrainingFeedback(attempt.id, file);
    return NextResponse.json({ feedback: file });
  } finally {
    await prisma.attempt.updateMany({
      where: { id: attempt.id, inFlight: true, inFlightAt: lockAt },
      data: { inFlight: false, inFlightAt: null }
    }).catch(() => undefined);
  }
}
