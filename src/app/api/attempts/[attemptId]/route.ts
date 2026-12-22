import { NextResponse, type NextRequest } from "next/server";
import { getSessionStudent } from "@/lib/auth";
import { prisma } from "@/lib/db";

export const runtime = "nodejs";

type Props = {
  params: Promise<{ attemptId: string }>;
};

export async function GET(request: NextRequest, { params }: Props) {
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

  return NextResponse.json({
    attempt: {
      id: attempt.id,
      simulationId: attempt.simulationId,
      sourceSimulationId: attempt.sourceSimulationId,
      level: attempt.level,
      status: attempt.status,
      studentMessageCount: attempt.messages.filter((message) => message.role === "student").length,
      messages: attempt.messages
        .filter((message) => message.role === "student" || message.role === "character")
        .map((message) => ({
          id: message.id,
          role: message.role,
          speaker: message.speaker,
          content: message.content,
          turn: message.turn,
          createdAt: message.createdAt
        }))
    }
  });
}
