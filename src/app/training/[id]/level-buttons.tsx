"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { Loader2, PlayCircle } from "lucide-react";

export function TrainingLevelButtons({ simulationId, activeLevels, firstOnly }: { firstOnly: boolean; simulationId: string; activeLevels: number[] }) {
  const router = useRouter();
  const [stale, setStale] = useState<number | null>(null);
  const [starting, setStarting] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  async function start(level: number) {
    if (starting !== null) return;
    setStarting(level);
    setError(null);
    try {
      const response = await fetch("/api/training/attempts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ simulationId, level, forceNew: stale === level })
      });
      const payload = (await response.json()) as { stale?: boolean; attemptId?: string; error?: string };
      if (!response.ok || !payload.attemptId) {
        if (payload.stale) setStale(level);
        setError(payload.error || "Не удалось начать тренировочную попытку.");
        return;
      }
      router.push(`/training/${simulationId}/chat?attempt=${payload.attemptId}` as Route);
      router.refresh();
    } catch {
      setError("Не удалось подключиться к серверу.");
    } finally {
      setStarting(null);
    }
  }
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {(firstOnly ? [1] : [1, 2, 3]).map((level) => (
          <button
            key={level}
            type="button"
            onClick={() => start(level)}
            disabled={starting !== null}
            className="inline-flex items-center gap-2 rounded-xl border border-brand/30 bg-brand px-4 py-2 font-semibold text-white disabled:opacity-60"
          >
            {starting === level ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlayCircle className="h-4 w-4" />}
            {stale === level ? `Начать заново · уровень ${level}` : activeLevels.includes(level) ? `Продолжить уровень ${level}` : `Начать уровень ${level}`}
          </button>
        ))}
      </div>
      {error ? <p className="mt-3 text-sm text-brand-red" role="alert">{error}</p> : null}
    </div>
  );
}
