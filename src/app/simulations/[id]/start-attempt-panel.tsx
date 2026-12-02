"use client";

import { useState } from "react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { CheckCircle2, Lock, MessageSquareText, Star } from "lucide-react";
import type { LevelState } from "@/lib/progression";

type Props = {
  simulationId: string;
  levels: LevelState[];
};

export function StartAttemptPanel({ simulationId, levels }: Props) {
  const router = useRouter();
  const [level, setLevel] = useState(() => levels.find((item) => item.unlocked)?.level ?? 1);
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

  return (
    <section className="rounded-lg border border-line bg-white p-5 shadow-sm">
      <h2 className="font-heading text-lg font-bold tracking-tight">Начать диалог</h2>
      <p className="mt-1 text-xs text-muted">Выберите доступный уровень. После 6 реплик и завершения откроется разбор.</p>
      <div className="mt-4 space-y-3">
        {levels.map((item) => (
          <button
            key={item.level}
            type="button"
            disabled={!item.unlocked}
            onClick={() => setLevel(item.level)}
            title={item.lockReason ?? undefined}
            className={`flex w-full flex-col gap-1 rounded-xl border px-4 py-3 text-left transition duration-200 disabled:cursor-not-allowed disabled:opacity-60 sm:flex-row sm:items-center sm:justify-between ${
              level === item.level ? "border-brand/60 bg-gradient-to-br from-brand-soft to-white shadow-sm ring-1 ring-brand/10" : "border-line bg-white hover:border-brand/35 hover:bg-brand-soft/40"
            }`}
          >
            <span className="flex items-center gap-2 font-semibold">
              {!item.unlocked ? <Lock className="h-4 w-4 text-muted" /> : item.level === 1 ? <Star className="h-4 w-4 text-reward" /> : <CheckCircle2 className="h-4 w-4 text-success" />}
              Уровень {item.level}
            </span>
            <span className="max-w-full text-left text-xs text-muted sm:max-w-36 sm:text-right">
              {!item.unlocked ? item.lockReason : item.bestScore === null ? "открыт" : `лучший результат: ${item.bestScore}/12`}
            </span>
          </button>
        ))}
      </div>
      {error ? <div role="alert" className="mt-4 rounded-md border border-brand-red bg-white px-3 py-2 text-sm text-brand-red">{error}</div> : null}
      <button
        type="button"
        onClick={startAttempt}
        disabled={loading}
        className="premium-button mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 font-semibold text-white disabled:opacity-60"
      >
        <MessageSquareText className="h-4 w-4" />
        {loading ? "Создаём попытку..." : `Начать уровень ${level}`}
      </button>
    </section>
  );
}
