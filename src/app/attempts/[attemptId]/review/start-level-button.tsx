"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { Loader2, PlayCircle } from "lucide-react";

type Props = {
  simulationId: string;
  level: number;
  label: string;
  variant?: "primary" | "secondary";
};

export function StartLevelButton({ simulationId, level, label, variant = "primary" }: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    if (loading) {
      return;
    }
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
        setError(payload.error || "Не удалось начать попытку.");
        return;
      }
      router.push(`/simulations/${simulationId}/chat?attempt=${payload.attemptId}` as Route);
    } catch {
      setError("Не удалось подключиться к серверу.");
    } finally {
      setLoading(false);
    }
  }

  const className =
    variant === "primary"
      ? "inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 font-semibold text-white disabled:opacity-60"
      : "inline-flex items-center gap-2 rounded-md border border-success bg-white px-4 py-2 font-semibold text-success disabled:opacity-60";

  return (
    <div className="flex flex-col gap-1">
      <button type="button" onClick={start} disabled={loading} className={className}>
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <PlayCircle className="h-4 w-4" />}
        {loading ? "Начинаем..." : label}
      </button>
      {error ? <p className="max-w-xs text-xs text-brand-red" role="alert">{error}</p> : null}
    </div>
  );
}
