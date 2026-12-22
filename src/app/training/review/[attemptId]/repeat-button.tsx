"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { Loader2, RotateCcw } from "lucide-react";

export function TrainingRepeatButton({ simulationId, level }: { simulationId: string; level: number }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function repeat() {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/training/attempts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ simulationId, level, forceNew: true })
      });
      const payload = (await response.json()) as { attemptId?: string; error?: string };
      if (!response.ok || !payload.attemptId) {
        setError(payload.error || "Не удалось начать повтор.");
        return;
      }
      router.push(`/training/${simulationId}/chat?attempt=${payload.attemptId}` as Route);
      router.refresh();
    } catch {
      setError("Не удалось подключиться к серверу.");
    } finally {
      setLoading(false);
    }
  }
  return (
    <div>
      <button type="button" onClick={repeat} disabled={loading} className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2 font-semibold text-white disabled:opacity-60">
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
        Повторить уровень {level}
      </button>
      {error ? <p className="mt-2 text-sm text-brand-red" role="alert">{error}</p> : null}
    </div>
  );
}
