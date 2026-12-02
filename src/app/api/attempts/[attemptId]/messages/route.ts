import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionStudent } from "@/lib/auth";
import { appConfig } from "@/lib/config";
import { getSimulation } from "@/lib/content";
import { prisma } from "@/lib/db";
import { createRoleStream, getLlmErrorCode, getLlmUserMessage, getMissingLlmKeyMessage, hasLlmKey, llmConfig, type RoleStreamEvent } from "@/lib/llm";
import { ROLE_SERVICE_BLOCK, createTurnMarkerStripper, sanitizeStudentTurn, stripTurnMarkers } from "@/lib/prompt-safety";
import { normalizeEvidenceText } from "@/lib/text-normalization";
import { parseCharacterReplies } from "@/lib/character-reply";
import { costForModel, estimateTokens, providerForModel } from "@/lib/llm-cost";
import { hasDailyTokenBudget, takeRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 60;

const inFlightStaleMs = 2 * 60 * 1000;

const messageSchema = z.object({
  content: z.string().min(1).max(appConfig.maxStudentMessageChars)
});

type Props = {
  params: Promise<{ attemptId: string }>;
};

function isStopCommand(value: string) {
  return normalizeEvidenceText(value).replace(/[.!?…]+$/g, "").trim() === "стоп";
}

function buildRoleInput(
  messages: Array<{ role: string; speaker: string | null; content: string; turn: number }>,
  nextStudentNumber: number,
  isStop: boolean,
  speakers: string[]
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
      ? "НОП передал «СТОП». Дай одну финальную реплику персонажа и заверши диалог."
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
  if (!(await hasDailyTokenBudget())) {
    return NextResponse.json({ error: "На сегодня исчерпан общий лимит токенов тренажёра. Попробуйте завтра.", studentMessageSaved: false }, { status: 429 });
  }
  if (!isStop) {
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
  const instructions = `${simulation.rolePrompt.replace("{{1 / 2 / 3}}", String(attempt.level))}

${ROLE_SERVICE_BLOCK}`;
  const input = buildRoleInput(messagesForModel, nextStudentNumber, isStop, simulation.speakers);

  const encoder = new TextEncoder();
  const startedAt = Date.now();
  let output = "";
  const turnMarkerStripper = createTurnMarkerStripper();
  let responseStream: AsyncIterable<RoleStreamEvent>;

  try {
    responseStream = await createRoleStream({ instructions, prompt: input, maxOutputTokens: appConfig.roleMaxOutputTokens });
  } catch (error) {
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
            error: getLlmErrorCode(error, "role_start_failed")
          }
        })
      ]);
    } catch {
      // Ошибку LLM всё равно возвращаем ученику; сбой аудита не должен её скрывать.
    }
    await releaseAttempt(attempt.id, lockAt);
    return NextResponse.json(
      {
        error: getLlmUserMessage(error, "Не удалось подключиться к LLM. Реплика не сохранена; попробуйте ещё раз."),
        studentMessageSaved: false
      },
      { status: 502 }
    );
  }

  try {
    await prisma.$transaction([
      prisma.message.create({
        data: {
          attemptId: attempt.id,
          role: incomingRole,
          speaker: null,
          content: isStop ? "СТОП" : content,
          turn: studentTurn
        }
      }),
      prisma.attempt.update({ where: { id: attempt.id }, data: { roleModel: llmConfig.roleModel } })
    ]);
  } catch {
    await releaseAttempt(attempt.id, lockAt);
    return NextResponse.json(
      { error: "Не удалось сохранить реплику. Попробуйте ещё раз.", studentMessageSaved: false },
      { status: 500 }
    );
  }

  let finishedSaved = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let completed = false;
      try {
        for await (const event of responseStream) {
          if (event.type === "delta") {
            const safeDelta = turnMarkerStripper.push(event.delta);
            if (safeDelta) {
              output += safeDelta;
              controller.enqueue(encoder.encode(safeDelta));
            }
          }
          if (event.type === "completed") {
            const tail = turnMarkerStripper.flush();
            if (tail) {
              output += tail;
              controller.enqueue(encoder.encode(tail));
            }
            output = stripTurnMarkers(output);
            const replies = parseCharacterReplies(output, simulation.speakers).filter((reply) => reply.content.trim());
            if (!replies.length) {
              throw new Error("role_stream_empty");
            }
            const usage = event.usage;
            const usageSource = usage ? "provider" : "estimated";
            const effectiveUsage = usage ?? {
              input_tokens: estimateTokens(`${instructions}\n${input}`),
              output_tokens: estimateTokens(output)
            };
            const totalTokens =
              effectiveUsage.total_tokens ??
              (effectiveUsage.input_tokens ?? 0) + (effectiveUsage.output_tokens ?? 0);
            const cost = costForModel(llmConfig.roleModel, effectiveUsage);
            const firstCharacterTurn = studentTurn + 1;
            finishedSaved = true;
            await prisma.$transaction([
              ...replies.map((reply, index) =>
                prisma.message.create({
                  data: {
                    attemptId: attempt.id,
                    role: "character",
                    speaker: reply.speaker,
                    content: reply.content,
                    turn: firstCharacterTurn + index
                  }
                })
              ),
              prisma.llmCall.create({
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
                  usageSource,
                  durationMs: Date.now() - startedAt
                }
              }),
              prisma.attempt.update({
                where: { id: attempt.id },
                data: {
                  inFlight: false,
                  inFlightAt: null,
                  status: isStop ? "finished" : "active",
                  finishedAt: isStop ? new Date() : null
                }
              })
            ]);
            completed = true;
          }
        }
        if (!completed) {
          throw new Error("role_stream_incomplete");
        }
        controller.close();
      } catch {
        if (!completed) {
          // Оборванный стрим не сохраняет частичный ответ и не оставляет
          // «висящую» реплику ученика, чтобы повтор не создал дубль.
          try {
            await prisma.$transaction([
              prisma.message.deleteMany({
                where: { attemptId: attempt.id, turn: studentTurn, role: { in: ["student", "system"] } }
              }),
              prisma.llmCall.create({
                data: {
                  attemptId: attempt.id,
                  type: "role",
                  provider: providerForModel(llmConfig.roleModel) ?? llmConfig.provider,
                  model: llmConfig.roleModel,
                  usageSource: "error",
                  durationMs: Date.now() - startedAt,
                  error: "role_stream_failed"
                }
              }),
              prisma.attempt.update({
                where: { id: attempt.id },
                data: { inFlight: false, inFlightAt: null }
              })
            ]);
          } catch {
            await releaseAttempt(attempt.id, lockAt);
          }
        }
        controller.error(new Error("role_stream_failed"));
      } finally {
        if (!completed) {
          await releaseAttempt(attempt.id, lockAt);
        }
      }
    },
    async cancel() {
      if (!finishedSaved) {
        await prisma.message
          .deleteMany({ where: { attemptId: attempt.id, turn: studentTurn, role: { in: ["student", "system"] } } })
          .catch(() => undefined);
      }
      await releaseAttempt(attempt.id, lockAt);
    }
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "no-store"
    }
  });
}
