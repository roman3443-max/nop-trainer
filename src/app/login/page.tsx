import Image from "next/image";
import Link from "next/link";
import { getStudentIdentityMode, loginLabelForMode } from "@/lib/identity";
import { LoginForm } from "@/app/login/login-form";

export default function LoginPage() {
  const mode = getStudentIdentityMode();
  const nameLabel = loginLabelForMode(mode);
  const helper = mode === "nickname" ? "Не используйте настоящее имя." : "Введите имя и фамилию как в учебной группе.";

  return (
    <main className="grid min-h-screen grid-cols-[minmax(420px,520px)_1fr] bg-page">
      <section className="flex flex-col justify-center border-r border-line bg-white px-12">
        <div className="relative h-12 w-36">
          <Image src="/brand/logo_berg.png" alt="BERG" fill sizes="144px" className="object-contain" priority />
        </div>
        <h1 className="mt-10 font-heading text-4xl font-bold text-ink">Вход в тренажёр</h1>
        <p className="mt-4 text-muted">
          Текстовые симуляции для отработки управленческого цикла НОП: разговор, завершение, разбор и повтор.
        </p>
        <LoginForm nameLabel={nameLabel} helper={helper} />
        <Link href="/" className="mt-6 text-sm font-semibold text-brand-dark">
          Смотреть каталог без входа
        </Link>
      </section>
      <section className="flex items-center justify-center bg-brand-dark px-12 text-white">
        <div className="max-w-2xl">
          <p className="text-sm font-semibold uppercase text-brand-soft">Курс для НОП</p>
          <h2 className="mt-3 font-heading text-5xl font-bold">Практика управленческих разговоров без риска для реальных клиентов</h2>
          <p className="mt-5 text-lg text-brand-soft">
            Персонаж не подсказывает правильный ответ, а разбор проверяет цитаты из ваших реплик и считает итог по рубрике.
          </p>
        </div>
      </section>
    </main>
  );
}
