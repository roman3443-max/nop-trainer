import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ChevronDown, Target, Users } from "lucide-react";
import { appConfig } from "@/lib/config";
import { getCharacters, getPublicSimulations } from "@/lib/content";
import { renderMarkdownLite, stripInlineMarkdown } from "@/lib/markdown";
import { StartAttemptPanel } from "@/app/simulations/[id]/start-attempt-panel";
import { C51Overview } from "@/app/simulations/[id]/c51-overview";
import { getC51Agreements } from "@/lib/c51-overview";
import { getCurrentStudentFromCookies } from "@/lib/current-student";
import { prisma } from "@/lib/db";
import { getLevelStates, passingAttempt } from "@/lib/progression";
import { keyActionDoneForAttempt } from "@/lib/key-action";
import { c51MetaFromPublicJson } from "@/lib/grading/c51-decision";
import { getSceneParticipants } from "@/lib/scene";

type Props = {
  params: Promise<{ id: string }>;
};

function splitBriefing(markdown: string) {
  const intro: string[] = [];
  const tables: string[] = [];
  let tableBlock: string[] = [];
  const flushTable = () => {
    if (tableBlock.length) {
      tables.push(tableBlock.join("\n"));
      tableBlock = [];
    }
  };
  for (const line of markdown.split("\n")) {
    if (line.trim().startsWith("|")) {
      tableBlock.push(line);
      continue;
    }
    flushTable();
    intro.push(line);
  }
  flushTable();
  return { intro: intro.join("\n").trim(), tables: tables.join("\n\n").trim() };
}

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
        select: {
          id: true,
          simulationId: true,
          level: true,
          finalScore: true,
          status: true,
          startedAt: true,
          rulesVersion: true,
          grade: { select: { publicJson: true } }
        }
      })
    : [];
  const progressAttempts = attempts.map((attempt) => ({
    ...attempt,
    ...c51MetaFromPublicJson(attempt.grade?.publicJson),
    keyActionDone: keyActionDoneForAttempt({
      simulationId: attempt.simulationId,
      rulesVersion: attempt.rulesVersion,
      publicJson: attempt.grade?.publicJson
    })
  }));
  const levels = getLevelStates(progressAttempts, simulation.id);
  const scene = getSceneParticipants(simulation.speakers, simulation.firstLine, getCharacters());
  const briefing = splitBriefing(simulation.briefing);
  const activeAttempt = attempts.find((attempt) => attempt.status === "active");

  if (simulation.id === "c5-1") {
    return (
      <main className="min-h-screen bg-page">
        <header className="border-b border-line bg-white">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4 lg:px-8">
            <Link href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-brand-dark">
              <ArrowLeft className="h-4 w-4" />
              К маршруту
            </Link>
            <p className="text-sm text-muted">{simulation.sourceId}</p>
          </div>
          <div className="h-1 bg-brand-red" />
        </header>

        <section className="mx-auto max-w-4xl px-4 py-5 lg:px-8 lg:py-8">
          <C51Overview task={simulation.goal} agreements={getC51Agreements(simulation.briefing)} teamTable={briefing.tables}>
            <StartAttemptPanel
              simulationId={simulation.id}
              levels={levels}
              compact
              primaryLabel="Начать диалог"
              helperText={`Минимум ${appConfig.minStudentMessagesForGrading} реплик перед разбором.`}
              activeAttemptId={activeAttempt?.id}
              initialLevel={activeAttempt?.level}
            />
          </C51Overview>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-page">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-4 lg:px-8">
          <Link href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-brand-dark">
            <ArrowLeft className="h-4 w-4" />
            К маршруту
          </Link>
          <p className="text-sm text-muted">{simulation.sourceId}</p>
        </div>
        <div className="h-1 bg-brand-red" />
      </header>

      <section className="mx-auto max-w-4xl px-4 py-5 lg:px-8 lg:py-8">
        <article className="space-y-5">
          <div className="rounded-2xl border border-line/80 bg-white p-5 shadow-sm lg:p-7">
            <p className="text-xs font-semibold uppercase tracking-wide text-brand">Брифинг · {simulation.sourceId}</p>
            <h1 className="mt-1 font-heading text-3xl font-bold tracking-tight text-ink lg:text-4xl">{simulation.title}</h1>

            <section className="goal-card mt-5 rounded-xl border border-brand/40 p-4 shadow-sm lg:p-5">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/80 text-brand shadow-sm ring-1 ring-brand/10">
                  <Target className="h-5 w-5" />
                </span>
                <p className="premium-kicker text-brand">Ваша задача</p>
              </div>
              <div className="markdown-lite mt-3 text-base font-medium leading-7 text-ink lg:text-lg" dangerouslySetInnerHTML={{ __html: renderMarkdownLite(simulation.goal) }} />
            </section>

            <section className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-line/80 bg-page/60 px-4 py-3">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink"><Users className="h-4 w-4 text-brand" />С кем говорите:</span>
              {scene.participants.map((participant) => (
                <span key={participant.name} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-2.5 py-1 text-xs text-ink">
                  <span className="font-semibold">{participant.name}</span>
                  <span className="text-muted">{participant.role}</span>
                  {participant.speaksFirst ? <span className="rounded-full bg-brand-soft px-1.5 py-0.5 text-[10px] font-semibold text-brand-dark">начинает</span> : null}
                </span>
              ))}
            </section>

            <div className="mt-5">
              <h2 className="font-heading text-xl font-bold tracking-tight text-ink">Вводные</h2>
            <div className="markdown-lite mt-3 overflow-x-auto text-sm leading-6 text-ink" dangerouslySetInnerHTML={{ __html: renderMarkdownLite(briefing.intro) }} />
            {briefing.tables ? (
              <details className="group mt-4 rounded-xl border border-line bg-page/50">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-brand-dark">
                  <span>Таблица отдела и данные CRM</span>
                  <ChevronDown className="h-4 w-4 transition group-open:rotate-180" />
                </summary>
                <div className="markdown-lite overflow-x-auto border-t border-line px-2 pb-3 pt-2 text-sm leading-6 text-ink" dangerouslySetInnerHTML={{ __html: renderMarkdownLite(briefing.tables) }} />
              </details>
            ) : null}
            </div>
            <div className="mt-5">
              <StartAttemptPanel simulationId={simulation.id} levels={levels} compact
                initialLevel={activeAttempt?.level ?? levels.find(item => item.unlocked && !passingAttempt(progressAttempts, simulation.id, item.level))?.level}
                activeAttemptId={activeAttempt?.id} primaryLabel="Начать диалог"
                helperText="После 6 реплик нажмите «Завершить», чтобы получить разбор." />
            </div>
          </div>

          <section className="rounded-2xl border border-line/80 bg-white p-5 shadow-sm lg:p-7">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-left">
                <div>
                  <h2 className="font-heading text-xl font-bold tracking-tight text-ink">На что смотрит разбор</h2>
                  <p className="mt-1 text-xs text-muted">6 критериев, каждый до 2 баллов</p>
                </div>
                <span className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-2 text-xs font-semibold text-brand-dark">
                  Посмотреть 6 критериев
                  <ChevronDown className="h-4 w-4 transition group-open:rotate-180" />
                </span>
              </summary>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">
                {simulation.criteria.map((criterion, index) => (
                  <div key={criterion.id} className="rounded-xl border border-line/70 bg-gradient-to-br from-brand-soft/70 to-white p-3">
                    <p className="text-xs font-bold uppercase tracking-wide text-brand">Критерий {index + 1}</p>
                    <p className="mt-1 text-sm font-semibold text-brand-dark">{criterion.title}</p>
                    <p className="mt-1 text-xs text-muted">{stripInlineMarkdown(criterion.description)}</p>
                  </div>
                ))}
              </div>
              {simulation.avoid.length ? (
                <div className="mt-4 rounded-xl border border-brand-red/25 bg-brand-red/5 p-3">
                  <p className="text-xs font-bold uppercase tracking-wide text-brand-red">Чего избегать (красные флаги)</p>
                  <ul className="mt-2 space-y-1.5">
                    {simulation.avoid.map((flag) => (
                      <li key={flag.id} className="flex gap-2 text-xs leading-5 text-ink">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-red" aria-hidden="true" />
                        <span>{flag.title}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </details>
          </section>
        </article>

      </section>
    </main>
  );
}
