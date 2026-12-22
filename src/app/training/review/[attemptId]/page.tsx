import Link from "next/link";
import type { Route } from "next";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, BookOpenText, CheckCircle2, ClipboardList, Lightbulb, MessageSquare, Target } from "lucide-react";
import { getSimulation } from "@/lib/content";
import { getCurrentStudentFromCookies } from "@/lib/current-student";
import { prisma } from "@/lib/db";
import { assertTrainingDatabase } from "@/lib/training-db";
import { readTrainingFeedback } from "@/lib/training-feedback-store";
import { TrainingRepeatButton } from "@/app/training/review/[attemptId]/repeat-button";
import { TrainingContinueButton } from "@/app/training/review/[attemptId]/continue-button";
import { promptVersionFor } from "@/lib/prompt-version";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ attemptId: string }> };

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

export default async function TrainingReviewPage({ params }: Props) {
  await assertTrainingDatabase();
  const student = await getCurrentStudentFromCookies();
  if (!student) redirect("/login");
  const { attemptId } = await params;
  const attempt = await prisma.attempt.findFirst({
    where: { id: attemptId, studentId: student.id },
    include: { messages: { orderBy: [{ turn: "asc" }, { createdAt: "asc" }, { id: "asc" }] } }
  });
  if (!attempt) notFound();
  const simulation = getSimulation(attempt.simulationId);
  const feedbackFile = readTrainingFeedback(attempt.id);
  const transcript = attempt.messages.filter((message) => message.role === "student" || message.role === "character");
  const chatHref = `/training/${simulation.id}/chat?attempt=${attempt.id}`;
  const sourceById = new Map((feedbackFile?.sources ?? []).map((source) => [source.id, source]));
  const currentPromptVersion = promptVersionFor(simulation, { roleLevel: attempt.level });
  const canContinueInNewVersion = (attempt.status === "finished" || attempt.status === "grading_failed") && attempt.promptVersion !== currentPromptVersion;

  return (
    <main className="min-h-screen bg-page">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-5 lg:px-8">
          <Link href={chatHref as Route} className="inline-flex items-center gap-2 text-sm font-semibold text-brand-dark">
            <ArrowLeft className="h-4 w-4" />В чат
          </Link>
          <div className="text-right">
            <p className="font-heading text-lg font-bold">Тренировка · разбор</p>
            <p className="text-xs text-muted">Без баллов. Результат не влияет на аттестацию.</p>
          </div>
        </div>
        <div className="h-1 bg-brand-red" />
      </header>
      <section className="mx-auto grid max-w-5xl gap-5 px-4 py-6 lg:px-8 lg:py-8">
        <div className="rounded-2xl border border-line bg-white p-6 shadow-sm">
          <p className="text-sm font-semibold text-brand">{simulation.sourceId} · уровень {attempt.level} · {formatDate(attempt.startedAt)}</p>
          <h1 className="mt-1 font-heading text-3xl font-bold text-ink">{simulation.title}</h1>
          <p className="mt-2 text-sm text-muted">Это тренировочный разговор. Здесь нет баллов, PASS/FAIL и допуска к аттестации.</p>
        </div>

        {feedbackFile ? (
          <>
            <section className="rounded-2xl border border-line bg-white p-6 shadow-sm">
              <h2 className="inline-flex items-center gap-2 font-heading text-2xl font-bold text-ink"><CheckCircle2 className="h-5 w-5 text-success" />Что получилось</h2>
              {feedbackFile.feedback.strengths.length ? (
                <div className="mt-4 grid gap-3">
                  {feedbackFile.feedback.strengths.map((item) => (
                    <article key={`${item.messageId}-${item.comment}`} className="rounded-xl border border-line p-4">
                      <p className="text-sm font-semibold text-ink">{item.comment}</p>
                      <blockquote className="mt-2 border-l-4 border-success pl-3 text-sm text-muted">
                        <span className="font-semibold">Ваша реплика:</span> {sourceById.get(item.messageId)?.content ?? item.quote}
                      </blockquote>
                    </article>
                  ))}
                </div>
              ) : <p className="mt-3 text-sm text-muted">Подтверждённых сильных действий пока нет.</p>}
            </section>
            <section className="rounded-2xl border border-line bg-white p-6 shadow-sm">
              <h2 className="inline-flex items-center gap-2 font-heading text-2xl font-bold text-ink"><Lightbulb className="h-5 w-5 text-brand" />Что можно улучшить</h2>
              {feedbackFile.feedback.improvements.length ? (
                <div className="mt-4 grid gap-3">
                  {feedbackFile.feedback.improvements.map((item) => (
                    <article key={`${item.messageId}-${item.comment}`} className="rounded-xl border border-line p-4">
                      <p className="text-sm font-semibold text-ink">{item.comment}</p>
                      <blockquote className="mt-2 border-l-4 border-brand pl-3 text-sm text-muted">
                        <span className="font-semibold">Ваша реплика:</span> {sourceById.get(item.messageId)?.content ?? item.quote}
                      </blockquote>
                    </article>
                  ))}
                </div>
              ) : <p className="mt-3 text-sm text-muted">Подтверждённых зон улучшения пока нет.</p>}
            </section>
            {feedbackFile.feedback.employeeReaction?.length ? (
              <section className="rounded-2xl border border-line bg-white p-6 shadow-sm">
                <h2 className="inline-flex items-center gap-2 font-heading text-2xl font-bold text-ink"><MessageSquare className="h-5 w-5 text-brand" />Как отреагировал сотрудник</h2>
                <div className="mt-4 grid gap-3">
                  {feedbackFile.feedback.employeeReaction.map((item) => (
                    <article key={`${item.studentMessageId}-${item.characterMessageId}-${item.comment}`} className="rounded-xl border border-line p-4">
                      <p className="text-sm font-semibold text-ink">{item.comment}</p>
                      <blockquote className="mt-2 border-l-4 border-brand pl-3 text-sm text-muted">
                        <span className="font-semibold">{sourceById.get(item.characterMessageId)?.speaker || "Сотрудник"}:</span> {sourceById.get(item.characterMessageId)?.content ?? "Реплика сотрудника"}
                      </blockquote>
                    </article>
                  ))}
                </div>
              </section>
            ) : null}
            {feedbackFile.feedback.remaining?.length ? (
              <section className="rounded-2xl border border-line bg-white p-6 shadow-sm">
                <h2 className="inline-flex items-center gap-2 font-heading text-2xl font-bold text-ink"><ClipboardList className="h-5 w-5 text-brand" />Что осталось сделать</h2>
                <div className="mt-4 grid gap-3">
                  {feedbackFile.feedback.remaining.map((item) => (
                    <article key={`${item.messageId ?? "general"}-${item.comment}`} className="rounded-xl border border-line p-4">
                      <p className="text-sm font-semibold text-ink">{item.comment}</p>
                      {item.messageId && sourceById.get(item.messageId) ? (
                        <blockquote className="mt-2 border-l-4 border-line pl-3 text-sm text-muted">
                          <span className="font-semibold">Ваша реплика:</span> {sourceById.get(item.messageId)?.content}
                        </blockquote>
                      ) : null}
                    </article>
                  ))}
                </div>
              </section>
            ) : null}
            <section className="grid gap-5 lg:grid-cols-2">
              <div className="rounded-2xl border border-line bg-white p-6 shadow-sm">
                <h2 className="inline-flex items-center gap-2 font-heading text-2xl font-bold text-ink"><BookOpenText className="h-5 w-5 text-brand" />Как можно сказать</h2>
                <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-brand">Пример</p>
                <p className="mt-1 rounded-xl bg-brand-soft p-4 text-ink">{feedbackFile.feedback.suggestedPhrase || "Пример пока не сформирован."}</p>
                <p className="mt-2 text-xs text-muted">Это пример, а не цитата из вашего разговора.</p>
              </div>
              <div className="rounded-2xl border border-line bg-white p-6 shadow-sm">
                <h2 className="inline-flex items-center gap-2 font-heading text-2xl font-bold text-ink"><Target className="h-5 w-5 text-brand" />Задача на повтор</h2>
                <p className="mt-3 rounded-xl bg-brand-soft p-4 text-ink">{feedbackFile.feedback.nextPractice || "Сформулируйте одно наблюдаемое действие для следующего разговора."}</p>
              </div>
            </section>
          </>
        ) : (
          <section className="rounded-2xl border border-brand-red/40 bg-white p-6 shadow-sm">
            <h2 className="font-heading text-2xl font-bold text-ink">Разбор пока недоступен</h2>
            <p className="mt-3 text-muted">Диалог сохранён. Вернитесь в чат и нажмите «Повторить разбор»; реплики не пропадут.</p>
            <Link href={chatHref as Route} className="mt-4 inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2 font-semibold text-white"><MessageSquare className="h-4 w-4" />Повторить разбор в чате</Link>
          </section>
        )}

        <div className="flex flex-wrap items-start gap-3">
          <TrainingRepeatButton simulationId={simulation.id} level={attempt.level} />
          {canContinueInNewVersion ? (
            <TrainingContinueButton attemptId={attempt.id} simulationId={simulation.id} level={attempt.level} />
          ) : null}
          <Link href="/training" className="rounded-xl border border-line bg-white px-4 py-2 font-semibold text-brand-dark">К выбору</Link>
          <Link href="/training/history" className="rounded-xl border border-line bg-white px-4 py-2 font-semibold text-brand-dark"><ClipboardList className="mr-1 inline h-4 w-4" />История тренировок</Link>
        </div>

        <details className="rounded-2xl border border-line bg-white p-6 shadow-sm">
          <summary className="cursor-pointer font-heading text-2xl font-bold text-ink">Стенограмма <span className="text-sm font-normal text-muted">({transcript.length})</span></summary>
          <div className="mt-4 grid gap-3">
            {transcript.map((message) => (
              <article key={message.id} className={message.role === "student" ? "ml-auto max-w-3xl" : "mr-auto max-w-3xl"}>
                <p className="mb-1 text-xs font-semibold text-muted">{message.role === "student" ? "НОП" : message.speaker || "Персонаж"}</p>
                <div className={message.role === "student" ? "rounded-lg bg-brand px-4 py-3 text-white" : "rounded-lg bg-brand-soft px-4 py-3 text-ink"}>{message.content}</div>
              </article>
            ))}
          </div>
        </details>
      </section>
    </main>
  );
}
