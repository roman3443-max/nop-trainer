import "server-only";

import { cookies } from "next/headers";
import { hashOpaqueValue, sessionCookieName } from "@/lib/auth";
import { prisma } from "@/lib/db";

export async function getCurrentStudentFromCookies() {
  const token = (await cookies()).get(sessionCookieName)?.value;
  if (!token) {
    return null;
  }
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashOpaqueValue(token) },
    include: { student: true }
  });
  if (!session || session.expiresAt <= new Date()) {
    return null;
  }
  return session.student;
}
