import Link from "next/link";
import type { Route } from "next";
import { redirect } from "next/navigation";
import { ArrowLeft, ClipboardCheck, MessageSquare, RotateCcw } from "lucide-react";
import { getAllSimulations } from "@/lib/content";
import { getCurrentStudentFromCookies } from "@/lib/current-student";
import { listStudentHistory } from "@/lib/student-history";
import { assertTrainingDatabase } from "@/lib/training-db";
import { readTrainingFeedback } from "@/lib/training-feedback-store";

export const dynamic = "force-dynamic";

const labels = {
  active: "В процессе",
  finished: "Ждёт разбора",
  graded: "Разобрана",
  grading_failed: "Ошибка разбора",
  abandoned: "Сброшена"
} as const;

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

export default async function TrainingHistoryPage() {
  await assertTrainingDatabase();
  const student = await getCurrentStudentFromCookies();
  if (!student) redirect("/login");
  const [attempts, simulations] = await Promise.all([
    listStudentHistory(student.id),
    Promise.resolve(getAllSimulations())
  ]);
  const simulationById = new Map(simulations.map((simulation) => [simulation.id, simulation]));
  return (
    <main className="min-h-screen bg-page">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-5 lg:px-8">
          <Link href="/training" className="inline-flex items-center gap-2 text-sm font-semibold text-brand-dark"><ArrowLeft className="h-4 w-4" />К выбору</Link>
          <div className="text-right">
            <p className="font-heading text-lg font-bold">История тренировок</p>
            <p className="text-xs text-muted">Отдельная история. На аттестацию не влияет.</p>
          </div>
        </div>
        <div className="h-1 bg-brand-red" />
      </header>
      <section className="mx-auto max-w-5xl px-4 py-6 lg:px-8 lg:py-8">
        {attempts.length ? (
          <div className="grid gap-3">
            {attempts.map((attempt) => {
              const simulation = simulationById.get(attempt.simulationId);
              const feedbackReady = Boolean(readTrainingFeedback(attempt.id));
              const chatHref = `/training/${attempt.simulationId}/chat?attempt=${attempt.id}`;
              return (
                <article key={attempt.id} className="rounded-2xl border border-line bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <p className="text-sm font-semibold text-brand">{simulation?.sourceId || attempt.sourceSimulationId} · уровень {attempt.level}</p>
                      <h2 className="mt-1 font-heading text-xl font-bold text-ink">{simulation?.title || attempt.simulationId}</h2>
                      <p className="mt-2 text-sm text-muted">{formatDate(attempt.startedAt)} · {labels[attempt.status]}</p>
                    </div>
                    <p className="rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand-dark">Тренировка</p>
                  </div>
                  <div className="mt-4 flex flex-wrap items-start gap-2">
                    {feedbackReady ? (
                      <Link href={`/training/review/${attempt.id}` as Route} className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 font-semibold text-white"><ClipboardCheck className="h-4 w-4" />Открыть разбор</Link>
                    ) : attempt.status === "active" ? (
                      <Link href={chatHref as Route} className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 font-semibold text-white"><MessageSquare className="h-4 w-4" />Продолжить</Link>
                    ) : (
                      <Link href={chatHref as Route} className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 font-semibold text-white"><RotateCcw className="h-4 w-4" />Открыть разговор</Link>
                    )}
                    <Link href={`/training/${attempt.simulationId}` as Route} className="rounded-md border border-line bg-white px-4 py-2 font-semibold text-brand-dark">Брифинг</Link>
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          <div className="rounded-2xl border border-line bg-white p-7 shadow-sm">
            <h1 className="font-heading text-2xl font-bold text-ink">Тренировочная история пока пустая</h1>
            <p className="mt-3 text-muted">Выберите любой сценарий и уровень — после разговора здесь появится запись и разбор.</p>
            <Link href="/training" className="mt-5 inline-flex rounded-md bg-brand px-4 py-2 font-semibold text-white">К сценариям</Link>
          </div>
        )}
      </section>
    </main>
  );
}
