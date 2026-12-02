import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Target, Users } from "lucide-react";
import { getCharacters, getPublicSimulations } from "@/lib/content";
import { renderMarkdownLite, stripInlineMarkdown } from "@/lib/markdown";
import { StartAttemptPanel } from "@/app/simulations/[id]/start-attempt-panel";
import { getCurrentStudentFromCookies } from "@/lib/current-student";
import { prisma } from "@/lib/db";
import { getLevelStates } from "@/lib/progression";
import { getSceneParticipants } from "@/lib/scene";

type Props = {
  params: Promise<{ id: string }>;
};

export default async function SimulationPage({ params }: Props) {
  const { id } = await params;
  const simulation = getPublicSimulations().find((item) => item.id === id);
  if (!simulation) {
    notFound();
  }
  const student = await getCurrentStudentFromCookies();
  const attempts = student
    ? await prisma.attempt.findMany({
        where: { studentId: student.id, simulationId: simulation.id },
        select: { simulationId: true, level: true, finalScore: true, status: true }
      })
    : [];
  const levels = getLevelStates(attempts, simulation.id);
  const scene = getSceneParticipants(simulation.speakers, simulation.firstLine, getCharacters());

  return (
    <main className="min-h-screen bg-page">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-5 lg:px-8">
          <Link href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-brand-dark">
            <ArrowLeft className="h-4 w-4" />
            В каталог
          </Link>
          <p className="text-sm text-muted">{simulation.sourceId}</p>
        </div>
        <div className="h-1 bg-brand-red" />
      </header>

      <section className="mx-auto grid max-w-6xl grid-cols-1 gap-6 px-4 py-8 lg:grid-cols-[1fr_320px] lg:px-8">
        <article className="rounded-lg border border-line bg-white p-5 shadow-sm lg:p-7">
          <p className="text-sm font-semibold uppercase text-brand">Брифинг · {simulation.sourceId}</p>
          <h1 className="mt-2 font-heading text-3xl font-bold tracking-tight text-ink">{simulation.title}</h1>

          <section className="goal-card mt-5 rounded-xl border border-brand/40 p-5 shadow-sm">
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/80 text-brand shadow-sm ring-1 ring-brand/10">
                <Target className="h-5 w-5" />
              </span>
              <p className="premium-kicker text-brand">Цель симуляции</p>
            </div>
            <div className="markdown-lite mt-3 text-lg font-medium leading-7 text-ink" dangerouslySetInnerHTML={{ __html: renderMarkdownLite(simulation.goal) }} />
          </section>

          <section className="mt-5 rounded-xl border border-line/80 bg-white/80 p-5 shadow-sm">
            <div className="flex items-center gap-2">
              <Users className="h-5 w-5 text-brand" />
              <p className="premium-kicker text-brand">Кто с кем говорит</p>
            </div>
            <p className="mt-2 text-sm text-ink">
              Вы — <strong>НОП</strong>. {scene.participants.length === 1 ? "Собеседник:" : "Собеседники:"}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {scene.participants.map((participant) => (
                <span key={participant.name} className="inline-flex flex-wrap items-center gap-1.5 rounded-full border border-line bg-page px-3 py-1 text-xs text-ink">
                  <span className="font-semibold">{participant.name}</span>
                  <span className="text-muted">{participant.role}</span>
                  {participant.speaksFirst ? <span className="rounded-full bg-brand-soft px-1.5 py-0.5 text-[10px] font-semibold text-brand-dark">первый</span> : null}
                </span>
              ))}
            </div>
            <p className="mt-3 text-xs text-muted">
              Порядок реплик: <strong className="font-semibold text-ink">{scene.turnOrder.join(" → ") || "по ходу диалога"}</strong>
              {scene.turnOrder.length < scene.participants.length ? " · остальные подключаются по ходу" : ""}
            </p>
          </section>

          <div className="mt-5 lg:hidden">
            <StartAttemptPanel simulationId={simulation.id} levels={levels} />
          </div>

          <section className="mt-7">
            <h2 className="font-heading text-2xl font-bold tracking-tight text-ink">Вводные</h2>
            <div className="markdown-lite mt-3 overflow-x-auto" dangerouslySetInnerHTML={{ __html: renderMarkdownLite(simulation.briefing) }} />
          </section>
        </article>

        <aside className="space-y-5">
          <div className="hidden lg:block">
            <StartAttemptPanel simulationId={simulation.id} levels={levels} />
          </div>

          <section className="rounded-lg border border-line bg-white p-5 shadow-sm">
            <h2 className="font-heading text-lg font-bold">Что нужно сделать</h2>
            <ol className="mt-4 space-y-3 text-sm text-ink">
              <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-bold text-brand-dark">1</span><span>Прочитайте цель и вводные, разберитесь, кто в команде и что происходит.</span></li>
              <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-bold text-brand-dark">2</span><span>Начните диалог и уточняйте то, что нужно для решения.</span></li>
              <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-bold text-brand-dark">3</span><span>Предложите решение и договоритесь о следующем шаге.</span></li>
              <li className="flex gap-3"><span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-bold text-brand-dark">4</span><span>Сделайте минимум 6 реплик, завершите диалог и получите разбор.</span></li>
            </ol>
          </section>

          <section className="rounded-lg border border-line bg-white p-5 shadow-sm">
            <h2 className="font-heading text-lg font-bold">Критерии</h2>
            <p className="mt-1 text-xs text-muted">На что смотрит разбор.</p>
            <div className="mt-4 space-y-3">
              {simulation.criteria.map((criterion) => (
                <div key={criterion.id} className="rounded-xl border border-line/70 bg-gradient-to-br from-brand-soft/80 to-white p-3 transition hover:border-brand/25 hover:shadow-sm">
                  <p className="text-sm font-semibold text-brand-dark">{criterion.title}</p>
                  <p className="mt-1 text-xs text-muted">{stripInlineMarkdown(criterion.description)}</p>
                </div>
              ))}
            </div>
          </section>
        </aside>
      </section>
    </main>
  );
}
