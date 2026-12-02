import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-page px-6">
      <section className="w-full max-w-xl rounded-lg border border-line bg-white p-8 text-center shadow-sm">
        <p className="text-sm font-semibold uppercase text-brand">Ошибка 404</p>
        <h1 className="mt-2 font-heading text-3xl font-bold text-ink">Страница не найдена</h1>
        <p className="mt-3 text-muted">Проверьте адрес или вернитесь в каталог симуляций.</p>
        <Link href="/" className="mt-6 inline-flex rounded-md bg-brand px-4 py-2 font-semibold text-white">
          В каталог
        </Link>
      </section>
    </main>
  );
}
