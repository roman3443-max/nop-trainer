import Link from "next/link";
import type { Route } from "next";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, PlayCircle, Target, Users } from "lucide-react";
import { appConfig } from "@/lib/config";
import { getCharacters, getPublicSimulations } from "@/lib/content";
import { getC51Agreements } from "@/lib/c51-overview";
import { getCurrentStudentFromCookies } from "@/lib/current-student";
import { prisma } from "@/lib/db";
import { renderMarkdownLite } from "@/lib/markdown";
import { getSceneParticipants } from "@/lib/scene";
import { assertTrainingDatabase, pilotOnly } from "@/lib/training-db";
import { C51Overview } from "@/app/simulations/[id]/c51-overview";
import { TrainingLevelButtons } from "@/app/training/[id]/level-buttons";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ id: string }> };

function splitBriefing(markdown: string) {
  const intro: string[] = [];
  const tables: string[] = [];
  let table: string[] = [];
  const flush = () => {
    if (table.length) {
      tables.push(table.join("\n"));
      table = [];
    }
  };
  for (const line of markdown.split("\n")) {
    if (line.trim().startsWith("|")) {
      table.push(line);
    } else {
      flush();
      intro.push(line);
    }
  }
  flush();
  return { intro: intro.join("\n").trim(), tables: tables.join("\n\n").trim() };
}

export default async function TrainingBriefingPage({ params }: Props) {
  await assertTrainingDatabase();
  const student = await getCurrentStudentFromCookies();
  if (!student) redirect("/login");
  const { id } = await params;
  const simulation = getPublicSimulations().find((item) => item.id === id);
  if (!simulation) notFound();
  const activeAttempts = await prisma.attempt.findMany({
    where: { studentId: student.id, simulationId: simulation.id, status: "active" },
    select: { level: true }
  });
  const activeLevels = activeAttempts.map((attempt) => attempt.level);
  const scene = getSceneParticipants(simulation.speakers, simulation.firstLine, getCharacters());
  const briefing = splitBriefing(simulation.briefing);
  const start = (
    <div>
      <p className="mb-2 text-sm font-semibold text-ink">{pilotOnly() ? "Пилот · уровень 1" : "Выберите уровень"}</p>
      <TrainingLevelButtons firstOnly={pilotOnly()} simulationId={simulation.id} activeLevels={activeLevels} />
      <p className="mt-2 text-xs text-muted">Можно повторять. Результат не влияет на аттестацию.</p>
    </div>
  );

  return (
    <main className="min-h-screen bg-page">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-4 lg:px-8">
          <Link href="/training" className="inline-flex items-center gap-2 text-sm font-semibold text-brand-dark">
            <ArrowLeft className="h-4 w-4" />К выбору
          </Link>
          <p className="text-sm font-semibold text-brand">Тренировка · {simulation.sourceId}</p>
        </div>
        <div className="h-1 bg-brand-red" />
      </header>
      <section className="mx-auto max-w-4xl px-4 py-5 lg:px-8 lg:py-8">
        {simulation.id === "c5-1" ? (
          <C51Overview task={simulation.goal} agreements={getC51Agreements(simulation.briefing)} teamTable={briefing.tables}>
            {start}
          </C51Overview>
        ) : (
          <div className="rounded-2xl border border-line/80 bg-white p-5 shadow-sm lg:p-7">
            <p className="text-xs font-semibold uppercase tracking-wide text-brand">Брифинг · {simulation.sourceId}</p>
            <h1 className="mt-1 font-heading text-3xl font-bold tracking-tight text-ink lg:text-4xl">{simulation.title}</h1>
            <section className="mt-5 rounded-xl border border-brand/40 bg-white p-4 shadow-sm">
              <div className="flex items-center gap-2 text-brand">
                <Target className="h-5 w-5" />
                <p className="text-xs font-semibold uppercase tracking-wide">Ваша задача</p>
              </div>
              <div className="markdown-lite mt-3 text-base font-medium leading-7 text-ink" dangerouslySetInnerHTML={{ __html: renderMarkdownLite(simulation.goal) }} />
            </section>
            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-muted">
              <Users className="h-4 w-4 text-brand" />
              {scene.participants.map((participant) => (
                <span key={participant.name} className="rounded-full border border-line bg-white px-2.5 py-1 text-ink">
                  <strong>{participant.name}</strong> · {participant.role}
                </span>
              ))}
            </div>
            <div className="markdown-lite mt-5 overflow-x-auto text-sm leading-6 text-ink" dangerouslySetInnerHTML={{ __html: renderMarkdownLite(briefing.intro) }} />
            {briefing.tables ? (
              <details className="mt-4 rounded-xl border border-line bg-page/50">
                <summary className="cursor-pointer px-4 py-3 text-sm font-semibold text-brand-dark">Таблица отдела и данные CRM</summary>
                <div className="markdown-lite overflow-x-auto border-t border-line px-2 pb-3 pt-2 text-sm leading-6 text-ink" dangerouslySetInnerHTML={{ __html: renderMarkdownLite(briefing.tables) }} />
              </details>
            ) : null}
            <div className="mt-5 border-t border-line pt-4">
              <p className="mb-2 flex items-center gap-2 text-sm text-muted">
                <PlayCircle className="h-4 w-4 text-brand" />
                Минимум {appConfig.minStudentMessagesForGrading} реплик перед разбором. После разговора можно повторить уровень новой попыткой.
              </p>
              {start}
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
