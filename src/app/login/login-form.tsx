"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogIn } from "lucide-react";

type Props = {
  nameLabel: string;
  helper: string;
};

export function LoginForm({ nameLabel, helper }: Props) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [accessCode, setAccessCode] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, accessCode, pin })
      });
      const payload = (await response.json()) as { error?: string; firstLogin?: boolean };
      if (!response.ok) {
        setError(payload.error || "Не удалось войти.");
        return;
      }
      router.push(payload.firstLogin ? "/onboarding" : "/");
      router.refresh();
    } catch {
      setError("Не удалось подключиться к серверу. Проверьте, что база данных запущена.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form className="mt-8 space-y-5" onSubmit={submit}>
      <div>
        <label className="text-sm font-semibold text-ink" htmlFor="name">
          {nameLabel}
        </label>
        <input
          id="name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          className="mt-2 w-full rounded-md border border-line bg-white px-4 py-3 outline-none focus:border-brand"
          placeholder={nameLabel}
          autoComplete="name"
          required
        />
        <p className="mt-2 text-xs text-muted">{helper}</p>
      </div>

      <div>
        <label className="text-sm font-semibold text-ink" htmlFor="accessCode">
          Код группы
        </label>
        <input
          id="accessCode"
          value={accessCode}
          onChange={(event) => setAccessCode(event.target.value)}
          className="mt-2 w-full rounded-md border border-line bg-white px-4 py-3 outline-none focus:border-brand"
          required
        />
      </div>

      <div>
        <label className="text-sm font-semibold text-ink" htmlFor="pin">
          PIN
        </label>
        <input
          id="pin"
          value={pin}
          onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))}
          className="mt-2 w-full rounded-md border border-line bg-white px-4 py-3 tracking-[0.25em] outline-none focus:border-brand"
          inputMode="numeric"
          autoComplete="current-password"
          placeholder="0000"
          required
        />
        <p className="mt-2 text-xs text-muted">При первом входе этот PIN будет сохранён для повторного входа.</p>
      </div>

      {error ? <div className="rounded-md border border-brand-red bg-white px-4 py-3 text-sm text-brand-red">{error}</div> : null}

      <button
        type="submit"
        disabled={loading}
        className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-brand px-4 py-3 font-semibold text-white disabled:opacity-60"
      >
        <LogIn className="h-4 w-4" />
        {loading ? "Входим..." : "Войти"}
      </button>
    </form>
  );
}
