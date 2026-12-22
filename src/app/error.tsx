"use client";

import { useEffect } from "react";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-page px-6">
      <section className="w-full max-w-xl rounded-lg border border-line bg-white p-8 text-center shadow-sm">
        <p className="text-sm font-semibold uppercase text-brand-red">Ошибка</p>
        <h1 className="mt-2 font-heading text-3xl font-bold text-ink">Что-то пошло не так</h1>
        <p className="mt-3 text-muted">Попробуйте обновить страницу. Диалоги и результаты сохранены.</p>
        <button
          type="button"
          onClick={reset}
          className="mt-6 inline-flex rounded-md bg-brand px-4 py-2 font-semibold text-white"
        >
          Попробовать снова
        </button>
      </section>
    </main>
  );
}
