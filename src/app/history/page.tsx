import Link from "next/link";
import type { Route } from "next";
import { redirect } from "next/navigation";
import { ArrowLeft, ClipboardCheck, MessageSquare, RotateCcw } from "lucide-react";
import { getAllSimulations } from "@/lib/content";
import { getCurrentStudentFromCookies } from "@/lib/current-student";
import { prisma } from "@/lib/db";
import { GradeButton } from "@/app/history/grade-button";

const statusLabels = {
  active: "В процессе",
  finished: "Ждёт разбора",
  graded: "Разобрана",
  grading_failed: "Ошибка разбора",
  abandoned: "Сброшена"
};

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

function resultText(attempt: { rawScore: number | null; penalty: number | null; finalScore: number | null }) {
  if (attempt.finalScore === null) {
    return "—";
  }
  return `${attempt.finalScore}/12${attempt.penalty ? ` (до штрафов ${attempt.rawScore}/12)` : ""}`;
}

export default async function HistoryPage() {
  const student = await getCurrentStudentFromCookies();
  if (!student) {
    redirect("/login");
  }

  const [attempts, simulations] = await Promise.all([
    prisma.attempt.findMany({
      where: { studentId: student.id },
      include: {
        _count: { select: { messages: true } }
      },
      orderBy: { startedAt: "desc" }
    }),
    Promise.resolve(getAllSimulations())
  ]);
  const simulationById = new Map(simulations.map((simulation) => [simulation.id, simulation]));

  return (
    <main className="min-h-screen bg-page">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-5 lg:px-8">
          <Link href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-brand-dark">
            <ArrowLeft className="h-4 w-4" />
            В каталог
          </Link>
          <p className="font-heading text-lg font-bold">История попыток</p>
        </div>
        <div className="h-1 bg-brand-red" />
      </header>
      <section className="mx-auto max-w-5xl px-4 py-6 lg:px-8 lg:py-8">
        {attempts.length ? (
          <div className="grid gap-3">
            {attempts.map((attempt) => {
              const simulation = simulationById.get(attempt.simulationId);
              const chatHref = `/simulations/${attempt.simulationId}/chat?attempt=${attempt.id}`;
              return (
                <article key={attempt.id} className="rounded-lg border border-line bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-brand">{simulation?.sourceId || attempt.sourceSimulationId} · уровень {attempt.level}</p>
                      <h2 className="mt-1 font-heading text-xl font-bold text-ink">{simulation?.title || attempt.simulationId}</h2>
                      <p className="mt-2 text-sm text-muted">{formatDate(attempt.startedAt)} · {statusLabels[attempt.status]}</p>
                    </div>
                    <div className="text-right">
                      <p className="font-heading text-2xl font-bold text-ink">{resultText(attempt)}</p>
                      <p className="mt-1 text-sm text-muted">Сообщений: {attempt._count.messages}</p>
                    </div>
                  </div>
                  <div className="mt-4 flex flex-wrap items-start gap-2">
                    {attempt.status === "graded" ? (
                      <Link
                        href={`/attempts/${attempt.id}/review` as Route}
                        className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 font-semibold text-white"
                      >
                        <ClipboardCheck className="h-4 w-4" />
                        Открыть разбор
                      </Link>
                    ) : attempt.status === "active" ? (
                      <Link
                        href={chatHref as Route}
                        className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 font-semibold text-white"
                      >
                        <MessageSquare className="h-4 w-4" />
                        Продолжить
                      </Link>
                    ) : attempt.status === "abandoned" ? (
                      <Link
                        href={`/simulations/${attempt.simulationId}` as Route}
                        className="inline-flex items-center gap-2 rounded-md border border-line bg-white px-4 py-2 font-semibold text-brand-dark"
                      >
                        <RotateCcw className="h-4 w-4" />
                        Начать заново
                      </Link>
                    ) : (
                      <GradeButton attemptId={attempt.id} retry={attempt.status === "grading_failed"} />
                    )}
                    <Link href={`/simulations/${attempt.simulationId}` as Route} className="rounded-md border border-line bg-white px-4 py-2 font-semibold text-brand-dark">
                      Брифинг
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="rounded-lg border border-line bg-white p-7 shadow-sm">
            <h1 className="font-heading text-2xl font-bold text-ink">История пока пустая</h1>
            <p className="mt-3 text-muted">Начните первую симуляцию из каталога, и здесь появятся попытки, статусы и разборы.</p>
            <Link href="/" className="mt-5 inline-flex rounded-md bg-brand px-4 py-2 font-semibold text-white">
              К симуляциям
            </Link>
          </div>
        )}
      </section>
    </main>
  );
}
