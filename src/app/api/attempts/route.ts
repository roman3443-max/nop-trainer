import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionStudent } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getSimulation } from "@/lib/content";
import { canStartLevel, getLevelStates } from "@/lib/progression";
import { PROGRESS_RULES_VERSION, keyActionDoneForAttempt } from "@/lib/key-action";
import { c51MetaFromPublicJson } from "@/lib/grading/c51-decision";
import { takeRateLimit } from "@/lib/rate-limit";
import { appConfig } from "@/lib/config";
import { certificationCooldownUntil, isCertificationSimulation } from "@/lib/certification";
import { parseCharacterReplies } from "@/lib/character-reply";
import { llmConfig } from "@/lib/llm";
import { promptVersionFor } from "@/lib/prompt-version";
import { planAttemptStart } from "@/lib/attempt-plan";

export const runtime = "nodejs";

function firstMessages(simulation: ReturnType<typeof getSimulation>) {
  if (!simulation.firstLine.trim()) {
    return [];
  }
  const replies = parseCharacterReplies(simulation.firstLine, simulation.speakers);
  const safeReplies = replies.length
    ? replies
    : [{ speaker: simulation.speakers[0] ?? null, content: simulation.firstLine }];
  return safeReplies.map((reply, index) => ({
    role: "character" as const,
    speaker: reply.speaker,
    content: reply.content,
    turn: index
  }));
}

const startAttemptSchema = z.object({
  simulationId: z.string().min(1),
  level: z.number().int().min(1).max(3),
  forceNew: z.boolean().optional()
});

export async function POST(request: NextRequest) {
  const student = await getSessionStudent(request);
  if (!student) {
    return NextResponse.json({ error: "Нужен вход." }, { status: 401 });
  }

  const parsed = startAttemptSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Проверьте симуляцию и уровень." }, { status: 400 });
  }

  let simulation;
  try {
    simulation = getSimulation(parsed.data.simulationId);
  } catch {
    return NextResponse.json({ error: "Симуляция не найдена." }, { status: 404 });
  }

  const previousAttempts = await prisma.attempt.findMany({
    where: { studentId: student.id, simulationId: simulation.id },
    select: {
      simulationId: true,
      level: true,
      finalScore: true,
      rawScore: true,
      penalty: true,
      gradedAt: true,
      startedAt: true,
      finishedAt: true,
      status: true,
      rulesVersion: true,
      grade: { select: { publicJson: true } },
      _count: { select: { messages: { where: { role: "student" } } } }
    }
  });
  const progressAttempts = previousAttempts.map((attempt) => ({
    ...attempt,
    studentMessageCount: attempt._count.messages,
    ...c51MetaFromPublicJson(attempt.grade?.publicJson),
    keyActionDone: keyActionDoneForAttempt({
      simulationId: simulation.id,
      rulesVersion: attempt.rulesVersion,
      publicJson: attempt.grade?.publicJson
    })
  }));
  const certificationProgressAttempts = progressAttempts.map((attempt) => ({
    ...attempt,
    criticalViolation: attempt.criticalViolation,
    gradingStatus: attempt.gradingStatus
  }));

  if (!canStartLevel(progressAttempts, simulation.id, parsed.data.level)) {
    const reason = getLevelStates(progressAttempts, simulation.id).find((level) => level.level === parsed.data.level)?.lockReason;
    return NextResponse.json({ error: reason ?? "Уровень пока закрыт." }, { status: 403 });
  }
  if (parsed.data.level === 3 && isCertificationSimulation(simulation.id)) {
    const cooldownUntil = certificationCooldownUntil(certificationProgressAttempts, simulation.id);
    if (cooldownUntil) {
      return NextResponse.json(
        { error: `Повтор аттестационной попытки доступен после ${cooldownUntil.toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" })}.` },
        { status: 403 }
      );
    }
  }

  const promptVersion = promptVersionFor(simulation, { roleLevel: parsed.data.level });
  const active = await prisma.attempt.findFirst({
    where: {
      studentId: student.id,
      simulationId: simulation.id,
      level: parsed.data.level,
      status: "active"
    }
  });
  const activeStudentMessageCount = active
    ? await prisma.message.count({ where: { attemptId: active.id, role: "student" } })
    : 0;
  const action = planAttemptStart({
    hasActive: Boolean(active),
    forceNew: Boolean(parsed.data.forceNew),
    activePromptVersion: active?.promptVersion,
    currentPromptVersion: promptVersion,
    studentMessageCount: activeStudentMessageCount
  });

  if (action === "resume" && active) {
    return NextResponse.json({ attemptId: active.id, resumed: true });
  }

  const needsNewAttempt = action === "new";

  if (needsNewAttempt) {
    const withinAttemptLimit = await takeRateLimit({
      scope: "attempts",
      key: student.id,
      window: "day",
      limit: appConfig.maxAttemptsPerDay
    });
    if (!withinAttemptLimit) {
      return NextResponse.json({ error: "Достигнут дневной лимит: 15 новых попыток. Возвращайтесь завтра." }, { status: 429 });
    }
  }

  const initialMessages = firstMessages(simulation);

  if (active && !needsNewAttempt) {
    // Старая попытка ещё не начата: обновляем сцену и первый ход под новый контент.
    const refreshActions = [
      prisma.message.deleteMany({ where: { attemptId: active.id } }),
      ...(initialMessages.length
        ? [
            prisma.message.createMany({
              data: initialMessages.map((message) => ({ ...message, attemptId: active.id }))
            })
          ]
        : []),
      prisma.attempt.update({
        where: { id: active.id },
        data: { promptVersion, roleModel: llmConfig.roleModel, inFlight: false, inFlightAt: null }
      })
    ];
    await prisma.$transaction(refreshActions);
    return NextResponse.json({ attemptId: active.id, resumed: true });
  }

  const createData = {
    studentId: student.id,
    simulationId: simulation.id,
    sourceSimulationId: simulation.sourceId,
    level: parsed.data.level,
    isCertification: parsed.data.level === 3 && isCertificationSimulation(simulation.id),
    promptVersion,
    rulesVersion: PROGRESS_RULES_VERSION,
    roleModel: llmConfig.roleModel,
    ...(initialMessages.length ? { messages: { create: initialMessages } } : {})
  };

  if (active && needsNewAttempt) {
    // Пользователь начал заново или контент сменился после реплик: закрытие и создание атомарны.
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
