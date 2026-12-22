import { NextResponse, type NextRequest } from "next/server";
import { getSessionStudent } from "@/lib/auth";
import { prisma } from "@/lib/db";

export async function POST(request: NextRequest) {
  const student = await getSessionStudent(request);
  if (!student) return NextResponse.json({ error: "Нужен вход." }, { status: 401 });
  await prisma.student.update({ where: { id: student.id }, data: { onboardingSeenAt: new Date() } });
  return NextResponse.json({ ok: true });
}
