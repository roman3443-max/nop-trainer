import { prisma } from "@/lib/db";

export function listStudentHistory(studentId: string) {
  return prisma.attempt.findMany({
    where: { studentId },
    include: { _count: { select: { messages: true } } },
    orderBy: { startedAt: "desc" }
  });
}
