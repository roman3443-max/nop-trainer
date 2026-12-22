import { NeuralField } from "./neural";
import { Headphones, ChartNoAxesCombined, Target, CalendarClock, Workflow, MessagesSquare, UsersRound, ClipboardCheck, ScanLine } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import type { Route } from "next";
import { ArrowRight, Award, BookOpenText, CheckCircle2, Lock, LogIn, PlayCircle, ShieldCheck } from "lucide-react";
import { appConfig } from "@/lib/config";
import { getCharacters, getPublicSimulations } from "@/lib/content";
import { getCurrentStudentFromCookies } from "@/lib/current-student";
import { prisma } from "@/lib/db";
import { getLevelStates, passingAttempt } from "@/lib/progression";
import { certificationSlots, isCertified } from "@/lib/certification";
import { keyActionDoneForAttempt } from "@/lib/key-action";
import { c51MetaFromPublicJson } from "@/lib/grading/c51-decision";
import { LogoutButton } from "@/app/logout-button";

const modules = [
  { number: "0", title: "Разминка", simulationIds: ["c0"] },
  { number: "1", title: "Диагностика", simulationIds: ["c1"] },
  { number: "2", title: "Планирование", simulationIds: ["c2", "c2-2"] },
  { number: "3", title: "Исполнение", simulationIds: ["c3"] },
  { number: "4", title: "Обратная связь", simulationIds: ["c4-1", "c4-2"] },
  { number: "5", title: "Контроль и прогноз", simulationIds: ["c5-1", "c5-2"] }
];

type RoadmapNodeProps = {
  simulation: ReturnType<typeof getPublicSimulations>[number];
  attempts: Array<{ simulationId: string; level: number; finalScore: number | null; status: string; id: string }>;
  recommended: boolean;
  characterRoles: Map<string, string>;
};

function RoadmapNode({ simulation, attempts, recommended, characterRoles }: RoadmapNodeProps) {
  const index = modules.flatMap(m=>m.simulationIds).indexOf(simulation.id);
  const Icon = [Headphones, ChartNoAxesCombined, Target, CalendarClock, Workflow, MessagesSquare, UsersRound, ClipboardCheck, ScanLine][index] ?? Target;
  const simulationAttempts = attempts.filter((attempt) => attempt.simulationId === simulation.id);
  const active = simulationAttempts.find((attempt) => attempt.status === "active");
  const best = simulationAttempts
    .filter((attempt) => attempt.status === "graded")
    .reduce((value, attempt) => Math.max(value, attempt.finalScore ?? -1), -1);
  const levels = getLevelStates(attempts, simulation.id);
  const href = active ? `/simulations/${simulation.id}/chat?attempt=${active.id}` : `/simulations/${simulation.id}`;

  return (
    <Link
      href={href as Route}
      className={`case-card case-${index%3} group ${recommended ? "recommended" : ""}`}
    >
      <div className="case-top">
        <div className="case-icon"><Icon size={21}/></div>
        <span>{simulation.sourceId} · {modules.find(m=>m.simulationIds.includes(simulation.id))?.title}</span>
        {recommended && <i aria-label="Текущий шаг" title="Текущий шаг" />}
      </div>
      <h3>{simulation.title}</h3>
      <p className="case-people">{simulation.speakers.map(name=>name+(simulation.speakers.length===1 && characterRoles.get(name) ? " · "+characterRoles.get(name) : "")).join(", ")}</p>
      <div className="mt-auto flex items-end justify-between gap-3 pt-4">
        <div className="flex items-center gap-1.5">
          {levels.map((level) => {
            const passed = passingAttempt(attempts, simulation.id, level.level);
            const opened = level.unlocked;
            return (
              <span
                key={level.level}
                title={passed ? `Уровень ${level.level}: пройден` : opened ? `Уровень ${level.level}: открыт` : level.lockReason ?? "Закрыт"}
                className={`inline-flex h-7 min-w-8 items-center justify-center gap-1 rounded-md border px-1.5 text-[11px] font-bold ${
                  passed
                    ? "border-success/40 bg-success/10 text-success"
                    : opened
                      ? "border-brand/30 bg-brand-soft text-brand-dark"
                      : "border-line bg-page text-muted"
                }`}
              >
                {!opened ? <Lock className="h-3 w-3" /> : passed ? <CheckCircle2 className="h-3 w-3" /> : null}
                У{level.level}
              </span>
            );
          })}
        </div>
        <span className="shrink-0 text-xs font-semibold tabular-nums text-ink">{best >= 0 ? `${best}/12` : "—"}</span>
      </div>

      <div className="mt-3 flex items-center justify-between border-t border-line/60 pt-3 text-xs">
        <span className="text-muted">{active ? "Попытка идёт" : "Открыть брифинг"}</span>
        <ArrowRight className="h-4 w-4 text-brand transition group-hover:translate-x-0.5" />
      </div>
    </Link>
  );
}

export default async function HomePage() {
  const simulations = getPublicSimulations();
  const characters = getCharacters();
  const student = await getCurrentStudentFromCookies();
  const attempts = student
    ? await prisma.attempt.findMany({
        where: { studentId: student.id },
        select: {
          id: true,
          simulationId: true,
          level: true,
          finalScore: true,
          rawScore: true,
          penalty: true,
          gradedAt: true,
          startedAt: true,
          status: true,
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
  const certificationAttempts = progressAttempts.map((attempt) => ({
    ...attempt,
    criticalViolation: attempt.criticalViolation,
    gradingStatus: attempt.gradingStatus
  }));
  const slots = certificationSlots(certificationAttempts);
  const certified = isCertified(certificationAttempts);
  const completedSimulations = new Set(
    progressAttempts
      .filter((attempt) => passingAttempt([attempt], attempt.simulationId, attempt.level))
      .map((attempt) => attempt.simulationId)
  ).size;
  const characterRoles = new Map(characters.map((character) => [character.name, character.role]));
  const activeAttempt = attempts.find((attempt) => attempt.status === "active");
  const nextSimulation =
    simulations.find((simulation) =>
      getLevelStates(progressAttempts, simulation.id).some(
        (level) => level.unlocked && !passingAttempt(progressAttempts, simulation.id, level.level)
      )
    ) ?? simulations[0];
  const nextLevel =
    getLevelStates(progressAttempts, nextSimulation.id).find(
      (level) => level.unlocked && !passingAttempt(progressAttempts, nextSimulation.id, level.level)
    )?.level ?? 1;
  const nextHref = student
    ? activeAttempt
      ? `/simulations/${activeAttempt.simulationId}/chat?attempt=${activeAttempt.id}`
      : `/simulations/${nextSimulation.id}`
    : "/login";
  const recommendedId = activeAttempt?.simulationId ?? nextSimulation.id;
  const startedSimulations = new Set(attempts.map((attempt) => attempt.simulationId)).size;
  const progress = Math.round((completedSimulations / simulations.length) * 100);
  const certificationLabel = certified ? "Аттестация пройдена" : `Аттестация: ${slots.filter((slot) => slot.complete).length}/3`;

  return (
    <main className="studio-main min-h-screen bg-page">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="flex items-center gap-3">
            <div className="relative h-9 w-24 shrink-0 sm:h-10 sm:w-28">
              <Image src="/brand/logo_berg.png" alt="BERG" fill sizes="112px" className="object-contain" priority />
            </div>
            <div>
              <p className="font-heading text-lg font-bold leading-tight text-ink sm:text-xl">AI Тренажёр</p>
              <p className="hidden text-xs text-muted sm:block">Для руководителей продаж</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {student ? <span className="mr-1 hidden text-sm text-muted md:inline">{student.displayName}</span> : null}
            {student ? <Link href="/onboarding?revisit=1" className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-2 text-xs font-semibold text-brand-dark"><BookOpenText className="h-4 w-4" />Как заниматься</Link> : null}
            {student ? <LogoutButton /> : <Link href="/login" className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white"><LogIn className="h-4 w-4" />Войти</Link>}
            <Link href="/history" className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-2 text-xs font-semibold text-brand-dark"><Award className="h-4 w-4" />История</Link>
          </div>
        </div>
        <div className="h-1 bg-brand-red" />
      </header>

      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-8">
        <section className="studio-hero">
          <NeuralField />
          <div className="hero-copy">
            <p className="signal-label"><i/>{student ? (activeAttempt ? "Диалог начат" : "Следующая симуляция") : "AI-тренажёр · Практика НОП"}</p>
            <h1>{student ? (simulations.find(sim=>sim.id===activeAttempt?.simulationId) ?? nextSimulation).title : <>Управленческие<br/><em>симуляции</em></>}</h1>
            <p className="hero-intro">{student ? (activeAttempt ? "Вернитесь к разговору с последней реплики." : "Изучите ситуацию, проведите разговор и получите разбор своих решений.") : "Тренируйте сложные разговоры с командой. ИИ играет роль сотрудника и разбирает ваши решения."}</p>
            {student && <>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted">
                <span><strong className="text-ink">{completedSimulations} из {simulations.length}</strong> с пройденным уровнем</span>
                <span className="h-1 w-1 rounded-full bg-line" />
                <span>{startedSimulations} начато</span>
                <span className="h-1 w-1 rounded-full bg-line" />
                <span className="inline-flex items-center gap-1"><ShieldCheck className="h-3.5 w-3.5 text-success" />{certificationLabel}</span>
              </div>
              <div className="mt-3 h-1.5 max-w-md overflow-hidden rounded-full bg-line">
                <div className="h-full rounded-full bg-gradient-to-r from-brand to-brand-dark transition-[width]" style={{ width: `${progress}%` }} />
              </div>
            </>}
            <Link
              href={nextHref as Route}
              className="hero-cta premium-button inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-semibold text-white"
            >
              <PlayCircle className="h-4 w-4" />
              {student ? (activeAttempt ? "Продолжить" : `Начать ${nextSimulation.sourceId} · У${nextLevel}`) : "Войти и начать"}
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </section>

        <section className="course-board">
          <div className="course-heading"><h2>Маршрут обучения</h2><span>6 модулей · 9 симуляций</span></div>
          <div className="case-grid">
            {modules.flatMap(m=>m.simulationIds).map(id=>{
              const simulation=simulations.find(sim=>sim.id===id);
              return simulation ? <RoadmapNode key={id} simulation={simulation} attempts={progressAttempts}
                recommended={student != null && id===recommendedId} characterRoles={characterRoles}/> : null;
            })}
          </div>
        </section>
        {student && <details className="mt-6 rounded-2xl border border-line bg-white p-4">
          <summary className="cursor-pointer font-semibold text-brand-dark">Что нужно для аттестации</summary>
          <p className="mt-3 text-sm">Выполните три задания на уровне 3. В каждом наберите минимум 9 баллов до штрафов и не получите ни одного штрафа.</p>
          <ol className="mt-2 list-decimal space-y-2 pl-6 text-sm">
            {slots.map((slot, i) => <li key={i}>{slot.simulationIds.map(id => simulations.find(sim => sim.id === id)?.title).join(" или ")}{slot.complete && " ✓ Зачтено"}</li>)}
          </ol>
        </details>}

        <section className="mt-8 grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-line/80 bg-white/80 p-4 shadow-sm">
            <p className="text-xs text-muted">Порог перехода</p>
            <p className="mt-1 font-heading text-2xl font-bold text-success">{appConfig.levelUnlockScore}/12</p>
            <p className="mt-1 text-xs text-muted">и 2/2 за ключевое действие в той же попытке</p>
          </div>
          <div className="rounded-xl border border-line/80 bg-white/80 p-4 shadow-sm">
            <p className="text-xs text-muted">Лучший результат</p>
            <p className="mt-1 font-heading text-2xl font-bold text-ink">
              {attempts.some((attempt) => attempt.status === "graded") ? `${Math.max(...attempts.filter((attempt) => attempt.status === "graded").map((attempt) => attempt.finalScore ?? 0))}/12` : "—"}
            </p>
            <p className="mt-1 text-xs text-muted">по всем попыткам</p>
          </div>
          <div className="rounded-xl border border-line/80 bg-white/80 p-4 shadow-sm">
            <p className="text-xs text-muted">Как устроен уровень</p>
            <p className="mt-1 text-sm font-semibold text-ink">6 критериев × 2 балла</p>
            <p className="mt-1 text-xs text-muted">Для перехода нужны минимум 10 из 12 баллов и 2 из 2 за ключевое действие.</p>
          </div>
        </section>
      </div>
    </main>
  );
}
