import { NeuralField } from "../neural";
import Image from "next/image";
import Link from "next/link";
import { getStudentIdentityMode, loginLabelForMode } from "@/lib/identity";
import { LoginForm } from "@/app/login/login-form";

export default function LoginPage() {
  const mode = getStudentIdentityMode();
  const nameLabel = loginLabelForMode(mode);
  const helper = mode === "nickname" ? "Не используйте настоящее имя." : "Введите имя и фамилию как в учебной группе.";

  return (
    <main className="grid min-h-screen grid-cols-1 bg-page lg:grid-cols-[minmax(420px,520px)_1fr]">
      <section className="flex flex-col justify-center border-r border-line bg-white px-6 py-10 pb-16 lg:px-12 lg:py-0">
        <div className="relative h-12 w-36">
          <Image src="/brand/logo_berg.png" alt="BERG" fill sizes="144px" className="object-contain" priority />
        </div>
        <h1 className="mt-10 font-heading text-4xl font-bold tracking-tight text-ink">Вход в тренажёр</h1>
        <p className="mt-4 text-muted">
          Текстовые симуляции для отработки управленческого цикла НОП: разговор, завершение, разбор и повтор.
        </p>
        <LoginForm
          nameLabel={nameLabel}
          helper={helper}
          postLoginPath={process.env.TRAINING_MODE === "1" ? "/training" : "/"}
        />
        <Link href="/" className="mt-6 text-sm font-semibold text-brand-dark">
          Смотреть каталог без входа
        </Link>
      </section>
      <section className="login-hero relative hidden items-center justify-center overflow-hidden px-12 text-white lg:flex">
        <NeuralField />
        <div className="login-copy">
          <p className="signal-label"><i/>AI-тренажёр для НОП</p>
          <h2>Практика сложных разговоров</h2>
          <p>Проведите встречу с виртуальным сотрудником. Получите разбор с примерами из своего диалога.</p>
        </div>
      </section>
    </main>
  );
}
