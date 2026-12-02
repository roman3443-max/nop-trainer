import Link from "next/link";
import type { Route } from "next";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Award, BookOpen, CheckCircle2, ShieldAlert, Sparkles } from "lucide-react";
import { appConfig } from "@/lib/config";
import { getSimulation } from "@/lib/content";
import { getCurrentStudentFromCookies } from "@/lib/current-student";
import { prisma } from "@/lib/db";
import type { CheckedGrade } from "@/lib/grading";
import { scoreBands } from "@/theme";
import { StartLevelButton } from "@/app/attempts/[attemptId]/review/start-level-button";

type Props = {
  params: Promise<{ attemptId: string }>;
};

type PublicGrade = Omit<CheckedGrade, "hiddenFactors"> & {
  hiddenFactors?: CheckedGrade["hiddenFactors"];
};

const recommendationLabels: Record<CheckedGrade["recommendation"], string> = {
  next_level: "Переходите на следующий уровень.",
  same_level: "Повторите этот уровень и доберите точность.",
  level_1: "Вернитесь к уровню 1 и отработайте базовую структуру."
};

function scoreClass(band: CheckedGrade["band"]) {
  if (band === "high") {
    return "text-success";
  }
  if (band === "middle") {
    return "text-brand";
  }
  return "text-brand-red";
}

function formatDate(date: Date) {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: "Europe/Moscow",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  }).format(date);
}

export default async function ReviewPage({ params }: Props) {
  const student = await getCurrentStudentFromCookies();
  if (!student) {
    redirect("/login");
  }

  const { attemptId } = await params;
  const attempt = await prisma.attempt.findFirst({
    where: { id: attemptId, studentId: student.id },
    include: {
      grade: true,
      messages: { orderBy: [{ turn: "asc" }, { createdAt: "asc" }, { id: "asc" }] }
    }
  });
  if (!attempt) {
    notFound();
  }

  const simulation = getSimulation(attempt.simulationId);
  const transcript = attempt.messages.filter((message) => message.role === "student" || message.role === "character");

  if (!attempt.grade || attempt.status !== "graded") {
    return (
      <main className="min-h-screen bg-page">
        <header className="border-b border-line bg-white">
          <div className="mx-auto flex max-w-5xl items-center justify-between px-8 py-5">
            <Link href={`/simulations/${simulation.id}/chat?attempt=${attempt.id}` as Route} className="inline-flex items-center gap-2 text-sm font-semibold text-brand-dark">
              <ArrowLeft className="h-4 w-4" />
              В чат
            </Link>
            <p className="font-heading text-lg font-bold">Разбор попытки</p>
          </div>
          <div className="h-1 bg-brand-red" />
        </header>
        <section className="mx-auto max-w-5xl px-8 py-8">
          <div className="rounded-lg border border-line bg-white p-7 shadow-sm">
            <h1 className="font-heading text-2xl font-bold text-ink">Разбор ещё не готов</h1>
            <p className="mt-3 text-muted">Вернитесь в чат и запустите разбор после завершения попытки.</p>
            <Link href={`/simulations/${simulation.id}/chat?attempt=${attempt.id}` as Route} className="mt-5 inline-flex rounded-md bg-brand px-4 py-2 font-semibold text-white">
              Открыть чат
            </Link>
          </div>
        </section>
      </main>
    );
  }

  const grade = attempt.grade.publicJson as unknown as PublicGrade;
  const criteriaById = new Map<string, (typeof simulation.criteria)[number]>(simulation.criteria.map((criterion) => [criterion.id, criterion]));
  const flagsById = new Map<string, (typeof simulation.redFlags)[number]>(simulation.redFlags.map((flag) => [flag.id, flag]));
  const badges = await prisma.studentBadge.findMany({ where: { studentId: student.id }, select: { badgeId: true } });
  const earnedBadges = badges.map((item) => appConfig.badges.find((badge) => badge.id === item.badgeId)).filter((badge): badge is (typeof appConfig.badges)[number] => Boolean(badge));
  const nextLevel = grade.finalScore >= appConfig.levelUnlockScore && attempt.level < 3 ? attempt.level + 1 : null;

  return (
    <main className="min-h-screen bg-page">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-5 lg:px-8">
          <Link href={`/simulations/${simulation.id}/chat?attempt=${attempt.id}` as Route} className="inline-flex items-center gap-2 text-sm font-semibold text-brand-dark">
            <ArrowLeft className="h-4 w-4" />
            В чат
          </Link>
          <p className="font-heading text-lg font-bold">Разбор попытки</p>
        </div>
        <div className="h-1 bg-brand-red" />
      </header>

      <section className="mx-auto grid max-w-6xl gap-5 px-4 py-6 lg:px-8 lg:py-8">
        <div className="rounded-lg border border-line bg-white p-6 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-5">
            <div>
              <p className="text-sm font-semibold text-brand">{simulation.sourceId} · уровень {attempt.level}</p>
              <h1 className="mt-1 font-heading text-3xl font-bold text-ink">{simulation.title}</h1>
              <p className="mt-2 text-sm text-muted">Попытка от {formatDate(attempt.startedAt)}</p>
            </div>
            <div className="text-right">
              <p className={`font-heading text-5xl font-extrabold ${scoreClass(grade.band)}`}>{grade.finalScore}/12</p>
              <p className="mt-1 text-sm font-semibold text-muted">{scoreBands[grade.band].label}</p>
            </div>
          </div>
          <div className="mt-5 grid gap-3 md:grid-cols-3">
            <div className="rounded-md bg-brand-soft p-4">
              <p className="text-xs font-semibold uppercase text-muted">До штрафов</p>
              <p className="mt-1 text-2xl font-bold text-ink">{grade.rawScore}/12</p>
            </div>
            <div className="rounded-md bg-brand-soft p-4">
              <p className="text-xs font-semibold uppercase text-muted">Штраф за флаги</p>
              <p className="mt-1 text-2xl font-bold text-brand-red">-{grade.penalty}</p>
            </div>
            <div className="rounded-md bg-brand-soft p-4">
              <p className="text-xs font-semibold uppercase text-muted">Рекомендация</p>
              <p className="mt-1 font-semibold text-ink">{recommendationLabels[grade.recommendation]}</p>
            </div>
          </div>
          <p className="mt-5 rounded-md border border-line bg-white px-4 py-3 text-ink">{grade.recommendationNote}</p>
          <div className="mt-5 flex flex-col gap-3 rounded-md border border-brand bg-brand-soft p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase text-brand">Следующий шаг</p>
              <p className="mt-1 text-ink">
                {nextLevel
                  ? `Можно сразу перейти на уровень ${nextLevel} или закрепить результат на уровне ${attempt.level}.`
                  : "Повторите этот уровень, чтобы закрепить результат."}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <StartLevelButton simulationId={simulation.id} level={attempt.level} label={`Повторить уровень ${attempt.level}`} variant="secondary" />
              {nextLevel ? (
                <StartLevelButton simulationId={simulation.id} level={nextLevel} label={`Начать уровень ${nextLevel}`} />
              ) : null}
            </div>
          </div>
          {earnedBadges.length ? <div className="mt-5 rounded-md border border-reward bg-reward/10 px-4 py-3"><p className="inline-flex items-center gap-2 font-semibold text-ink"><Award className="h-5 w-5 text-reward" />Ваши полученные бейджи</p><p className="mt-1 text-sm text-muted">{earnedBadges.map((badge) => badge.title).join(" · ")}</p></div> : null}
          {nextLevel ? <div className="mt-4 rounded-md border border-success/40 bg-success/5 px-4 py-3 text-sm text-ink">Уровень {nextLevel} открыт: результат этой попытки достиг порога {appConfig.levelUnlockScore}/12.</div> : null}
        </div>

        <details className="rounded-lg border border-line bg-white p-6 shadow-sm">
          <summary className="cursor-pointer font-heading text-2xl font-bold text-ink">
            Критерии <span className="text-sm font-normal text-muted">({grade.scores.length})</span>
          </summary>
          <div className="mt-4 grid gap-3">
            {grade.scores.map((score) => {
              const criterion = criteriaById.get(score.criterionId);
              return (
                <article key={score.criterionId} className="rounded-lg border border-line p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-brand">{score.criterionId.toUpperCase()}</p>
                      <h3 className="font-heading text-lg font-bold text-ink">{criterion?.title || score.criterionId}</h3>
                    </div>
                    <p className="rounded-md bg-brand-soft px-3 py-1 font-bold text-brand-dark">{score.verifiedScore}/2</p>
                  </div>
                  <p className="mt-3 text-ink">{score.comment}</p>
                  {score.note ? <p className="mt-2 text-sm font-semibold text-brand-red">{score.note}</p> : null}
                  {score.quote ? <blockquote className="mt-3 border-l-4 border-brand pl-3 text-sm text-muted">{score.quote}</blockquote> : null}
                </article>
              );
            })}
          </div>
        </details>

        <section className="grid gap-5 lg:grid-cols-2">
          <div className="rounded-lg border border-line bg-white p-6 shadow-sm">
            <h2 className="inline-flex items-center gap-2 font-heading text-2xl font-bold text-ink">
              <ShieldAlert className="h-5 w-5 text-brand-red" />
              Красные флаги
            </h2>
            <div className="mt-4 grid gap-3">
              {grade.redFlags.length ? (
                grade.redFlags.map((flag) => (
                  <article key={`${flag.flagId}-${flag.quote}`} className="rounded-md border border-line p-4">
                    <p className={flag.confirmed ? "font-semibold text-brand-red" : "font-semibold text-muted"}>
                      {flag.confirmed ? "Подтверждён" : "Не засчитан"} · {flagsById.get(flag.flagId)?.text || flag.flagId}
                    </p>
                    <p className="mt-2 text-sm text-ink">{flag.why}</p>
                    {flag.quote ? <blockquote className="mt-2 border-l-4 border-brand-red pl-3 text-sm text-muted">{flag.quote}</blockquote> : null}
                  </article>
                ))
              ) : (
                <p className="text-muted">Красные флаги не найдены.</p>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-line bg-white p-6 shadow-sm">
            <h2 className="inline-flex items-center gap-2 font-heading text-2xl font-bold text-ink">
              <Sparkles className="h-5 w-5 text-reward" />
              Сильные стороны
            </h2>
            <div className="mt-4 grid gap-3">
              {grade.strengths.map((strength) => (
                <article key={`${strength.text}-${strength.quote}`} className="rounded-md border border-line p-4">
                  <p className="font-semibold text-ink">{strength.text}</p>
                  {strength.quote ? <blockquote className="mt-2 border-l-4 border-success pl-3 text-sm text-muted">{strength.quote}</blockquote> : null}
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="grid gap-5 lg:grid-cols-2">
          <div className="rounded-lg border border-line bg-white p-6 shadow-sm">
            <h2 className="inline-flex items-center gap-2 font-heading text-2xl font-bold text-ink">
              <BookOpen className="h-5 w-5 text-brand" />
              Зоны роста
            </h2>
            <div className="mt-4 grid gap-3">
              {grade.growth.map((item) => (
                <article key={`${item.text}-${item.lesson}`} className="rounded-md border border-line p-4">
                  <p className="font-semibold text-ink">{item.text}</p>
                  <p className="mt-2 text-sm text-muted">Урок: {item.lesson}</p>
                </article>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-line bg-white p-6 shadow-sm">
            <h2 className="font-heading text-2xl font-bold text-ink">Ключевая реплика</h2>
            <p className="mt-4 text-xs font-semibold uppercase text-muted">Было</p>
            <blockquote className="mt-1 rounded-md bg-brand-soft px-4 py-3 text-ink">{grade.rewrittenLine.original}</blockquote>
            <p className="mt-4 text-xs font-semibold uppercase text-muted">Лучше</p>
            <blockquote className="mt-1 rounded-md border border-success bg-white px-4 py-3 text-ink">{grade.rewrittenLine.improved}</blockquote>
          </div>
        </section>

        {grade.hiddenFactors ? (
          <details className="rounded-lg border border-line bg-white p-6 shadow-sm">
            <summary className="cursor-pointer font-heading text-2xl font-bold text-ink">Скрытые факторы</summary>
            <div className="mt-4 grid gap-5 lg:grid-cols-2">
              <div>
                <h3 className="font-semibold text-success">Раскрыто</h3>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-ink">
                  {grade.hiddenFactors.revealed.map((factor) => (
                    <li key={factor}>{factor}</li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="font-semibold text-brand-red">Упущено</h3>
                <ul className="mt-2 list-disc space-y-2 pl-5 text-ink">
                  {grade.hiddenFactors.missed.map((item) => (
                    <li key={`${item.factor}-${item.question}`}>
                      <span className="font-semibold">{item.factor}</span>
                      <br />
                      <span className="text-muted">{item.question}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </details>
        ) : null}

        <details className="rounded-lg border border-line bg-white p-6 shadow-sm">
          <summary className="cursor-pointer font-heading text-2xl font-bold text-ink">Стенограмма <span className="text-sm font-normal text-muted">({transcript.length})</span></summary>
          <div className="mt-4 grid gap-3">
            {transcript.map((message) => (
              <article key={message.id} className={message.role === "student" ? "ml-auto max-w-3xl" : "mr-auto max-w-3xl"}>
                <p className="mb-1 text-xs font-semibold text-muted">{message.role === "student" ? "НОП" : message.speaker || "Персонаж"}</p>
                <div className={message.role === "student" ? "rounded-lg bg-brand px-4 py-3 text-white" : "rounded-lg bg-brand-soft px-4 py-3 text-ink"}>
                  {message.content}
                </div>
              </article>
            ))}
          </div>
        </details>

        <div className="flex flex-wrap gap-3">
          <StartLevelButton simulationId={simulation.id} level={attempt.level} label={`Повторить уровень ${attempt.level}`} />
          {nextLevel ? (
            <StartLevelButton simulationId={simulation.id} level={nextLevel} label={`Начать уровень ${nextLevel}`} variant="secondary" />
          ) : null}
          <Link href="/history" className="rounded-md border border-line bg-white px-4 py-2 font-semibold text-brand-dark">
            История
          </Link>
          <Link href="/" className="rounded-md border border-line bg-white px-4 py-2 font-semibold text-brand-dark">
            В каталог
          </Link>
        </div>
      </section>
    </main>
  );
}
