import { ownerTraining } from "@/lib/owner-training";
import { NextResponse, type NextRequest } from "next/server";
import { getSessionStudent } from "@/lib/auth";
import { appConfig } from "@/lib/config";
import { getSimulation } from "@/lib/content";
import { prisma } from "@/lib/db";
import { PROGRESS_RULES_VERSION } from "@/lib/key-action";
import { llmConfig } from "@/lib/llm";
import { promptVersionFor } from "@/lib/prompt-version";
import { takeRateLimit } from "@/lib/rate-limit";
import { assertTrainingDatabase, pilotOnly } from "@/lib/training-db";

export const runtime = "nodejs";

type Props = { params: Promise<{ attemptId: string }> };

/**
 * Starts a separate active attempt from the pre-STOP history of a finished
 * attempt. The old attempt, its messages, feedback and promptVersion are not
 * modified. The new attempt receives the current prompt fingerprint.
 */
export async function POST(request: NextRequest, { params }: Props) {
  try {
    await assertTrainingDatabase();
  } catch {
    return NextResponse.json({ error: "Тренировочный контур недоступен." }, { status: 503 });
  }
  const student = await getSessionStudent(request);
  if (!student) return NextResponse.json({ error: "Нужен вход." }, { status: 401 });
  const { attemptId } = await params;
  const source = await prisma.attempt.findFirst({
    where: { id: attemptId, studentId: student.id },
    include: { messages: { orderBy: [{ turn: "asc" }, { createdAt: "asc" }, { id: "asc" }] } }
  });
  if (!source) return NextResponse.json({ error: "Попытка не найдена." }, { status: 404 });
  if (pilotOnly() && source.level !== 1) return NextResponse.json({error: "В пилоте доступен только первый уровень."}, {status: 403});
  if (source.status !== "finished" && source.status !== "grading_failed") {
    return NextResponse.json({ error: "Продолжить можно только завершённую тренировочную попытку." }, { status: 409 });
  }

  const stopIndex = source.messages.findIndex((message) => message.role === "system" && message.content.trim().toUpperCase() === "СТОП");
  const beforeStop = stopIndex >= 0 ? source.messages.slice(0, stopIndex) : source.messages;
  const copied = beforeStop.filter((message) => message.role === "student" || message.role === "character");
  if (!copied.length) {
    return NextResponse.json({ error: "В попытке нет реплик для продолжения." }, { status: 409 });
  }
  const withinAttemptLimit = ownerTraining() || await takeRateLimit({
    scope: "training_attempts",
    key: student.id,
    window: "day",
    limit: appConfig.maxAttemptsPerDay
  });
  if (!withinAttemptLimit) {
    return NextResponse.json({ error: "Достигнут дневной лимит тренировочных попыток. Возвращайтесь завтра." }, { status: 429 });
  }

  const simulation = getSimulation(source.simulationId);
  const attempt = await prisma.attempt.create({
    data: {
      studentId: student.id,
      simulationId: source.simulationId,
      sourceSimulationId: source.sourceSimulationId,
      level: source.level,
      isCertification: false,
      promptVersion: promptVersionFor(simulation, { roleLevel: source.level }),
      rulesVersion: PROGRESS_RULES_VERSION,
      roleModel: llmConfig.roleModel,
      messages: {
        create: copied.map((message) => ({
          role: message.role,
          speaker: message.role === "character" ? message.speaker : null,
          content: message.content,
          turn: message.turn
        }))
      }
    }
  });

  return NextResponse.json({
    attemptId: attempt.id,
    continuedFrom: source.id,
    simulationId: source.simulationId,
    level: source.level,
    promptVersion: attempt.promptVersion,
    copiedMessages: copied.length,
    oldAttemptPreserved: true
  }, { status: 201 });
}
