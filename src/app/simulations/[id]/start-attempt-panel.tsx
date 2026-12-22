"use client";

import { useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { CheckCircle2, Lock, MessageSquareText, Star } from "lucide-react";
import type { LevelState } from "@/lib/progression";
import { keyActionDefinition } from "@/lib/key-action";
import { appConfig } from "@/lib/config";

type Props = {
  simulationId: string;
  levels: LevelState[];
  compact?: boolean;
  primaryLabel?: string;
  helperText?: string;
  activeAttemptId?: string;
  initialLevel?: number;
};

const levelDescriptions: Record<number, string> = {
  1: "Спокойный диалог, собеседник отвечает по делу. Скрытые факторы покажут в разборе.",
  2: "Больше сопротивления и вводных по ходу. Скрытые факторы видны в разборе.",
  3: "Жёсткий прессинг и сложные возражения. Без подсказок по скрытым факторам, идёт в аттестацию."
};

const levelTitles: Record<number, string> = {
  1: "Базовый",
  2: "Рабочий",
  3: "Зачётный"
};

export function StartAttemptPanel({ simulationId, levels, compact = false, primaryLabel, helperText, activeAttemptId, initialLevel }: Props) {
  const router = useRouter();
  const [level, setLevel] = useState(
    () => levels.find((item) => item.unlocked && item.level === initialLevel)?.level ?? levels.find((item) => item.unlocked)?.level ?? 1
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function startAttempt() {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/attempts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ simulationId, level })
      });
      const payload = (await response.json()) as { attemptId?: string; error?: string };
      if (!response.ok || !payload.attemptId) {
        if (response.status === 401) {
          setError("Сначала войдите: имя или ник, код группы и PIN.");
          return;
        }
        setError(payload.error || "Не удалось начать попытку.");
        return;
      }
      router.push(`/simulations/${simulationId}/chat?attempt=${payload.attemptId}` as Route);
    } catch {
      setError("Не удалось подключиться к серверу. Попробуйте ещё раз.");
    } finally {
      setLoading(false);
    }
  }

  if (compact) {
    const firstLocked = levels.find(item => !item.unlocked);
    const keyAction = keyActionDefinition(simulationId);
    const nextLocked = firstLocked?.level === level + 1 ? firstLocked : null;
    // Конкретную причину показываем один раз; общее условие перехода уже
    // выведено отдельной строкой и не дублируется полным lockReason.
    const hint = !nextLocked ? null
      : nextLocked.sameAttemptMissing ? "Оба условия должны быть выполнены в одной завершённой попытке."
      : nextLocked.scoreMissing && nextLocked.keyActionMissing ? null
      : nextLocked.scoreMissing ? "Наберите минимум 10 из 12 баллов на предыдущем уровне."
      : nextLocked.keyActionMissing
        ? "Получите 2 из 2 за ключевое действие" + (keyAction ? ": " + keyAction.label : "") + "."
        : null;
    return (
      <section className="rounded-xl border border-line bg-page/50 p-3">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-semibold text-ink">Уровень</p>
          <span className="text-[10px] font-bold uppercase tracking-wide text-muted">
            {level === 3 ? "Уровень 3 — финальный" : "Условия перехода"}
          </span>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2" role="group" aria-label="Выбор уровня">
          {levels.map((item) => (
            <button
              key={item.level}
              type="button"
              disabled={!item.unlocked}
              onClick={() => setLevel(item.level)}
              title={item.lockReason ?? undefined}
              aria-pressed={level === item.level}
              className={`rounded-lg border px-2 py-2 text-center text-xs transition disabled:cursor-not-allowed disabled:opacity-55 ${
                level === item.level ? "border-brand/60 bg-white font-semibold text-brand-dark shadow-sm" : "border-line bg-white text-ink hover:border-brand/35"
              }`}
            >
              <span className="block text-sm font-bold">{item.level}</span>
              <span className="block truncate text-[10px]">{item.unlocked ? levelTitles[item.level] : "закрыт"}</span>
            </button>
          ))}
        </div>
        {simulationId !== "c5-1" && <p className="mt-2 text-xs text-muted">{levelDescriptions[level]}</p>}
        {level < 3 ? (
          <p className="mt-2 text-[11px] leading-4 text-muted">Для перехода нужны минимум 10 из 12 баллов и 2 из 2 за ключевое действие.</p>
        ) : (
          <p className="mt-2 text-[11px] leading-4 text-muted">Уровень 3 — финальный: следующего уровня нет.</p>
        )}
        {hint && <p className="mt-2 text-[11px] leading-4 text-muted">{hint}</p>}
        <button
          type="button"
          onClick={startAttempt}
          disabled={loading}
          className="premium-button mt-3 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 font-semibold text-white disabled:opacity-60"
        >
          <MessageSquareText className="h-4 w-4" />
          {loading ? "Создаём попытку..." : primaryLabel ?? "Начать диалог"}
        </button>
        {activeAttemptId ? (
          <Link
            href={`/simulations/${simulationId}/chat?attempt=${activeAttemptId}` as Route}
            className="mt-2 inline-flex w-full items-center justify-center gap-1.5 text-xs font-semibold text-brand-dark underline decoration-brand/30 underline-offset-4"
          >
            Продолжить текущий диалог
          </Link>
        ) : null}
        {error ? <div role="alert" className="mt-3 rounded-md border border-brand-red bg-white px-3 py-2 text-sm text-brand-red">{error}</div> : null}
        <p className="mt-2 text-center text-[11px] leading-4 text-muted">
          {helperText ?? `Минимум ${appConfig.minStudentMessagesForGrading} реплик перед разбором.`}
        </p>
      </section>
    );
  }

  return (
    <section className="rounded-2xl border border-line/80 bg-white p-4 shadow-sm lg:p-5">
      <div className="flex items-baseline justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg font-bold tracking-tight">Выбор уровня</h2>
          <p className="mt-1 text-xs text-muted">Один диалог — один уровень.</p>
        </div>
        <span className="shrink-0 text-[10px] font-bold uppercase tracking-wide text-muted">
          {level === 3 ? "Уровень 3 — финальный" : "Условия перехода"}
        </span>
      </div>
      <div className="mt-4 space-y-2.5">
        {levels.map((item) => (
          <button
            key={item.level}
            type="button"
            disabled={!item.unlocked}
            onClick={() => setLevel(item.level)}
            title={item.lockReason ?? undefined}
            className={`w-full rounded-xl border p-3 text-left transition duration-200 disabled:cursor-not-allowed disabled:opacity-60 ${
              level === item.level ? "border-brand/60 bg-gradient-to-br from-brand-soft to-white shadow-sm ring-1 ring-brand/10" : "border-line bg-white hover:border-brand/35 hover:bg-brand-soft/40"
            }`}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                {!item.unlocked ? <Lock className="h-4 w-4 text-muted" /> : item.level === 1 ? <Star className="h-4 w-4 text-reward" /> : <CheckCircle2 className="h-4 w-4 text-success" />}
                Уровень {item.level} · {levelTitles[item.level]}
              </span>
              <span className="shrink-0 text-[11px] text-muted">
                {!item.unlocked ? "закрыт" : item.bestScore === null ? "открыт" : `${item.bestScore}/12`}
              </span>
            </span>
            <span className="mt-1 block text-xs leading-5 text-muted">{levelDescriptions[item.level]}</span>
            {!item.unlocked && item.lockReason ? <span className="mt-1 block text-[11px] font-medium text-brand-red">{item.lockReason}</span> : null}
          </button>
        ))}
      </div>
      {error ? <div role="alert" className="mt-3 rounded-md border border-brand-red bg-white px-3 py-2 text-sm text-brand-red">{error}</div> : null}
      <button
        type="button"
        onClick={startAttempt}
        disabled={loading}
        className="premium-button mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 font-semibold text-white disabled:opacity-60"
      >
        <MessageSquareText className="h-4 w-4" />
        {loading ? "Создаём попытку..." : `Начать уровень ${level}`}
      </button>
      <p className="mt-2 text-center text-[11px] leading-4 text-muted">
        Минимум {appConfig.minStudentMessagesForGrading} реплик, затем нажмите «Завершить».{" "}
        {level === 3 ? "Уровень 3 — финальный: следующего уровня нет." : "Для перехода нужны минимум 10 из 12 баллов и 2 из 2 за ключевое действие."}
      </p>
    </section>
  );
}
