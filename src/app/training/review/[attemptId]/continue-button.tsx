"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { ArrowRight, Loader2 } from "lucide-react";

export function TrainingContinueButton({
  attemptId,
  simulationId,
  level
}: {
  attemptId: string;
  simulationId: string;
  level: number;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function continueAttempt() {
    if (loading) return;
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/training/attempts/${attemptId}/continue`, { method: "POST" });
      const payload = (await response.json()) as { attemptId?: string; error?: string };
      if (!response.ok || !payload.attemptId) {
        setError(payload.error || "Не удалось подготовить продолжение.");
        return;
      }
      router.push(`/training/${simulationId}/chat?attempt=${payload.attemptId}&continueFrom=${attemptId}` as Route);
      router.refresh();
    } catch {
      setError("Не удалось подключиться к серверу.");
    } finally {
      setLoading(false);
    }
  }
  return (
    <div>
      <button
        type="button"
        onClick={continueAttempt}
        disabled={loading}
        className="inline-flex items-center gap-2 rounded-xl border border-brand/30 bg-white px-4 py-2 font-semibold text-brand-dark disabled:opacity-60"
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
        Продолжить с историей (новая версия)
      </button>
      <p className="mt-1 text-xs text-muted">Старая попытка, её стенограмма и разбор сохранятся.</p>
      {error ? <p className="mt-2 text-sm text-brand-red" role="alert">{error}</p> : null}
    </div>
  );
}
