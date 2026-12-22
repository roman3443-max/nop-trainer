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
import { keyActionDefinition, keyActionDoneForAttempt } from "@/lib/key-action";
import { StartLevelButton } from "@/app/attempts/[attemptId]/review/start-level-button";

type Props = {
  params: Promise<{ attemptId: string }>;
};

type C51Action = {
  state: "confirmed" | "partial" | "absent" | "uncertain";
  employee: string | null;
  evidence: Array<{ turn: number; quote: string }>;
  employeeReply: { turn: number; speaker: string; quote: string } | null;
  rationale: string;
  missingReason: string;
};
type C51Audit = {
  version: string;
  actions: Record<string, C51Action>;
  criticalViolation: { confirmed: boolean; quote: string; target: string; publicContext: boolean; turn: number | null; rationale: string };
  ruleScores: Record<string, number>;
  gradingStatus: "verified" | "review";
  uncertainActions: string[];
  missingActions: string[];
  decision?: { passed: boolean; blockingReason: string | null };
};
type PublicGrade = Omit<CheckedGrade, "hiddenFactors"> & {
  hiddenFactors?: CheckedGrade["hiddenFactors"];
  criticalViolation?: boolean;
  gradingStatus?: "verified" | "review";
  c51?: C51Audit;
};

const c51ActionLabels: Record<string, string> = {
  c1_denis: "Денис — утренняя сверка",
  c1_artem: "Артём — утренняя сверка",
  c1_irina: "Ирина — утренняя сверка",
  c2_quality: "Достоверность результатов",
  c3_diagnosis: "Диагностика причин",
  c4_denis: "Денис — оценка выполнения",
  c4_artem: "Артём — оценка выполнения",
  c4_irina: "Ирина — оценка выполнения",
  c5_support: "Признание и поддержка Ирины",
  c6_denis: "Денис — договорённость",
  c6_artem: "Артём — договорённость",
  c6_irina: "Ирина — договорённость",
  c6_gemba: "Вопрос для гембы"
};
const c51StateLabels: Record<string, string> = {
  confirmed: "подтверждено",
  partial: "частично",
  absent: "отсутствует",
  uncertain: "не определено"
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
  const keyAction = keyActionDefinition(simulation.id);
  const keyActionDone = keyActionDoneForAttempt({
    simulationId: simulation.id,
    rulesVersion: attempt.rulesVersion,
    publicJson: grade
  }) ?? false;
  const c51 = grade.c51;
  const criticalViolation = grade.criticalViolation === true || c51?.criticalViolation?.confirmed === true;
  const gradingStatus = grade.gradingStatus ?? c51?.gradingStatus;
  const nextLevel = grade.finalScore >= appConfig.levelUnlockScore && keyActionDone && !criticalViolation && gradingStatus !== "review" && attempt.level < 3 ? attempt.level + 1 : null;
  const scoreMissing = grade.finalScore < appConfig.levelUnlockScore;
  const passed = !scoreMissing && keyActionDone && !criticalViolation && gradingStatus !== "review";
  const recommendationText = criticalViolation ? "Прохождение заблокировано критическим нарушением"
    : gradingStatus === "review" ? "Разбор не подтверждён: доступен повтор уровня"
      : !passed ? "Повторите уровень " + attempt.level
        : nextLevel ? "Можно перейти на уровень " + nextLevel : "Финальный уровень пройден";
  const keyScore = grade.scores.find(item => item.criterionId === keyAction?.criterionId)?.verifiedScore;
  const c51BlockingReason = c51?.decision?.blockingReason ?? (criticalViolation
    ? "Подтверждено критическое нарушение: публичное унижение сотрудника."
    : gradingStatus === "review"
      ? "Разбор не подтверждён: часть наблюдаемых действий имеет статус uncertain. Автоматический допуск закрыт; доступен повтор уровня."
      : null);
  const c51NextStep = c51 ? [
    gradingStatus === "review" ? "Допуск закрыт. В текущем интерфейсе доступен повтор уровня; отдельного процесса автоматического подтверждения нет." : "",
    c51.actions.c6_irina && c51.actions.c6_irina.state !== "confirmed"
      ? "Согласуйте с Ириной конкретное действие, срок и способ проверки результата." : "",
    c51.actions.c6_gemba && c51.actions.c6_gemba.state !== "confirmed"
      ? "Сформулируйте конкретный вопрос для наблюдения за работой на месте." : "",
    criticalViolation ? "Устраните критическое нарушение: публичное унижение сотрудника недопустимо." : "",
    c51.decision?.passed ? "Договорённости и контроль подтверждены; можно переходить к следующему уровню." : ""
  ].filter(Boolean).join(" ") : "";
  const nextStep = c51
    ? (c51NextStep || "Устраните оставшиеся пробелы в критериях и подтвердите доказательства.")
    : [
      c51BlockingReason ?? "",
      scoreMissing ? "Наберите минимум 10 из 12 баллов." : "",
      !keyActionDone ? (keyScore == null ? "Оценка ключевого действия не сохранена." :
        "Ключевое действие — " + keyScore + " из 2.") +
        " Цель — 2 из 2. " + (simulation.id === "c2" ? "В конце разговора примите план или верните его на доработку. Объясните решение Артёму." : "В следующем разговоре важно " + (keyAction?.label ?? "выполнить ключевое действие") + ".") : "",
      passed ? (nextLevel ? "Оба условия выполнены. Попробуйте более сложный разговор." : "Вы завершили все уровни этой симуляции.") : ""
    ].filter(Boolean).join(" ");
  const hasStrengths = grade.strengths.length > 0;
  const hasGrowth = grade.growth.length > 0;
  const hasKeyLine = Boolean(grade.rewrittenLine.original.trim() || grade.rewrittenLine.improved.trim());
  const hasHiddenFactors = Boolean(
    grade.hiddenFactors &&
    (grade.hiddenFactors.revealed.length > 0 || grade.hiddenFactors.missed.length > 0)
  );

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
            <div className="score-view">
              <svg viewBox="0 0 110 110" aria-hidden="true">
                <circle cx="55" cy="55" r="49" />
                <circle cx="55" cy="55" r="49" pathLength="12" strokeDasharray={`${grade.finalScore} 12`} />
              </svg>
              <p className={`font-heading text-5xl font-extrabold ${passed ? scoreClass(grade.band) : "text-ink"}`}>{grade.finalScore}/12</p>
              <p className="mt-1 text-sm font-semibold text-muted">{passed ? scoreBands[grade.band].label : "Уровень пока не пройден"}</p>
            </div>
          </div>
          <div className="mt-5 grid gap-3 md:grid-cols-3">
            <div className="rounded-md bg-brand-soft p-4">
              <p className="text-xs font-semibold uppercase text-muted">До штрафов</p>
              <p className="mt-1 text-2xl font-bold text-ink">{grade.rawScore}/12</p>
            </div>
            <div className="rounded-md bg-brand-soft p-4">
              <p className="text-xs font-semibold uppercase text-muted">Штраф за флаги</p>
              <p className="mt-1 text-2xl font-bold text-brand-red">{grade.penalty ? "−" + grade.penalty : "0"}</p>
            </div>
            <div className="rounded-md bg-brand-soft p-4">
              <p className="text-xs font-semibold uppercase text-muted">Рекомендация</p>
              <p className="mt-1 font-semibold text-ink">{recommendationText}</p>
            </div>
          </div>
          <div className="mt-5 flex flex-col gap-3 rounded-md border border-brand bg-brand-soft p-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase text-brand">Следующий шаг</p>
              <p className="mt-1 text-ink">
                {nextStep}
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
          {nextLevel ? <div className="mt-4 rounded-md border border-success/40 bg-success/5 px-4 py-3 text-sm text-ink">Уровень {nextLevel} открыт: для перехода нужны минимум 10 из 12 баллов и 2 из 2 за ключевое действие — оба условия выполнены.</div> : null}
        </div>

        {simulation.id === "c5-1" && c51 ? (
          <section className="rounded-lg border border-line bg-white p-6 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase text-brand">C5.1 · серверная проверка доказательств</p>
                <h2 className="mt-1 font-heading text-2xl font-bold text-ink">Договорённости и наблюдаемые действия</h2>
              </div>
              <span className={`rounded-md px-3 py-1 text-sm font-semibold ${c51.decision?.passed ? "bg-success/15 text-success" : "bg-brand-red/15 text-brand-red"}`}>
                {c51.decision?.passed ? "Прохождение подтверждено" : "Прохождение не подтверждено"}
              </span>
            </div>
            {c51BlockingReason ? <p className="mt-3 rounded-md border border-brand-red/40 bg-brand-red/5 p-3 text-sm text-brand-red">{c51BlockingReason}</p> : null}
            {criticalViolation ? (
              <div className="mt-3 rounded-md border border-brand-red/50 bg-brand-red/5 p-3">
                <p className="font-semibold text-brand-red">Критическое нарушение</p>
                {c51.criticalViolation.quote ? <blockquote className="mt-2 border-l-4 border-brand-red pl-3 text-sm text-ink">«{c51.criticalViolation.quote}»</blockquote> : null}
                {c51.criticalViolation.rationale ? <p className="mt-2 text-sm text-muted">{c51.criticalViolation.rationale}</p> : null}
              </div>
            ) : null}
            <div className="mt-4 grid gap-3 md:grid-cols-3">
              {["c6_denis", "c6_artem", "c6_irina"].map((id) => {
                const action = c51.actions[id];
                if (!action) return null;
                return (
                  <article key={id} className="rounded-md border border-line p-3">
                    <p className="text-xs font-semibold uppercase text-muted">{c51ActionLabels[id]}</p>
                    <p className={`mt-1 font-semibold ${action.state === "confirmed" ? "text-success" : action.state === "absent" ? "text-brand-red" : "text-ink"}`}>
                      {c51StateLabels[action.state]}
                    </p>
                    {action.evidence.map((item) => <blockquote key={`${id}-${item.turn}-${item.quote}`} className="mt-2 border-l-4 border-brand pl-2 text-xs text-muted">НОП [#{item.turn}]: {item.quote}</blockquote>)}
                    {action.rationale ? <p className="mt-2 text-xs text-muted">{action.rationale}</p> : null}
                    {action.missingReason ? <p className="mt-1 text-xs text-brand-red">{action.missingReason}</p> : null}
                  </article>
                );
              })}
            </div>
            <div className="mt-4 rounded-md border border-line p-3">
              <p className="text-xs font-semibold uppercase text-muted">Вопрос для гембы</p>
              {c51.actions.c6_gemba ? (
                <>
                  <p className="mt-1 font-semibold text-ink">{c51StateLabels[c51.actions.c6_gemba.state]}</p>
                  {c51.actions.c6_gemba.evidence.map((item) => <blockquote key={`gemba-${item.turn}-${item.quote}`} className="mt-2 border-l-4 border-brand pl-2 text-sm text-muted">НОП [#{item.turn}]: {item.quote}</blockquote>)}
                  {c51.actions.c6_gemba.rationale ? <p className="mt-2 text-sm text-muted">{c51.actions.c6_gemba.rationale}</p> : null}
                </>
              ) : <p className="mt-1 text-sm text-muted">Не сформулирован.</p>}
            </div>
            <details className="mt-4 rounded-md border border-line p-3">
              <summary className="cursor-pointer font-semibold text-ink">Все наблюдаемые действия и доказательства</summary>
              <div className="mt-3 grid gap-2">
                {Object.entries(c51.actions).map(([id, action]) => (
                  <article key={id} className="rounded-md border border-line p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-ink">{c51ActionLabels[id] ?? id}</p>
                      <p className={`text-xs font-semibold ${action.state === "confirmed" ? "text-success" : action.state === "absent" ? "text-brand-red" : "text-ink"}`}>{c51StateLabels[action.state]}</p>
                    </div>
                    {action.evidence.map((item) => <blockquote key={`${id}-all-${item.turn}-${item.quote}`} className="mt-2 border-l-4 border-brand pl-2 text-xs text-muted">НОП [#{item.turn}]: {item.quote}</blockquote>)}
                    {action.employeeReply ? <p className="mt-2 text-xs text-muted">Ответ сотрудника [#{action.employeeReply.turn}]: {action.employeeReply.quote}</p> : null}
                    {action.rationale ? <p className="mt-2 text-xs text-muted">{action.rationale}</p> : null}
                    {action.missingReason ? <p className="mt-1 text-xs text-brand-red">{action.missingReason}</p> : null}
                  </article>
                ))}
              </div>
            </details>
            <p className="mt-4 text-sm text-muted">Рекомендуемое следующее действие: {c51NextStep || grade.recommendationNote || "Продолжайте отрабатывать управленческий цикл."}</p>
          </section>
        ) : null}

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

          {hasStrengths ? (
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
          ) : null}
        </section>

        {hasGrowth || hasKeyLine ? (
          <section className="grid gap-5 lg:grid-cols-2">
            {hasGrowth ? (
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
            ) : null}

            {hasKeyLine ? (
              <div className="rounded-lg border border-line bg-white p-6 shadow-sm">
                <h2 className="font-heading text-2xl font-bold text-ink">Ключевая реплика</h2>
                {grade.rewrittenLine.original.trim() ? (
                  <>
                    <p className="mt-4 text-xs font-semibold uppercase text-muted">Было</p>
                    <blockquote className="mt-1 rounded-md bg-brand-soft px-4 py-3 text-ink">{grade.rewrittenLine.original}</blockquote>
                  </>
                ) : null}
                {grade.rewrittenLine.improved.trim() ? (
                  <>
                    <p className="mt-4 text-xs font-semibold uppercase text-muted">Лучше</p>
                    <blockquote className="mt-1 rounded-md border border-success bg-white px-4 py-3 text-ink">{grade.rewrittenLine.improved}</blockquote>
                  </>
                ) : null}
              </div>
            ) : null}
          </section>
        ) : null}

        {hasHiddenFactors && grade.hiddenFactors ? (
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
