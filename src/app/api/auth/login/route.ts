import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  createSession,
  getClientIp,
  hashOpaqueValue,
  hashPin,
  recordLoginFailure,
  setSessionCookie,
  tooManyLoginFailures,
  verifyPin
} from "@/lib/auth";
import { prisma } from "@/lib/db";
import {
  getStudentIdentityMode,
  isValidPin,
  normalizeDisplayName,
  normalizeStudentName,
  resolveGroupByAccessCode
} from "@/lib/identity";

export const runtime = "nodejs";

const loginSchema = z.object({
  name: z.string().min(1).max(120),
  accessCode: z.string().min(1).max(120),
  pin: z.string().min(4).max(32)
});

export async function POST(request: NextRequest) {
  const parsed = loginSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Проверьте имя, код группы и PIN." }, { status: 400 });
  }

  const displayName = normalizeDisplayName(parsed.data.name);
  const normalizedName = normalizeStudentName(displayName);
  const group = resolveGroupByAccessCode(parsed.data.accessCode);
  if (!group) {
    return NextResponse.json({ error: "Неверный код доступа группы." }, { status: 401 });
  }
  if (!isValidPin(parsed.data.pin)) {
    return NextResponse.json({ error: "PIN должен состоять из 4 цифр." }, { status: 400 });
  }

  const ipHash = hashOpaqueValue(getClientIp(request));
  if (await tooManyLoginFailures({ normalizedName, group, ipHash })) {
    return NextResponse.json({ error: "Слишком много попыток входа. Попробуйте позже." }, { status: 429 });
  }

  const existing = await prisma.student.findUnique({
    where: { normalizedName_group: { normalizedName, group } }
  });

  if (existing) {
    const ok = await verifyPin(parsed.data.pin, existing.pinHash);
    if (!ok) {
      await recordLoginFailure({ studentId: existing.id, normalizedName, group, ipHash });
      return NextResponse.json({ error: "Неверный PIN." }, { status: 401 });
    }
    const session = await createSession(existing.id);
    const response = NextResponse.json({
      student: { id: existing.id, displayName: existing.displayName, group },
      identityMode: getStudentIdentityMode(),
      firstLogin: existing.onboardingSeenAt === null
    });
    setSessionCookie(response, session.token, session.expiresAt);
    return response;
  }

  const student = await prisma.student.create({
    data: {
      displayName,
      normalizedName,
      group,
      pinHash: await hashPin(parsed.data.pin)
    }
  });
  const session = await createSession(student.id);
  const response = NextResponse.json(
    {
      student: { id: student.id, displayName: student.displayName, group },
      identityMode: getStudentIdentityMode(),
      firstLogin: true
    },
    { status: 201 }
  );
  setSessionCookie(response, session.token, session.expiresAt);
  return response;
}
