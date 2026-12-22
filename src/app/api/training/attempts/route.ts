import { ownerTraining } from "@/lib/owner-training";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionStudent } from "@/lib/auth";
import { appConfig } from "@/lib/config";
import { getSimulation } from "@/lib/content";
import { prisma } from "@/lib/db";
import { parseCharacterReplies } from "@/lib/character-reply";
import { llmConfig } from "@/lib/llm";
import { promptVersionFor } from "@/lib/prompt-version";
import { PROGRESS_RULES_VERSION } from "@/lib/key-action";
import { takeRateLimit } from "@/lib/rate-limit";
import { assertTrainingDatabase, pilotOnly } from "@/lib/training-db";

export const runtime = "nodejs";

const startSchema = z.object({
  simulationId: z.string().min(1),
  level: z.number().int().min(1).max(3),
  forceNew: z.boolean().optional()
});

function firstMessages(simulation: ReturnType<typeof getSimulation>) {
  if (!simulation.firstLine.trim()) return [];
  const replies = parseCharacterReplies(simulation.firstLine, simulation.speakers);
  const safeReplies = replies.length ? replies : [{ speaker: simulation.speakers[0] ?? null, content: simulation.firstLine }];
  return safeReplies.map((reply, index) => ({
    role: "character" as const,
    speaker: reply.speaker,
    content: reply.content,
    turn: index
  }));
}

export async function POST(request: NextRequest) {
  try {
    await assertTrainingDatabase();
  } catch {
    return NextResponse.json({ error: "Тренировочный контур недоступен: проверьте изолированную БД." }, { status: 503 });
  }
  const student = await getSessionStudent(request);
  if (!student) return NextResponse.json({ error: "Нужен вход." }, { status: 401 });
  const parsed = startSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Проверьте сценарий и уровень." }, { status: 400 });

  if (pilotOnly() && parsed.data.level !== 1) return NextResponse.json({error: "В пилоте доступен только первый уровень."}, {status: 403});
  let simulation;
  try {
    simulation = getSimulation(parsed.data.simulationId);
  } catch {
    return NextResponse.json({ error: "Сценарий не найден." }, { status: 404 });
  }

  const active = await prisma.attempt.findFirst({
    where: {
      studentId: student.id,
      simulationId: simulation.id,
      level: parsed.data.level,
      status: "active"
    }
  });

  if (active && !parsed.data.forceNew) {
    if (active.promptVersion !== promptVersionFor(simulation, { roleLevel: parsed.data.level })) {
      return NextResponse.json({ stale: true, error: "Версия изменилась. Начните новую попытку. История сохранится." }, {status: 409});
    }
    return NextResponse.json({ attemptId: active.id, resumed: true });
  }

  const withinAttemptLimit = ownerTraining() || await takeRateLimit({
    scope: "training_attempts",
    key: student.id,
    window: "day",
    limit: appConfig.maxAttemptsPerDay
  });
  if (!withinAttemptLimit) {
    return NextResponse.json({ error: "Достигнут дневной лимит новых тренировочных попыток. Возвращайтесь завтра." }, { status: 429 });
  }

  const initialMessages = firstMessages(simulation);
  const createData = {
    studentId: student.id,
    simulationId: simulation.id,
    sourceSimulationId: simulation.sourceId,
    level: parsed.data.level,
    isCertification: false,
    promptVersion: promptVersionFor(simulation, { roleLevel: parsed.data.level }),
    rulesVersion: PROGRESS_RULES_VERSION,
    roleModel: llmConfig.roleModel,
    ...(initialMessages.length ? { messages: { create: initialMessages } } : {})
  };

  if (active) {
    const [, created] = await prisma.$transaction([
      prisma.attempt.update({
        where: { id: active.id },
        data: { status: "abandoned", finishedAt: new Date(), inFlight: false, inFlightAt: null }
      }),
      prisma.attempt.create({ data: createData })
    ]);
    return NextResponse.json({ attemptId: created.id, resumed: false }, { status: 201 });
  }

  const attempt = await prisma.attempt.create({ data: createData });
  return NextResponse.json({ attemptId: attempt.id, resumed: false }, { status: 201 });
}
