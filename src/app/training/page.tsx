import Link from "next/link";
import type { Route } from "next";
import { ArrowRight, BookOpenText, ClipboardList, LogIn, PlayCircle, RotateCcw, ShieldCheck } from "lucide-react";
import { getPublicSimulations } from "@/lib/content";
import { getCurrentStudentFromCookies } from "@/lib/current-student";
import { assertTrainingDatabase, pilotOnly } from "@/lib/training-db";
import { LogoutButton } from "@/app/logout-button";

export const dynamic = "force-dynamic";

export default async function TrainingHomePage() {
  await assertTrainingDatabase();
  const student = await getCurrentStudentFromCookies();
  const simulations = getPublicSimulations();
  const modeLabel = process.env.TRAINING_LLM_MODE === "live" ? "Живой режим · RouterAI" : "Демо-режим · mock";
  return (
    <main className="min-h-screen bg-page">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-4 sm:px-8">
          <div>
            <p className="font-heading text-xl font-bold text-ink">Тренировка</p>
            <p className="text-xs text-muted">{modeLabel}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {student ? <span className="text-sm text-muted">{student.displayName}</span> : null}
            <Link href="/training/history" className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-2 text-xs font-semibold text-brand-dark"><ClipboardList className="h-4 w-4" />История тренировок</Link>
            {student ? <LogoutButton /> : <Link href="/login" className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white"><LogIn className="h-4 w-4" />Войти</Link>}
          </div>
        </div>
        <div className="h-1 bg-brand-red" />
      </header>
      <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-8">
        <section className="rounded-2xl border border-brand/30 bg-white p-6 shadow-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand">Тренировка</p>
          <h1 className="mt-1 font-heading text-3xl font-bold text-ink">Можно повторять. Результат не влияет на аттестацию.</h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-muted">
            {pilotOnly()
              ? "Выберите любой из девяти сценариев. В пилоте открыт уровень 1. После разговора вы получите разбор без баллов и без PASS/FAIL: что получилось, что можно улучшить, пример реплики и одно действие для следующего раза. Разговор и разбор можно повторить."
              : "Выберите любой из девяти сценариев и любой уровень. После разговора вы получите разбор без баллов и без PASS/FAIL: что получилось, что можно улучшить, пример реплики и одно действие для следующего раза. Разговор и разбор можно повторить."}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3 text-xs text-muted">
            <span className="inline-flex items-center gap-1"><ShieldCheck className="h-4 w-4 text-success" />Официальная история и аттестация не меняются</span>
            <span className="inline-flex items-center gap-1"><RotateCcw className="h-4 w-4 text-brand" />{pilotOnly() ? "В пилоте открыт уровень 1" : "Любой уровень доступен сразу"}</span>
            <span className="inline-flex items-center gap-1"><BookOpenText className="h-4 w-4 text-brand" />Перед разговором доступен брифинг</span>
          </div>
          {!student ? (
            <Link href="/login" className="mt-5 inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2 font-semibold text-white">
              <LogIn className="h-4 w-4" />Войти и начать тренировку
            </Link>
          ) : (
            <Link href="/training#cases" className="mt-5 inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2 font-semibold text-white">
              <PlayCircle className="h-4 w-4" />Выбрать сценарий
            </Link>
          )}
        </section>
        <section id="cases" className="mt-7">
          <div className="flex items-end justify-between gap-3">
            <h2 className="font-heading text-2xl font-bold text-ink">Девять сценариев</h2>
            <p className="text-sm text-muted">{pilotOnly() ? "Пилот · уровень 1" : "Все уровни открыты"}</p>
          </div>
          <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {simulations.map((simulation) => (
              <Link
                key={simulation.id}
                href={`/training/${simulation.id}` as Route}
                className="group rounded-2xl border border-line bg-white p-5 shadow-sm transition hover:border-brand/40"
              >
                <p className="text-xs font-semibold uppercase tracking-wide text-brand">{simulation.sourceId}</p>
                <h3 className="mt-1 font-heading text-xl font-bold text-ink">{simulation.title}</h3>
                <p className="mt-2 line-clamp-3 text-sm text-muted">{simulation.goal.replace(/[#*_`]/g, "")}</p>
                <div className="mt-4 flex items-center justify-between border-t border-line/70 pt-3 text-xs text-muted">
                  <span>{pilotOnly() ? "Уровень 1" : "Уровни 1–3"}</span>
                  <ArrowRight className="h-4 w-4 text-brand transition group-hover:translate-x-0.5" />
                </div>
              </Link>
            ))}
          </div>
        </section>
      </div>
    </main>
  );
}
