import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/db";
import { csvCell } from "@/lib/csv";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const group = request.nextUrl.searchParams.get("group")?.trim();
  if (!group) {
    return NextResponse.json({ error: "Укажите группу." }, { status: 400 });
  }

  const students = await prisma.student.findMany({
    where: { group },
    select: {
      displayName: true,
      attempts: {
        select: {
          simulationId: true,
          level: true,
          status: true,
          finalScore: true,
          band: true,
          startedAt: true
        },
        orderBy: { startedAt: "desc" }
      }
    },
    orderBy: { displayName: "asc" }
  });

  const header = ["group", "student", "simulation", "level", "status", "finalScore", "band", "startedAt"];
  const rows: string[] = [header.map(csvCell).join(",")];
  for (const student of students) {
    if (student.attempts.length === 0) {
      rows.push(["", group, student.displayName, "", "", "", "", ""].map(csvCell).join(","));
      continue;
    }
    for (const attempt of student.attempts) {
      rows.push(
        [
          group,
          student.displayName,
          attempt.simulationId,
          attempt.level,
          attempt.status,
          attempt.finalScore ?? "",
          attempt.band ?? "",
          attempt.startedAt.toISOString()
        ].map(csvCell).join(",")
      );
    }
  }

  return new NextResponse(rows.join("\r\n"), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="group-${encodeURIComponent(group)}.csv"`,
      "cache-control": "no-store"
    }
  });
}
