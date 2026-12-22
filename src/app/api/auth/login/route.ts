import { Prisma } from "@prisma/client";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  clearLoginFailures,
  createSession,
  getClientIp,
  hashIp,
  hashPin,
  recordLoginFailure,
  setSessionCookie,
  tooManyIpFailures,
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
import { takeRateLimit } from "@/lib/rate-limit";

export const runtime = "nodejs";

const loginSchema = z.object({
  name: z.string().min(1).max(120),
  accessCode: z.string().min(1).max(120),
  pin: z.string().min(4).max(32),
  consent: z.literal(true)
});

type LoginStudent = {
  id: string;
  displayName: string;
  group: string;
  onboardingSeenAt: Date | null;
};

async function issueSession(student: LoginStudent, created: boolean) {
  const session = await createSession(student.id);
  const response = NextResponse.json(
    {
      student: { id: student.id, displayName: student.displayName, group: student.group },
      identityMode: getStudentIdentityMode(),
      firstLogin: created || student.onboardingSeenAt === null
    },
    created ? { status: 201 } : undefined
  );
  setSessionCookie(response, session.token, session.expiresAt);
  return response;
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || (body as { consent?: unknown }).consent !== true) {
    return NextResponse.json({ error: "Нужно согласие на обработку данных." }, { status: 400 });
  }
  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Проверьте имя, код группы и PIN." }, { status: 400 });
  }

  const displayName = normalizeDisplayName(parsed.data.name);
  const normalizedName = normalizeStudentName(displayName);
  const ipHash = hashIp(getClientIp(request));

  // IP-лимит проверяем до кода группы: иначе неверный код можно перебирать бесконечно.
  if (await tooManyIpFailures(ipHash)) {
    return NextResponse.json({ error: "Слишком много попыток входа. Попробуйте позже." }, { status: 429 });
  }

  const group = resolveGroupByAccessCode(parsed.data.accessCode);
  if (!group) {
    await recordLoginFailure({ normalizedName, group: "unknown", ipHash });
    return NextResponse.json({ error: "Неверный код доступа группы." }, { status: 401 });
  }
  if (!isValidPin(parsed.data.pin)) {
    return NextResponse.json({ error: "PIN должен состоять из 4 цифр." }, { status: 400 });
  }

  if (await tooManyLoginFailures({ normalizedName, group, ipHash })) {
    return NextResponse.json({ error: "Слишком много попыток входа. Попробуйте позже." }, { status: 429 });
  }

  const where = { normalizedName_group: { normalizedName, group } };
  const existing = await prisma.student.findUnique({ where });

  if (existing) {
    const ok = await verifyPin(parsed.data.pin, existing.pinHash);
    if (!ok) {
      await recordLoginFailure({ studentId: existing.id, normalizedName, group, ipHash });
      return NextResponse.json({ error: "Неверный PIN." }, { status: 401 });
    }
    await clearLoginFailures({ normalizedName, group });
    return issueSession(existing, false);
  }

  const withinSignupLimit = await takeRateLimit({
    scope: "signups",
    key: ipHash,
    window: "day",
    limit: 20
  });
  if (!withinSignupLimit) {
    return NextResponse.json({ error: "Слишком много новых учётных записей с этого адреса. Попробуйте позже." }, { status: 429 });
  }

  const pinHash = await hashPin(parsed.data.pin);
  try {
    const student = await prisma.student.create({
      data: { displayName, normalizedName, group, pinHash }
    });
    return issueSession(student, true);
  } catch (error) {
    // Два первых входа с одним именем могут прийти одновременно.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const raced = await prisma.student.findUnique({ where });
      if (raced) {
        const ok = await verifyPin(parsed.data.pin, raced.pinHash);
        if (!ok) {
          await recordLoginFailure({ studentId: raced.id, normalizedName, group, ipHash });
          return NextResponse.json({ error: "Неверный PIN." }, { status: 401 });
        }
        await clearLoginFailures({ normalizedName, group });
        return issueSession(raced, false);
      }
    }
    throw error;
  }
}
