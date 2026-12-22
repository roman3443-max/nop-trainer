import Link from "next/link";
import type { Route } from "next";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const students = await prisma.student.findMany({
    select: {
      id: true,
      displayName: true,
      group: true,
      attempts: {
        select: {
          id: true,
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
    orderBy: [{ group: "asc" }, { displayName: "asc" }]
  });

  const groups = new Map<string, typeof students>();
  for (const student of students) {
    groups.set(student.group, [...(groups.get(student.group) ?? []), student]);
  }

  return (
    <main className="min-h-screen bg-page px-4 py-10 lg:px-8">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-heading text-3xl font-bold text-ink">Админка куратора</h1>
            <p className="mt-2 text-sm text-muted">Только чтение. PIN-хэши и скрытые данные не показываются.</p>
          </div>
          <Link href="/" className="text-sm font-semibold text-brand-dark">← В тренажёр</Link>
        </div>

        {[...groups.entries()].map(([group, groupStudents]) => (
          <section key={group} className="mt-8 rounded-lg border border-line bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-heading text-xl font-bold text-ink">Группа {group}</h2>
              <Link
                href={`/api/admin/export?group=${encodeURIComponent(group)}` as Route}
                className="rounded-md border border-line bg-white px-3 py-2 text-sm font-semibold text-brand-dark"
              >
                CSV группы
              </Link>
            </div>

            <div
              className="mt-4 overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand"
              tabIndex={0}
              role="region"
              aria-label={`Таблица студентов группы ${group}`}
            >
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="border-b border-line text-xs uppercase text-muted">
                  <tr>
                    <th className="py-2 pr-3">Ученик</th>
                    <th className="py-2 pr-3">Попыток</th>
                    <th className="py-2 pr-3">Лучший итог</th>
                    <th className="py-2">Последние попытки</th>
                  </tr>
                </thead>
                <tbody>
                  {groupStudents.map((student) => {
                    const best = student.attempts.reduce((max, attempt) => Math.max(max, attempt.finalScore ?? -1), -1);
                    return (
                      <tr key={student.id} className="border-b border-line/60 align-top">
                        <td className="py-3 pr-3 font-semibold text-ink">{student.displayName}</td>
                        <td className="py-3 pr-3">{student.attempts.length}</td>
                        <td className="py-3 pr-3">{best >= 0 ? best : "—"}</td>
                        <td className="py-3">
                          <div className="space-y-1">
                            {student.attempts.slice(0, 5).map((attempt) => (
                              <div key={attempt.id} className="text-xs text-muted">
                                {attempt.simulationId} · уровень {attempt.level} · {attempt.status}
                                {attempt.finalScore !== null ? ` · ${attempt.finalScore}` : ""}
                                {attempt.band ? ` ${attempt.band}` : ""}
                                {" · "}
                                {attempt.startedAt.toLocaleString("ru-RU", { timeZone: "Europe/Moscow" })}
                              </div>
                            ))}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ))}

        {groups.size === 0 ? <p className="mt-8 text-muted">Пока нет учеников.</p> : null}
      </div>
    </main>
  );
}
