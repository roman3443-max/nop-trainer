import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionStudent } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getSimulation } from "@/lib/content";
import { canStartLevel, levelLockReason } from "@/lib/progression";
import { takeRateLimit } from "@/lib/rate-limit";
import { appConfig } from "@/lib/config";
import { certificationCooldownUntil, isCertificationSimulation } from "@/lib/certification";
import { parseCharacterReplies } from "@/lib/character-reply";
import { llmConfig } from "@/lib/llm";
import { promptVersionFor } from "@/lib/prompt-version";

export const runtime = "nodejs";

function firstMessages(simulation: ReturnType<typeof getSimulation>) {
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
      _count: { select: { messages: { where: { role: "student" } } } }
    }
  });
  const certificationAttempts = previousAttempts.map(({ _count, ...attempt }) => ({
    ...attempt,
    studentMessageCount: _count.messages
  }));

  if (!canStartLevel(previousAttempts, simulation.id, parsed.data.level)) {
    return NextResponse.json({ error: levelLockReason(parsed.data.level) }, { status: 403 });
  }
  if (parsed.data.level === 3 && isCertificationSimulation(simulation.id)) {
    const cooldownUntil = certificationCooldownUntil(certificationAttempts, simulation.id);
    if (cooldownUntil) {
      return NextResponse.json(
        { error: `Повтор аттестационной попытки доступен после ${cooldownUntil.toLocaleDateString("ru-RU", { timeZone: "Europe/Moscow" })}.` },
        { status: 403 }
      );
    }
  }

  const promptVersion = promptVersionFor(simulation);
  const active = await prisma.attempt.findFirst({
    where: {
      studentId: student.id,
      simulationId: simulation.id,
      level: parsed.data.level,
      status: "active"
    }
  });
  if (active && !parsed.data.forceNew && active.promptVersion === promptVersion) {
    return NextResponse.json({ attemptId: active.id, resumed: true });
  }

  const activeStudentMessageCount = active
    ? await prisma.message.count({ where: { attemptId: active.id, role: "student" } })
    : 0;
  const needsNewAttempt = Boolean(active && (parsed.data.forceNew || activeStudentMessageCount > 0));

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

  if (active && !needsNewAttempt) {
    // Старая попытка ещё не начата: обновляем сцену и первый ход под новый контент.
    await prisma.$transaction([
      prisma.message.deleteMany({ where: { attemptId: active.id } }),
      prisma.message.createMany({
        data: firstMessages(simulation).map((message) => ({ ...message, attemptId: active.id }))
      }),
      prisma.attempt.update({
        where: { id: active.id },
        data: { promptVersion, roleModel: llmConfig.roleModel, inFlight: false, inFlightAt: null }
      })
    ]);
    return NextResponse.json({ attemptId: active.id, resumed: true });
  }

  if (!active) {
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

  const createData = {
    studentId: student.id,
    simulationId: simulation.id,
    sourceSimulationId: simulation.sourceId,
    level: parsed.data.level,
    isCertification: parsed.data.level === 3 && isCertificationSimulation(simulation.id),
    promptVersion,
    roleModel: llmConfig.roleModel,
    messages: {
      create: firstMessages(simulation)
    }
  };

  if (active && needsNewAttempt) {
    // Пользователь начал заново или контент сменился после реплик: закрытие и создание атомарны.
    const [created] = await prisma.$transaction([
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
