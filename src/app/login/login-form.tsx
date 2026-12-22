"use client";

import { useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, LogIn } from "lucide-react";

type Props = {
  nameLabel: string;
  helper: string;
  postLoginPath?: string;
};

export function LoginForm({ nameLabel, helper, postLoginPath = "/" }: Props) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [accessCode, setAccessCode] = useState("");
  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [consent, setConsent] = useState(false);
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
        body: JSON.stringify({ name, accessCode, pin, consent })
      });
      const payload = (await response.json()) as { error?: string; firstLogin?: boolean };
      if (!response.ok) {
        setError(payload.error || "Не удалось войти.");
        return;
      }
      router.push((payload.firstLogin ? "/onboarding" : postLoginPath) as Route);
      router.refresh();
    } catch {
      setError("Не удалось подключиться к серверу. Попробуйте ещё раз.");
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
          className="premium-input mt-2 w-full rounded-xl border border-line bg-white px-4 py-3 outline-none focus:border-brand"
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
          className="premium-input mt-2 w-full rounded-xl border border-line bg-white px-4 py-3 outline-none focus:border-brand"
          autoComplete="off"
          required
        />
        <p className="mt-2 text-xs text-muted">Код группы выдаёт преподаватель или администратор курса.</p>
      </div>

      <div>
        <label className="text-sm font-semibold text-ink" htmlFor="pin">
          PIN
        </label>
        <div className="relative mt-2">
          <input
            id="pin"
            value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 4))}
            className="premium-input w-full rounded-xl border border-line bg-white px-4 py-3 pr-12 tracking-[0.25em] outline-none focus:border-brand"
            inputMode="numeric"
            autoComplete="current-password"
            placeholder="0000"
            type={showPin ? "text" : "password"}
            maxLength={4}
            required
          />
          <button
            type="button"
            onClick={() => setShowPin((value) => !value)}
            className="absolute inset-y-0 right-2 my-auto rounded-md p-2 text-muted hover:bg-brand-soft"
            aria-label={showPin ? "Скрыть PIN" : "Показать PIN"}
          >
            {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
        </div>
        <p className="mt-2 text-xs text-muted">При первом входе этот PIN будет сохранён. Забыли PIN? Обратитесь к администратору курса — сброс делает он.</p>
      </div>

      <label className="flex items-start gap-3 text-sm text-ink">
        <input
          type="checkbox"
          checked={consent}
          onChange={(event) => setConsent(event.target.checked)}
          className="mt-1 h-4 w-4 rounded border-line text-brand focus:ring-brand"
          required
        />
        <span>
          Я согласен(на) на обработку данных (
          <Link href="/privacy" className="font-semibold text-brand-dark underline">
            политика
          </Link>
          ).
        </span>
      </label>

      {error ? <div role="alert" className="rounded-md border border-brand-red bg-white px-4 py-3 text-sm text-brand-red">{error}</div> : null}

      <button
        type="submit"
        disabled={loading || !consent}
        className="premium-button inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-3 font-semibold text-white disabled:opacity-60"
      >
        <LogIn className="h-4 w-4" />
        {loading ? "Входим..." : "Войти"}
      </button>
      <p className="text-center text-xs text-muted">
        Входя, вы соглашаетесь с{" "}
        <Link href="/privacy" className="font-semibold text-brand-dark underline">
          политикой обработки персональных данных
        </Link>
        .
      </p>
    </form>
  );
}
