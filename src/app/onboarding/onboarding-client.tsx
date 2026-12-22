"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Route } from "next";
import { ArrowRight, CheckCircle2, SkipForward } from "lucide-react";
import type { Character } from "@/lib/types";
import { renderMarkdownLite } from "@/lib/markdown";

export function OnboardingClient({ characters, legend, manualPaid, finishHref = "/" }: { manualPaid?: boolean; characters: Character[]; legend: string; finishHref?: string }) {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const complete = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/onboarding", { method: "POST" });
      if (!response.ok) {
        setError("Не удалось сохранить вводный шаг. Попробуйте ещё раз.");
        setSaving(false);
        return;
      }
      router.push(finishHref as Route);
      router.refresh();
    } catch {
      setError("Не удалось подключиться к серверу. Попробуйте ещё раз.");
      setSaving(false);
    }
  };
  return (
    <main className="min-h-screen bg-page px-6 py-12">
      <section className="mx-auto max-w-5xl rounded-xl border border-line bg-white p-8 shadow-sm">
        <p className="text-sm font-semibold uppercase text-brand">Первый вход · шаг {step}/2</p>
        {step === 1 ? (
          <>
            <h1 className="mt-2 font-heading text-3xl font-bold text-ink">Как заниматься</h1>
            <div className="mt-6 grid gap-4 md:grid-cols-2">
              {(manualPaid ? ["Выберите симуляцию первого уровня.", "Пишите так, как говорили бы с сотрудником.", "Разбор доступен после 6 реплик НОП. Максимум — 40 реплик за диалог.", "Запросы к RouterAI оплачиваются. Локальная квота отключена. Аттестация закрыта."] : ["Выберите симуляцию и прочитайте только открытые вводные.", "Персонаж ведёт себя как живой собеседник и не подсказывает правильный ответ.", "Пишите так, как говорили бы в реальном управленческом разговоре.", "Кнопка «Завершить» закрывает диалог; после шести реплик доступен разбор.", "Для перехода нужны минимум 10 из 12 баллов и 2 из 2 за ключевое действие.", "Три кейса уровня 3 составляют итоговую аттестацию."]).map((item) => <p key={item} className="flex gap-3 rounded-lg bg-brand-soft p-4 text-ink"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" />{item}</p>)}
            </div>
            <div className="mt-8 flex justify-between gap-3"><button type="button" onClick={complete} disabled={saving} className="inline-flex items-center gap-2 text-sm font-semibold text-muted"><SkipForward className="h-4 w-4" />Пропустить</button><button type="button" onClick={() => setStep(2)} className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 font-semibold text-white">Далее <ArrowRight className="h-4 w-4" /></button></div>
          </>
        ) : (
          <>
            <h1 className="mt-2 font-heading text-3xl font-bold text-ink">Компания и команда</h1>
            <div
              className="markdown-lite mt-5 text-sm leading-6 text-ink"
              dangerouslySetInnerHTML={{ __html: renderMarkdownLite(legend) }}
            />
            <div className="mt-6 grid gap-3 md:grid-cols-2 lg:grid-cols-3">{characters.slice(1).map((person) => <article key={person.id} className="flex gap-3 rounded-lg border border-line p-4"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-sm font-bold text-brand-dark">{person.name.split(" ").slice(0, 2).map((word) => word[0]).join("")}</span><div><p className="font-semibold text-ink">{person.name}</p><p className="text-xs text-muted">{person.role}</p><p className="mt-1 text-xs text-muted">{person.description}</p></div></article>)}</div>
            <div className="mt-8 flex justify-between gap-3"><button type="button" onClick={() => setStep(1)} className="text-sm font-semibold text-brand-dark">Назад</button><button type="button" onClick={complete} disabled={saving} className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 font-semibold text-white">{saving ? "Сохраняем..." : "К симуляциям"}<ArrowRight className="h-4 w-4" /></button></div>
          </>
        )}
        {error ? <div className="mt-5 rounded-md border border-brand-red bg-white px-4 py-3 text-sm text-brand-red" role="alert">{error}</div> : null}
      </section>
    </main>
  );
}
