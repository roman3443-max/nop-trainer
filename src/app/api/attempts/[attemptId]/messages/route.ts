import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getSessionStudent } from "@/lib/auth";
import { appConfig } from "@/lib/config";
import { getSimulation } from "@/lib/content";
import { prisma } from "@/lib/db";
import { getLlmErrorCode, getLlmUserMessage, getOpenAIClient, hasOpenAIKey, llmConfig } from "@/lib/llm";
import { normalizeEvidenceText } from "@/lib/text-normalization";
import { parseCharacterReply } from "@/lib/character-reply";
import { hasDailyTokenBudget, takeRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const maxDuration = 60;

const messageSchema = z.object({
  content: z.string().min(1).max(appConfig.maxStudentMessageChars)
});

type Props = {
  params: Promise<{ attemptId: string }>;
};

function buildRoleInput(messages: Array<{ role: string; speaker: string | null; content: string; turn: number }>, nextStudentTurn: number) {
  return messages
    .map((message) => {
      if (message.role === "student") {
        return `НОП [#${message.turn}]: ${message.content}`;
      }
      if (message.speaker) {
        return `${message.speaker}: ${message.content}`;
      }
      return `Персонаж: ${message.content}`;
    })
    .concat(`Новая реплика НОП [#${nextStudentTurn}] передана выше. Ответь следующей репликой персонажа.`)
    .join("\n");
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

  const attempt = await prisma.attempt.findFirst({
    where: { id: attemptId, studentId: student.id },
    include: { messages: { orderBy: { turn: "asc" } } }
  });
  if (!attempt) {
    return NextResponse.json({ error: "Попытка не найдена." }, { status: 404 });
  }
  if (attempt.status !== "active") {
    return NextResponse.json({ error: "Попытка уже завершена." }, { status: 409 });
  }
  if (attempt.inFlight) {
    return NextResponse.json({ error: "Ответ персонажа уже формируется." }, { status: 409 });
  }

  const studentMessages = attempt.messages.filter((message) => message.role === "student");
  if (studentMessages.length >= appConfig.maxStudentMessagesPerAttempt) {
    return NextResponse.json({ error: "Достигнут лимит реплик в этой попытке." }, { status: 409 });
  }

  const lastStudentMessage = studentMessages.at(-1);
  if (lastStudentMessage && Date.now() - lastStudentMessage.createdAt.getTime() < 3000) {
    return NextResponse.json({ error: "Подождите 3 секунды перед следующей репликой." }, { status: 429 });
  }
  if (!hasOpenAIKey()) {
    return NextResponse.json(
      { error: "OPENAI_API_KEY не задан в .env. Добавьте ключ и перезапустите dev-сервер.", studentMessageSaved: false },
      { status: 503 }
    );
  }
  if (!(await hasDailyTokenBudget())) {
    return NextResponse.json({ error: "На сегодня исчерпан общий лимит токенов тренажёра. Попробуйте завтра.", studentMessageSaved: false }, { status: 429 });
  }
  const withinMessageLimit = await takeRateLimit({
    scope: "messages",
    key: student.id,
    window: "day",
    limit: appConfig.maxMessagesPerDay
  });
  if (!withinMessageLimit) {
    return NextResponse.json({ error: "Достигнут дневной лимит: 400 реплик. Возвращайтесь завтра.", studentMessageSaved: false }, { status: 429 });
  }

  const simulation = getSimulation(attempt.simulationId);
  const nextStudentTurn = studentMessages.length + 1;
  const nextTurn = Math.max(...attempt.messages.map((message) => message.turn), 0) + 1;
  const isStop = normalizeEvidenceText(parsed.data.content) === "стоп";

  await prisma.attempt.update({ where: { id: attempt.id }, data: { inFlight: true } });

  const messagesForModel = [
    ...attempt.messages,
    {
      role: "student",
      speaker: null,
      content: parsed.data.content,
      turn: nextStudentTurn
    }
  ].map((message) => ({
    role: message.role,
    speaker: message.speaker,
    content: message.content,
    turn: message.turn
  }));
  const instructions = `${simulation.rolePrompt.replace("{{1 / 2 / 3}}", String(attempt.level))}

Номер текущей реплики НОП передаётся в начале его сообщения как [#N].`;
  const input = buildRoleInput(messagesForModel, nextStudentTurn);

  const encoder = new TextEncoder();
  const startedAt = Date.now();
  let output = "";
  let responseStream: AsyncIterable<{
    type: string;
    delta?: string;
    response?: {
      usage?: {
        input_tokens?: number;
        output_tokens?: number;
        total_tokens?: number;
      } | null;
    };
  }>;

  try {
    responseStream = (await getOpenAIClient().responses.create(
      {
        model: llmConfig.roleModel,
        instructions,
        input,
        max_output_tokens: appConfig.roleMaxOutputTokens,
        stream: true
      },
      { timeout: 45_000 }
    )) as typeof responseStream;
  } catch (error) {
    await prisma.$transaction([
      prisma.llmCall.create({
        data: {
          attemptId: attempt.id,
          type: "role",
          model: llmConfig.roleModel,
          durationMs: Date.now() - startedAt,
          error: getLlmErrorCode(error, "role_start_failed")
        }
      }),
      prisma.attempt.update({ where: { id: attempt.id }, data: { inFlight: false } })
    ]);
    return NextResponse.json(
      {
        error: getLlmUserMessage(error, "Не удалось подключиться к LLM. Реплика не сохранена; попробуйте ещё раз."),
        studentMessageSaved: false
      },
      { status: 502 }
    );
  }

  await prisma.message.create({
    data: {
      attemptId: attempt.id,
      role: "student",
      content: parsed.data.content,
      turn: nextStudentTurn
    }
  });

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const event of responseStream) {
          if (event.type === "response.output_text.delta") {
            output += event.delta ?? "";
            controller.enqueue(encoder.encode(event.delta ?? ""));
          }
          if (event.type === "response.completed") {
            const usage = event.response?.usage;
            const characterReply = parseCharacterReply(output, simulation.speakers);
            await prisma.$transaction([
              prisma.message.create({
                data: {
                  attemptId: attempt.id,
                  role: "character",
                  speaker: characterReply.speaker,
                  content: characterReply.content,
                  turn: nextTurn
                }
              }),
              prisma.llmCall.create({
                data: {
                  attemptId: attempt.id,
                  type: "role",
                  model: llmConfig.roleModel,
                  promptTokens: usage?.input_tokens ?? null,
                  outputTokens: usage?.output_tokens ?? null,
                  totalTokens: usage?.total_tokens ?? null,
                  durationMs: Date.now() - startedAt
                }
              }),
              prisma.attempt.update({
                where: { id: attempt.id },
                data: { inFlight: false, status: isStop ? "finished" : "active", finishedAt: isStop ? new Date() : null }
              })
            ]);
          }
        }
        controller.close();
      } catch {
        await prisma.$transaction([
          prisma.llmCall.create({
            data: {
              attemptId: attempt.id,
              type: "role",
              model: llmConfig.roleModel,
              durationMs: Date.now() - startedAt,
              error: "role_stream_failed"
            }
          }),
          prisma.attempt.update({ where: { id: attempt.id }, data: { inFlight: false } })
        ]);
        controller.error(new Error("role_stream_failed"));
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
