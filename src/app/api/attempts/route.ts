import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionStudent } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { getSimulation } from "@/lib/content";
import { canStartLevel, levelLockReason } from "@/lib/progression";
import { takeRateLimit } from "@/lib/rate-limit";
import { appConfig } from "@/lib/config";
import { certificationCooldownUntil, isCertificationSimulation } from "@/lib/certification";

export const runtime = "nodejs";

const startAttemptSchema = z.object({
  simulationId: z.string().min(1),
  level: z.number().int().min(1).max(3)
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
    select: { simulationId: true, level: true, finalScore: true, rawScore: true, penalty: true, gradedAt: true, status: true }
  });

  if (!canStartLevel(previousAttempts, simulation.id, parsed.data.level)) {
    return NextResponse.json({ error: levelLockReason(parsed.data.level) }, { status: 403 });
  }
  if (parsed.data.level === 3 && isCertificationSimulation(simulation.id)) {
    const cooldownUntil = certificationCooldownUntil(previousAttempts, simulation.id);
    if (cooldownUntil) {
      return NextResponse.json({ error: `Повтор аттестационной попытки доступен после ${cooldownUntil.toLocaleDateString("ru-RU")}.` }, { status: 403 });
    }
  }

  const active = await prisma.attempt.findFirst({
    where: {
      studentId: student.id,
      simulationId: simulation.id,
      level: parsed.data.level,
      isCertification: parsed.data.level === 3 && isCertificationSimulation(simulation.id),
      status: "active"
    }
  });
  if (active) {
    return NextResponse.json({ attemptId: active.id, resumed: true });
  }

  const withinAttemptLimit = await takeRateLimit({
    scope: "attempts",
    key: student.id,
    window: "day",
    limit: appConfig.maxAttemptsPerDay
  });
  if (!withinAttemptLimit) {
    return NextResponse.json({ error: "Достигнут дневной лимит: 15 новых попыток. Возвращайтесь завтра." }, { status: 429 });
  }

  const attempt = await prisma.attempt.create({
    data: {
      studentId: student.id,
      simulationId: simulation.id,
      sourceSimulationId: simulation.sourceId,
      level: parsed.data.level,
      messages: {
        create: {
          role: "character",
          speaker: simulation.speakers[0] || null,
          content: simulation.firstLine,
          turn: 0
        }
      }
    }
  });

  return NextResponse.json({ attemptId: attempt.id, resumed: false }, { status: 201 });
}
