import { ownerTraining } from "@/lib/owner-training";
import { promptVersionFor } from "@/lib/prompt-version";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionStudent } from "@/lib/auth";
import { appConfig } from "@/lib/config";
import { getSimulation } from "@/lib/content";
import { prisma } from "@/lib/db";
import { createRoleStream, getLlmErrorCode, getLlmUserMessage, getMissingLlmKeyMessage, hasLlmKey, llmConfig, type RoleStreamEvent } from "@/lib/llm";
import { CHARACTER_CONDUCT_RULE, ROLE_SERVICE_BLOCK, createTurnMarkerStripper, sanitizeStudentTurn, stripTurnMarkers } from "@/lib/prompt-safety";
import { resolveAddressedSpeaker } from "@/lib/character-reply";
import { normalizeEvidenceText } from "@/lib/text-normalization";
import { validateRoleReply } from "@/lib/role-response-validation";
import { roleEventGuidance, roleStopInstruction } from "@/lib/role-events";
import { calibrateRolePrompt } from "@/lib/role-prompt-calibration";
import { roleSimulationGuard } from "@/lib/role-simulation-guards";
import { buildPhase47RolePrompt, phase47Event } from "@/lib/phase47";
import { roleStreamErrorFrame } from "@/lib/role-stream";
import { costForModel, estimateTokens, providerForModel } from "@/lib/llm-cost";
import { hasDailyTokenBudget, takeRateLimit } from "@/lib/rate-limit";
import { assertTrainingDatabase, pilotOnly } from "@/lib/training-db";
import { TrainingBudgetError, createTrainingBudgetedRoleStream } from "@/lib/training-live-budget";

export const runtime = "nodejs";
export const maxDuration = 60;

const inFlightStaleMs = 2 * 60 * 1000;

const messageSchema = z.object({
  content: z.string().min(1).max(appConfig.maxStudentMessageChars),
  targetSpeaker: z.string().min(1).max(120).optional()
});

type Props = {
  params: Promise<{ attemptId: string }>;
};

function isStopCommand(value: string) {
  return normalizeEvidenceText(value).replace(/[.!?…]+$/g, "").trim() === "стоп";
}

function isNextSpeakerCommand(value: string) {
  const normalized = normalizeEvidenceText(value).replace(/[.!?…]+$/g, "").trim();
  return /^(?:(?:ну|пожалуйста|давай|давайте)[,\s]+)*(?:следующ(?:ий|его|ая)|дальше)(?:[,\s]+пожалуйста)?$/.test(normalized);
}

function buildRoleInput(
  messages: Array<{ role: string; speaker: string | null; content: string; turn: number }>,
  nextStudentNumber: number,
  isStop: boolean,
  simulationId: string,
  speakers: string[],
  addressedSpeaker: string | null
) {
  let studentNumber = 0;
  const lines = messages.map((message) => {
    if (message.role === "student") {
      studentNumber += 1;
      return `НОП [#${studentNumber}]: ${sanitizeStudentTurn(message.content, speakers)}`;
    }
    if (message.role === "system") {
      return `СИСТЕМА: ${sanitizeStudentTurn(message.content, speakers)}`;
    }
    if (message.speaker) {
      return `${message.speaker}: ${message.content}`;
    }
    return `Персонаж: ${message.content}`;
  });
  lines.push(
    isStop
      ? roleStopInstruction(simulationId)
      : addressedSpeaker
        ? `Новая реплика НОП [#${nextStudentNumber}] передана выше. Сейчас отвечает ${addressedSpeaker}; ответь только за него и не говори за других персонажей.`
        : `Новая реплика НОП [#${nextStudentNumber}] передана выше. Ответь следующей репликой персонажа.`
  );
  return lines.join("\n");
}

async function releaseAttempt(attemptId: string, lockAt: Date) {
  await prisma.attempt
    .updateMany({
      where: { id: attemptId, inFlight: true, inFlightAt: lockAt },
      data: { inFlight: false, inFlightAt: null }
    })
    .catch(() => undefined);
}

export async function POST(request: NextRequest, { params }: Props) {
  if (process.env.TRAINING_MODE === "1") {
    try {
      await assertTrainingDatabase();
    } catch {
      return NextResponse.json({ error: "Тренировочный контур недоступен." }, { status: 503 });
    }
  }
  const student = await getSessionStudent(request);
  if (!student) {
    return NextResponse.json({ error: "Нужен вход." }, { status: 401 });
  }

  const { attemptId } = await params;
  const parsed = messageSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: `Реплика должна быть от 1 до ${appConfig.maxStudentMessageChars} символов.` }, { status: 400 });
  }

  const content = parsed.data.content.trim();
  if (!content) {
    return NextResponse.json({ error: "Реплика не может быть пустой." }, { status: 400 });
  }

  const attempt = await prisma.attempt.findFirst({
    where: { id: attemptId, studentId: student.id },
    include: { messages: { orderBy: [{ turn: "asc" }, { createdAt: "asc" }, { id: "asc" }] } }
  });
  if (!attempt) {
    return NextResponse.json({ error: "Попытка не найдена." }, { status: 404 });
  }
  if (attempt.status !== "active") {
    return NextResponse.json({ error: "Попытка уже завершена." }, { status: 409 });
  }

  if (pilotOnly() && attempt.level !== 1) return NextResponse.json({error: "В пилоте доступен только первый уровень."}, {status: 403});
  const isStop = isStopCommand(content);
  const studentMessages = attempt.messages.filter((message) => message.role === "student");
  if (isStop && studentMessages.length < appConfig.minStudentMessagesForGrading) {
    return NextResponse.json(
      {
        error: `Чтобы завершить диалог и получить разбор, нужно минимум ${appConfig.minStudentMessagesForGrading} реплик НОП.`,
        studentMessageSaved: false
      },
      { status: 409 }
    );
  }
  if (!isStop && studentMessages.length >= appConfig.maxStudentMessagesPerAttempt) {
    return NextResponse.json({ error: "Достигнут лимит реплик в этой попытке." }, { status: 409 });
  }

  const lastStudentMessage = studentMessages.at(-1);
  if (!isStop && lastStudentMessage && Date.now() - lastStudentMessage.createdAt.getTime() < 3000) {
    return NextResponse.json({ error: "Подождите 3 секунды перед следующей репликой." }, { status: 429 });
  }

  const inFlightAt = attempt.inFlightAt?.getTime() ?? 0;
  if (attempt.inFlight && Date.now() - inFlightAt < inFlightStaleMs) {
    return NextResponse.json({ error: "Ответ персонажа уже формируется." }, { status: 409 });
  }

  if (!hasLlmKey()) {
    return NextResponse.json(
      { error: getMissingLlmKeyMessage(), studentMessageSaved: false },
      { status: 503 }
    );
  }
  if (!ownerTraining() && !(await hasDailyTokenBudget())) {
    return NextResponse.json({ error: "На сегодня исчерпан общий лимит токенов тренажёра. Попробуйте завтра.", studentMessageSaved: false }, { status: 429 });
  }
  if (!ownerTraining() && !isStop) {
    const withinMessageLimit = await takeRateLimit({
      scope: "messages",
      key: student.id,
      window: "day",
      limit: appConfig.maxMessagesPerDay
    });
    if (!withinMessageLimit) {
      return NextResponse.json({ error: "Достигнут дневной лимит: 400 реплик. Возвращайтесь завтра.", studentMessageSaved: false }, { status: 429 });
    }
  }

  const simulation = getSimulation(attempt.simulationId);
  if (process.env.TRAINING_MODE === "1" && attempt.promptVersion !== promptVersionFor(simulation, {roleLevel: attempt.level})) {
    return NextResponse.json({ error: "Версия тренировки изменилась. Начните новую попытку с актуальными правилами.", studentMessageSaved: false }, {status: 409});
  }
  const isC51 = simulation.id === "c5-1";
  const requestedTarget = parsed.data.targetSpeaker?.trim() ?? null;
  if (requestedTarget && !simulation.speakers.includes(requestedTarget)) {
    return NextResponse.json({ error: "Неизвестный сотрудник для следующей реплики." }, { status: 400 });
  }
  const currentTurnDirect = !isStop
    ? resolveAddressedSpeaker([content], simulation.speakers, { fallback: null })
    : null;
  const nextSpeaker = isC51 && !isStop && !currentTurnDirect && isNextSpeakerCommand(content)
    ? simulation.speakers.find((speaker) => !attempt.messages.some((message) => message.role === "character" && message.speaker === speaker)) ?? null
    : null;
  if (isC51 && !isStop && !currentTurnDirect && isNextSpeakerCommand(content) && !nextSpeaker) {
    return NextResponse.json(
      { error: "Все сотрудники уже выступили. Выберите, кому дать слово.", studentMessageSaved: false },
      { status: 409 }
    );
  }
  const studentTurn = Math.max(...attempt.messages.map((message) => message.turn), 0) + 1;
  const nextStudentNumber = studentMessages.length + 1;
  const incomingRole: "student" | "system" = isStop ? "system" : "student";

  // Атомарно занимаем попытку: два параллельных запроса не должны оба уйти в LLM.
  const lockAt = new Date();
  const claimed = await prisma.attempt.updateMany({
    where: {
      id: attempt.id,
      studentId: student.id,
      status: "active",
      OR: [{ inFlight: false }, { inFlightAt: null }, { inFlightAt: { lt: new Date(Date.now() - inFlightStaleMs) } }]
    },
    data: { inFlight: true, inFlightAt: lockAt }
  });
  if (!claimed.count) {
    return NextResponse.json({ error: "Ответ персонажа уже формируется." }, { status: 409 });
  }

  const messagesForModel = [
    ...attempt.messages,
    {
      role: incomingRole,
      speaker: null,
      content: isStop ? "СТОП" : content,
      turn: studentTurn
    }
  ].map((message) => ({
    role: message.role,
    speaker: message.speaker,
    content: message.content,
    turn: message.turn
  }));
  let addressedSpeaker = resolveAddressedSpeaker(
    messagesForModel.filter((message) => message.role === "student").map((message) => message.content),
    simulation.speakers,
    simulation.id === "c3"
      ? { fallback: simulation.speakers[0], requireExplicitTag: true, resetToFallbackWhenUnnamed: true }
      : { fallback: simulation.speakers[0] }
  );
  if (isC51 && !isStop) {
    if (currentTurnDirect) addressedSpeaker = currentTurnDirect;
    else if (nextSpeaker) addressedSpeaker = nextSpeaker;
    else if (requestedTarget) addressedSpeaker = requestedTarget;
  }
  let scheduled: ReturnType<typeof phase47Event> = null;
  let instructions: string;
  if (process.env.TRAINING_MODE === "1") {
    scheduled = phase47Event(simulation.id, attempt.level, nextStudentNumber, addressedSpeaker, attempt.messages, isStop);
    instructions = buildPhase47RolePrompt(simulation, {
      level: attempt.level,
      studentNumber: nextStudentNumber,
      addressedSpeaker,
      messages: attempt.messages,
      isStop,
      upcomingEvent: scheduled
    });
  } else {
    // Non-training/exam path is unchanged.
    const eventGuidance = isStop
      ? null
      : roleEventGuidance(simulation.id, attempt.level, nextStudentNumber, addressedSpeaker, attempt.messages);
    const simulationGuard = roleSimulationGuard(simulation.id);
    const baseInstructions = `${calibrateRolePrompt(simulation.rolePrompt, simulation.id, { level: attempt.level, nextStudentNumber }).replace("{{1 / 2 / 3}}", String(attempt.level))}

${ROLE_SERVICE_BLOCK}

${CHARACTER_CONDUCT_RULE}${simulationGuard ? `\n\n${simulationGuard}` : ""}${eventGuidance ? `\n\n${eventGuidance}` : ""}`;
    instructions = baseInstructions;
  }
  const input = buildRoleInput(messagesForModel, nextStudentNumber, isStop, simulation.id, simulation.speakers, addressedSpeaker);

  const encoder = new TextEncoder();
  const startedAt = Date.now();
  let output = "";
  const turnMarkerStripper = createTurnMarkerStripper();
  let responseStream: AsyncIterable<RoleStreamEvent>;

  try {
    responseStream =
      !ownerTraining() && process.env.TRAINING_MODE === "1" && process.env.TRAINING_LLM_MODE === "live"
        ? await createTrainingBudgetedRoleStream({
            attemptId: attempt.id,
            instructions,
            prompt: input,
            maxOutputTokens: appConfig.roleMaxOutputTokens,
            isStop,
            signal: request.signal
          })
        : await createRoleStream({ instructions, prompt: input, maxOutputTokens: appConfig.roleMaxOutputTokens, signal: request.signal });
  } catch (error) {
    const budgetError = error instanceof TrainingBudgetError ? error : null;
    const errorCode = budgetError?.code ?? getLlmErrorCode(error, "role_start_failed");
    try {
      await prisma.$transaction([
        prisma.llmCall.create({
          data: {
            attemptId: attempt.id,
            type: "role",
            provider: providerForModel(llmConfig.roleModel) ?? llmConfig.provider,
            model: llmConfig.roleModel,
            usageSource: "error",
            durationMs: Date.now() - startedAt,
            error: errorCode
          }
        })
      ]);
    } catch {
      // Ошибку LLM всё равно возвращаем ученику; сбой аудита не должен её скрывать.
    }
    await releaseAttempt(attempt.id, lockAt);
    return NextResponse.json(
      {
        error: budgetError?.userMessage ?? getLlmUserMessage(error, "Не удалось подключиться к LLM. Реплика не сохранена; попробуйте ещё раз."),
        code: errorCode,
        studentMessageSaved: false
      },
      { status: budgetError?.status ?? 502 }
    );
  }

  try {
    await prisma.$transaction(async (tx) => {
      // Пишем только пока владеем блокировкой; истёкшая операция не должна
      // добавлять реплики поверх работы нового обработчика.
      const owned = await tx.attempt.updateMany({
        where: { id: attempt.id, inFlight: true, inFlightAt: lockAt, status: "active" },
        data: { roleModel: llmConfig.roleModel }
      });
      if (!owned.count) {
        throw new Error("attempt_lock_lost");
      }
      await tx.message.create({
        data: {
          attemptId: attempt.id,
          role: incomingRole,
          speaker: null,
          content: isStop ? "СТОП" : content,
          turn: studentTurn
        }
      });
    });
  } catch {
    await releaseAttempt(attempt.id, lockAt);
    return NextResponse.json(
      { error: "Не удалось сохранить реплику. Попробуйте ещё раз.", studentMessageSaved: false },
      { status: 500 }
    );
  }

  let finishedSaved = false;
  let rawOutput = "";
  let completedUsage: { input_tokens?: number; output_tokens?: number; total_tokens?: number } | null = null;
  let validationFailure: { ok: false; code: "invalid_role_response"; userMessage: string } | null = null;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let completed = false;
      try {
        for await (const event of responseStream) {
          if (event.type === "delta") {
            // Buffer until the whole response has passed structural validation:
            // an invalid character reply must never appear in the interface.
            rawOutput += event.delta;
            const safeDelta = turnMarkerStripper.push(event.delta);
            if (safeDelta) {
              output += safeDelta;
            }
          }
          if (event.type === "completed") {
            const tail = turnMarkerStripper.flush();
            if (tail) {
              output += tail;
            }
            output = stripTurnMarkers(output);
            completedUsage = event.usage ?? null;
            const validation = validateRoleReply(rawOutput, {
              simulationId: simulation.id,
              isStop,
              expectedSpeaker: addressedSpeaker,
              speakers: simulation.speakers
            });
            if (!validation.ok) {
              validationFailure = validation;
              if (process.env.TRAINING_DEBUG_ROLE === "1") {
                console.error(`ROLE_RESPONSE_INVALID ${simulation.id} ${attempt.id} ${rawOutput.slice(0, 1200)}`);
              }
              throw new Error(validation.code);
            }
            const replies = validation.replies.map(reply => {
              if (!scheduled || reply.content.includes(scheduled.text)) return reply;
              const content = reply.content + "\n\n" + scheduled.text;
              output = output.trimEnd() + "\n\n" + scheduled.text;
              return { ...reply, content };
            });
            const usage = event.usage;
            const effectiveUsage = usage ?? {
              input_tokens: estimateTokens(`${instructions}\n${input}`),
              output_tokens: estimateTokens(rawOutput)
            };
            const totalTokens =
              effectiveUsage.total_tokens ??
              (effectiveUsage.input_tokens ?? 0) + (effectiveUsage.output_tokens ?? 0);
            const cost = costForModel(llmConfig.roleModel, effectiveUsage);
            const firstCharacterTurn = studentTurn + 1;
            await prisma.$transaction(async (tx) => {
              const owned = await tx.attempt.updateMany({
                where: { id: attempt.id, inFlight: true, inFlightAt: lockAt, status: "active" },
                data: { roleModel: llmConfig.roleModel }
              });
              if (!owned.count) {
                throw new Error("attempt_lock_lost");
              }
              await tx.message.createMany({
                data: replies.map((reply, index) => ({
                  attemptId: attempt.id,
                  role: "character",
                  speaker: reply.speaker,
                  content: reply.content,
                  turn: firstCharacterTurn + index
                }))
              });
              await tx.llmCall.create({
                data: {
                  attemptId: attempt.id,
                  type: "role",
                  provider: providerForModel(llmConfig.roleModel) ?? llmConfig.provider,
                  model: llmConfig.roleModel,
                  promptTokens: effectiveUsage.input_tokens ?? null,
                  outputTokens: effectiveUsage.output_tokens ?? null,
                  totalTokens: totalTokens || null,
                  costMicroUsd: cost.microUsd,
                  costRubMicro: cost.microRub,
                  usageSource: usage ? "provider" : "estimated",
                  durationMs: Date.now() - startedAt
                }
              });
              await tx.attempt.updateMany({
                where: { id: attempt.id, inFlight: true, inFlightAt: lockAt },
                data: {
                  inFlight: false,
                  inFlightAt: null,
                  status: isStop ? "finished" : "active",
                  finishedAt: isStop ? new Date() : null
                }
              });
            });
            finishedSaved = true;
            completed = true;
          }
        }
        if (!completed) {
          throw new Error("role_stream_incomplete");
        }
        // Only validated text is sent to the client.
        controller.enqueue(encoder.encode(output));
        controller.close();
      } catch {
        if (!completed) {
          let owned = false;
          try {
            await prisma.$transaction(async (tx) => {
              const lockOwner = await tx.attempt.updateMany({
                where: { id: attempt.id, inFlight: true, inFlightAt: lockAt },
                data: { inFlight: false, inFlightAt: null }
              });
              if (!lockOwner.count) {
                return;
              }
              owned = true;
              // A failed validation or an interrupted stream never leaves a
              // student turn or a partial character reply behind.
              await tx.message.deleteMany({
                where: { attemptId: attempt.id, turn: studentTurn, role: { in: ["student", "system"] } }
              });
              const effectiveUsage = completedUsage ?? (validationFailure ? {
                input_tokens: estimateTokens(`${instructions}\n${input}`),
                output_tokens: estimateTokens(rawOutput)
              } : null);
              const totalTokens = effectiveUsage
                ? effectiveUsage.total_tokens ??
                  (effectiveUsage.input_tokens ?? 0) + (effectiveUsage.output_tokens ?? 0)
                : null;
              const cost = effectiveUsage ? costForModel(llmConfig.roleModel, effectiveUsage) : null;
              await tx.llmCall.create({
                data: {
                  attemptId: attempt.id,
                  type: "role",
                  provider: providerForModel(llmConfig.roleModel) ?? llmConfig.provider,
                  model: llmConfig.roleModel,
                  promptTokens: effectiveUsage?.input_tokens ?? null,
                  outputTokens: effectiveUsage?.output_tokens ?? null,
                  totalTokens,
                  costMicroUsd: cost ? cost.microUsd : undefined,
                  costRubMicro: cost ? cost.microRub : undefined,
                  usageSource: completedUsage ? "provider" : validationFailure ? "estimated" : "error",
                  durationMs: Date.now() - startedAt,
                  error: validationFailure ? "role_response_invalid" : "role_stream_failed"
                }
              });
            });
          } catch {
            await releaseAttempt(attempt.id, lockAt);
          }
          if (validationFailure && owned) {
            controller.enqueue(encoder.encode(roleStreamErrorFrame(validationFailure.userMessage)));
            controller.close();
          } else if (validationFailure) {
            controller.error(new Error("attempt_lock_lost"));
          } else {
            controller.error(new Error("role_stream_failed"));
          }
        }
      } finally {
        if (!completed) {
          await releaseAttempt(attempt.id, lockAt);
        }
      }
    },
    async cancel() {
      if (!finishedSaved) {
        try {
          await prisma.$transaction(async (tx) => {
            const owned = await tx.attempt.updateMany({
              where: { id: attempt.id, inFlight: true, inFlightAt: lockAt },
              data: { inFlight: false, inFlightAt: null }
            });
            if (!owned.count) {
              return;
            }
            await tx.message.deleteMany({
              where: { attemptId: attempt.id, turn: studentTurn, role: { in: ["student", "system"] } }
            });
          });
        } catch {
          await releaseAttempt(attempt.id, lockAt);
        }
      } else {
        await releaseAttempt(attempt.id, lockAt);
      }
    }
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}
