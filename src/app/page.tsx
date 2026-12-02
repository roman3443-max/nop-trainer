import Image from "next/image";
import Link from "next/link";
import type { Route } from "next";
import { ArrowRight, Award, BookOpenText, CheckCircle2, Lock, LogIn, Medal, PlayCircle, ShieldCheck, Star } from "lucide-react";
import { appConfig } from "@/lib/config";
import { getCharacters, getPublicSimulations } from "@/lib/content";
import { getCurrentStudentFromCookies } from "@/lib/current-student";
import { prisma } from "@/lib/db";
import { getLevelStates } from "@/lib/progression";
import { certificationSlots, isCertified } from "@/lib/certification";
import { stripInlineMarkdown } from "@/lib/markdown";
import { LogoutButton } from "@/app/logout-button";

function initials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("");
}

function moduleOf(simulationId: string) {
  return simulationId === "c0" ? "0" : simulationId.slice(1).split("-")[0];
}

export default async function HomePage() {
  const simulations = getPublicSimulations();
  const characters = getCharacters();
  const student = await getCurrentStudentFromCookies();
  const attempts = student
    ? await prisma.attempt.findMany({
        where: { studentId: student.id },
        select: { id: true, simulationId: true, level: true, finalScore: true, rawScore: true, penalty: true, gradedAt: true, startedAt: true, status: true }
      })
    : [];
  const badges = student
    ? await prisma.studentBadge.findMany({ where: { studentId: student.id }, select: { badgeId: true, earnedAt: true }, orderBy: { earnedAt: "desc" } })
    : [];
  const earnedBadgeIds = new Set(badges.map((badge) => badge.badgeId));
  const slots = certificationSlots(attempts);
  const certified = isCertified(attempts);
  const completedSimulations = new Set(
    attempts.filter((attempt) => attempt.status === "graded" && (attempt.finalScore ?? 0) >= appConfig.levelUnlockScore).map((attempt) => attempt.simulationId)
  ).size;
  const gradedAttempts = attempts.filter((attempt) => attempt.status === "graded");
  const bestScore = gradedAttempts.reduce((best, attempt) => Math.max(best, attempt.finalScore ?? 0), 0);
  const characterByName = new Map(characters.map((character) => [character.name, character]));
  const activeAttempt = attempts.find((attempt) => attempt.status === "active");
  const activeSimulation = activeAttempt ? simulations.find((simulation) => simulation.id === activeAttempt.simulationId) : null;
  const nextSimulation =
    simulations.find((simulation) =>
      getLevelStates(attempts, simulation.id).some(
        (level) => level.unlocked && (level.bestScore === null || level.bestScore < appConfig.levelUnlockScore)
      )
    ) ?? simulations[0];
  const nextLevel =
    getLevelStates(attempts, nextSimulation.id).find(
      (level) => level.unlocked && (level.bestScore === null || level.bestScore < appConfig.levelUnlockScore)
    )?.level ?? 1;
  const nextHref = activeAttempt
    ? `/simulations/${activeAttempt.simulationId}/chat?attempt=${activeAttempt.id}`
    : `/simulations/${nextSimulation.id}`;
  const nextTitle = activeAttempt ? activeSimulation?.title ?? activeAttempt.simulationId : nextSimulation.title;

  return (
    <main className="min-h-screen bg-page">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-7xl flex-col gap-4 px-4 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-8">
          <div className="flex items-center gap-4">
            <div className="relative h-10 w-28">
              <Image src="/brand/logo_berg.png" alt="BERG" fill sizes="112px" className="object-contain" priority />
            </div>
            <div>
              <h1 className="font-heading text-2xl font-bold tracking-tight text-ink">Тренажёр к курсу для НОП</h1>
              <p className="text-sm text-muted">Управленческие симуляции по циклу: факты, решение, исполнение, контроль.</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {student ? <Link href="/onboarding?revisit=1" className="inline-flex items-center gap-2 rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-brand-dark shadow-sm"><BookOpenText className="h-4 w-4" />Как заниматься</Link> : null}
            {student ? (
              <LogoutButton />
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white shadow-sm"
              >
                <LogIn className="h-4 w-4" />
                Войти
              </Link>
            )}
            <Link
              href="/history"
              className="inline-flex items-center gap-2 rounded-md border border-line bg-white px-4 py-2 text-sm font-semibold text-brand-dark shadow-sm"
            >
              <Award className="h-4 w-4" />
              История
            </Link>
          </div>
        </div>
        <div className="h-1 bg-brand-red" />
      </header>

      <section className="mx-auto grid max-w-7xl grid-cols-1 gap-6 px-4 py-6 lg:grid-cols-[1fr_360px] lg:px-8 lg:py-8">
        <div className="space-y-6">
          <section className="relative overflow-hidden rounded-lg border border-line bg-white p-6 shadow-sm">
            <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-brand via-brand/40 to-brand-red/60" />
            <div className="flex items-start justify-between gap-6">
              <div>
                <p className="premium-kicker text-brand">Профиль ученика</p>
                <h2 className="mt-2 font-heading text-3xl font-bold tracking-tight text-ink">{student ? student.displayName : "Войдите, чтобы сохранять прогресс"}</h2>
                <p className="mt-3 max-w-3xl text-muted">
                  {student
                    ? "Ваши попытки и результаты сохраняются. Следующий уровень открывается после результата 10/12 или выше."
                    : "Брифинги доступны для просмотра. Войдите по имени, группе и PIN, чтобы начать попытку и сохранять результаты."}
                </p>
              </div>
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-brand-soft to-white text-xl font-bold text-brand-dark ring-1 ring-brand/15">НО</div>
            </div>
            <div className="mt-6 flex flex-col gap-3 rounded-xl border border-brand/70 bg-gradient-to-br from-brand-soft via-white to-brand-soft p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="premium-kicker text-brand">Следующий шаг</p>
                <p className="mt-1 text-ink">
                  {student
                    ? activeAttempt
                      ? `Продолжите попытку ${nextTitle}, уровень ${activeAttempt.level}.`
                      : `Начните ${nextTitle} — уровень ${nextLevel}.`
                    : "Войдите, чтобы начать первую попытку и сохранять прогресс."}
                </p>
              </div>
              <Link
                href={(student ? nextHref : "/login") as Route}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2 font-semibold text-white"
              >
                {student ? (activeAttempt ? "Продолжить" : "Начать") : "Войти"}
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
            <div className="mt-6 grid grid-cols-3 gap-2 sm:gap-4">
              <div className="rounded-xl border border-line/80 bg-gradient-to-br from-brand-soft to-white p-4 shadow-sm">
                <p className="text-sm text-muted">Симуляций</p>
                <p className="mt-1 font-heading text-3xl font-bold text-brand-dark">{student ? `${completedSimulations}/${simulations.length}` : `${simulations.length}`}</p>
              </div>
              <div className="rounded-xl border border-line/80 bg-white p-4 shadow-sm">
                <p className="text-sm text-muted">Лучший результат</p>
                <p className="mt-1 font-heading text-3xl font-bold text-ink">{student && gradedAttempts.length ? `${bestScore}/12` : "—"}</p>
              </div>
              <div className="rounded-xl border border-line/80 bg-white p-4 shadow-sm">
                <p className="text-sm text-muted">Порог перехода</p>
                <p className="mt-1 font-heading text-3xl font-bold text-success">{appConfig.levelUnlockScore}+</p>
              </div>
            </div>
            <div className="mt-6">
              <div className="flex items-center gap-2">
                <Medal className="h-5 w-5 text-reward" />
                <h3 className="font-heading text-lg font-bold text-ink">Бейджи</h3>
                <span className="text-sm text-muted">{earnedBadgeIds.size}/{appConfig.badges.length}</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {appConfig.badges.map((badge) => {
                  const earned = earnedBadgeIds.has(badge.id);
                  return (
                    <span key={badge.id} title={badge.condition} className={`rounded-full border px-3 py-1 text-xs font-semibold transition duration-200 hover:-translate-y-0.5 ${earned ? "border-reward/70 bg-reward/10 text-ink shadow-sm" : "border-line bg-page text-muted hover:border-brand/30 hover:bg-brand-soft/60"}`}>
                      {earned ? "★" : "○"} {badge.title}
                    </span>
                  );
                })}
              </div>
            </div>
          </section>

          <section>
            <div className="mb-4 flex items-center justify-between">
              <h2 className="font-heading text-2xl font-bold text-ink">Каталог симуляций</h2>
              <p className="text-sm text-muted">Модули 0-5</p>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:gap-5">
              {simulations.map((simulation) => {
                const simulationAttempts = attempts.filter((attempt) => attempt.simulationId === simulation.id);
                const active = simulationAttempts.find((attempt) => attempt.status === "active");
                const simulationBest = simulationAttempts.filter((attempt) => attempt.status === "graded").reduce((best, attempt) => Math.max(best, attempt.finalScore ?? 0), 0);
                return (
                  <Link
                    key={simulation.id}
                    href={(active ? `/simulations/${simulation.id}/chat?attempt=${active.id}` : `/simulations/${simulation.id}`) as Route}
                    className="group relative flex h-full flex-col overflow-hidden rounded-lg border border-line bg-white p-5 shadow-sm transition hover:border-brand hover:shadow-md"
                  >
                    <span className="pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-gradient-to-r from-transparent via-brand/50 to-transparent opacity-0 transition group-hover:opacity-100" />
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="text-xs font-semibold uppercase text-brand">Модуль {moduleOf(simulation.id)} · {simulation.sourceId}</p>
                        <h3 className="mt-1 font-heading text-xl font-bold text-ink">{simulation.title}</h3>
                        <p className="mt-2 line-clamp-3 text-sm text-muted"><span className="font-semibold text-ink">Цель: </span>{stripInlineMarkdown(simulation.goal)}</p>
                      </div>
                      <PlayCircle className="h-7 w-7 shrink-0 text-brand transition group-hover:text-brand-dark" />
                    </div>
                    <div className="mt-4 flex -space-x-2">{simulation.speakers.map((speaker) => <span key={speaker} title={speaker} className="flex h-8 w-8 items-center justify-center rounded-full border-2 border-white bg-brand-soft text-[10px] font-bold text-brand-dark">{initials(characterByName.get(speaker)?.name || speaker)}</span>)}</div>
                    <div className="mt-4 flex items-center gap-2">
                      {getLevelStates(attempts, simulation.id).map((level) => (
                        <span
                          key={level.level}
                          title={level.lockReason ?? undefined}
                          className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs ${level.unlocked ? "border-success/30 bg-success/5 text-success" : "border-line text-muted"}`}
                        >
                          {level.unlocked ? (level.level === 1 ? <Star className="h-3 w-3 text-reward" /> : <CheckCircle2 className="h-3 w-3" />) : <Lock className="h-3 w-3" />}
                          {level.level}
                        </span>
                      ))}
                    </div>
                    <div className="mt-auto pt-4">
                      <div className="flex items-center justify-between gap-3 text-xs text-muted"><span>Попыток: {simulationAttempts.length} · лучший: {simulationBest ? `${simulationBest}/12` : "—"}</span><span className="font-semibold text-brand-dark">{active ? "Продолжить" : "Брифинг и старт"}</span></div>
                      <p className="mt-3 line-clamp-2 text-xs text-muted">Уроки: {simulation.lessons}</p>
                    </div>
                  </Link>
                );
              })}
            </div>
          </section>
        </div>

        <aside className="space-y-6">
          <section className="rounded-lg border border-line bg-white p-5 shadow-sm">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-5 w-5 text-success" />
              <h2 className="font-heading text-lg font-bold">Итоговая аттестация</h2>
            </div>
            {certified ? (
              <div className="mt-4 rounded-md border border-success/40 bg-success/5 p-3 text-sm text-ink">
                <p className="font-semibold text-success">Аттестация пройдена</p>
                <p className="mt-1 text-muted">Все три слота закрыты. Разборы доступны в истории попыток.</p>
              </div>
            ) : null}
            <div className="mt-4 space-y-3">
              {slots.map((slot, index) => (
                <div key={slot.simulationIds.join("-")} className={`rounded-md border p-3 ${slot.complete ? "border-success/40 bg-success/5" : "border-line"}`}>
                  <p className="text-sm font-semibold text-ink">Слот {index + 1}</p>
                  <p className="mt-1 text-sm text-muted">
                    {slot.complete && slot.attempt ? `Зачтено: ${slot.attempt.simulationId.toUpperCase()} · ${slot.attempt.rawScore}/12 без флагов` : `${slot.simulationIds.join(" или ").toUpperCase()}, уровень 3, 9/12 до штрафов, без флагов`}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-lg border border-line bg-white p-5 shadow-sm">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-brand" />
              <h2 className="font-heading text-lg font-bold">Команда кейса</h2>
            </div>
            <div className="mt-4 space-y-3">
              {characters.slice(1).map((character) => (
                <div key={character.id} className="flex gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-bold text-brand-dark">
                    {initials(character.name)}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-ink">{character.name}</p>
                    <p className="text-xs text-muted">{character.role}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </aside>
      </section>
    </main>
  );
}
