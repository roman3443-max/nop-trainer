"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { ClipboardCheck, Loader2 } from "lucide-react";

type Props = {
  attemptId: string;
  retry?: boolean;
};

export function GradeButton({ attemptId, retry = false }: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function grade() {
    if (loading) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(`/api/attempts/${attemptId}/grade`, { method: "POST" });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(payload.error || "Не удалось получить разбор.");
        return;
      }
      router.push(`/attempts/${attemptId}/review` as Route);
    } catch {
      setError("Не удалось подключиться к серверу разбора.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        onClick={grade}
        disabled={loading}
        className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 font-semibold text-white disabled:opacity-60"
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ClipboardCheck className="h-4 w-4" />}
        {loading ? "Разбираем..." : retry ? "Повторить разбор" : "Разобрать"}
      </button>
      {error ? <p className="max-w-xs text-xs text-brand-red" role="alert">{error}</p> : null}
    </div>
  );
}
