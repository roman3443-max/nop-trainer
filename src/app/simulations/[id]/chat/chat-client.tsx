"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { BookOpenText, CheckCircle2, ClipboardCheck, Loader2, RefreshCw, RotateCcw, Send, Square, X } from "lucide-react";
import { appConfig } from "@/lib/config";
import { parseCharacterReplies } from "@/lib/character-reply";
import { renderMarkdownLite } from "@/lib/markdown";
import type { SceneParticipant } from "@/lib/scene";
import { normalizeEvidenceText } from "@/lib/text-normalization";

type ChatMessage = {
  id: string;
  role: "student" | "character";
  speaker: string | null;
  content: string;
  turn: number;
};

type AttemptPayload = {
  attempt: {
    id: string;
    simulationId: string;
    level: number;
    status: "active" | "finished" | "graded" | "grading_failed" | "abandoned";
    messages: ChatMessage[];
    studentMessageCount: number;
  };
};

type Props = {
  simulationId: string;
  title: string;
  speakers: string[];
  goal: string;
  briefing: string;
  participants: SceneParticipant[];
  turnOrder: string[];
  attemptId?: string;
};

function isStopCommand(value: string) {
  return normalizeEvidenceText(value).replace(/[.!?…]+$/g, "").trim() === "стоп";
}

function messageLabel(message: ChatMessage) {
  if (message.role === "student") {
    return "НОП";
  }
  return message.speaker || "Персонаж";
}

function initials(name: string) {
  return name.split(" ").filter(Boolean).slice(0, 2).map((part) => part[0]).join("");
}

function Avatar({ name, student = false }: { name: string; student?: boolean }) {
  return (
    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold ${student ? "bg-gradient-to-br from-brand to-brand-dark text-white shadow-sm" : "border border-line/80 bg-white text-brand-dark shadow-sm"}`} aria-hidden="true">
      {student ? "НО" : initials(name)}
    </span>
  );
}

export function ChatClient({ simulationId, title, speakers, goal, briefing, participants, turnOrder, attemptId }: Props) {
  const router = useRouter();
  const [attempt, setAttempt] = useState<AttemptPayload["attempt"] | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState("");
  const [streamingText, setStreamingText] = useState("");
  const [loading, setLoading] = useState(Boolean(attemptId));
  const [sending, setSending] = useState(false);
  const [grading, setGrading] = useState(false);
  const [error, setError] = useState<string | null>(attemptId ? null : "Откройте чат через кнопку «Начать» на брифинге.");
  const [briefingOpen, setBriefingOpen] = useState(false);
  const [finishConfirmOpen, setFinishConfirmOpen] = useState(false);
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [retryContent, setRetryContent] = useState<string | null>(null);
  const [retryGrade, setRetryGrade] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const studentCount = attempt?.studentMessageCount ?? 0;
  const minReplies = appConfig.minStudentMessagesForGrading;
  const maxReplies = appConfig.maxStudentMessagesPerAttempt;
  const repliesLeft = Math.max(0, minReplies - studentCount);
  const canFinish = Boolean(attempt && attempt.status === "active" && studentCount >= minReplies && !sending);
  const canGrade = useMemo(
    () => Boolean(attempt && (attempt.status === "finished" || attempt.status === "grading_failed") && studentCount >= minReplies),
    [attempt, studentCount, minReplies]
  );

  useEffect(() => {
    if (!attemptId) {
      return;
    }
    let cancelled = false;
    async function loadAttempt() {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch(`/api/attempts/${attemptId}`, { cache: "no-store" });
        const payload = (await response.json()) as AttemptPayload & { error?: string };
        if (!response.ok) {
          setError(payload.error || "Не удалось загрузить попытку.");
          return;
        }
        if (!cancelled) {
          setAttempt(payload.attempt);
          setMessages(payload.attempt.messages);
        }
      } catch {
        setError("Не удалось подключиться к серверу.");
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }
    loadAttempt();
    return () => {
      cancelled = true;
    };
  }, [attemptId]);

  async function reloadAttempt() {
    if (!attemptId) return null;
    const response = await fetch(`/api/attempts/${attemptId}`, { cache: "no-store" });
    const payload = (await response.json()) as AttemptPayload;
    if (response.ok) {
      setAttempt(payload.attempt);
      setMessages(payload.attempt.messages);
      return payload.attempt;
    }
    return null;
  }

  useEffect(() => {
    if (!streamingText && messages.length <= 1) {
      return;
    }
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, streamingText]);

  async function sendMessage(content: string, options: { autoGrade?: boolean } = {}) {
    if (!attempt || attempt.status !== "active" || !content.trim() || sending) {
      return;
    }
    const trimmed = content.trim();
    const stop = isStopCommand(trimmed);
    if (stop && studentCount < minReplies) {
      setFinishConfirmOpen(false);
      setError(`Чтобы завершить диалог и получить разбор, нужно минимум ${minReplies} реплик. Осталось: ${repliesLeft}.`);
      return;
    }
    const localStudentMessage: ChatMessage | null = stop
      ? null
      : {
          id: `local-${Date.now()}`,
          role: "student",
          speaker: null,
          content: trimmed,
          turn: attempt.studentMessageCount + 1
        };

    if (localStudentMessage) {
      setMessages((current) => [...current, localStudentMessage]);
    }
    setDraft("");
    setSending(true);
    setStreamingText("");
    setError(null);
    setRetryContent(null);
    setRetryGrade(false);
    try {
      const response = await fetch(`/api/attempts/${attempt.id}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: trimmed })
      });
      if (!response.ok || !response.body) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string; studentMessageSaved?: boolean };
        if (localStudentMessage) {
          if (!payload.studentMessageSaved) {
            setMessages((current) => current.filter((message) => message.id !== localStudentMessage.id));
          } else {
            setAttempt((current) =>
              current ? { ...current, studentMessageCount: current.studentMessageCount + 1 } : current
            );
          }
        }
        if (!payload.studentMessageSaved && !stop) {
          setDraft(trimmed);
          setRetryContent(trimmed);
        }
        setError(payload.error || "Не удалось получить ответ персонажа.");
        return;
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let characterText = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          break;
        }
        const chunk = decoder.decode(value, { stream: true });
        characterText += chunk;
        setStreamingText(characterText);
      }
      const tail = decoder.decode();
      if (tail) {
        characterText += tail;
        setStreamingText(characterText);
      }
      const replies = parseCharacterReplies(characterText, speakers).filter((reply) => reply.content.trim());
      if (!replies.length) {
        throw new Error("empty_character_reply");
      }
      const baseTurn = (localStudentMessage?.turn ?? attempt.studentMessageCount + 1) + 1;
      setMessages((current) => [
        ...current,
        ...replies.map((reply, index) => ({
          id: `character-${Date.now()}-${index}`,
          role: "character" as const,
          speaker: reply.speaker,
          content: reply.content,
          turn: baseTurn + index
        }))
      ]);
      setStreamingText("");
      setAttempt((current) =>
        current
          ? {
              ...current,
              status: stop ? "finished" : current.status,
              studentMessageCount: current.studentMessageCount + (stop ? 0 : 1)
            }
          : current
      );
      setRetryContent(null);
      setRetryGrade(false);
      if (stop && options.autoGrade) {
        await requestGrade(attempt.id);
      }
    } catch {
      if (!stop) {
        setDraft(trimmed);
        setRetryContent(trimmed);
      }
      await reloadAttempt().catch(() => undefined);
      setError("Связь с ответом персонажа оборвалась. История обновлена: нажмите «Повторить», чтобы отправить реплику заново.");
    } finally {
      setSending(false);
    }
  }

  async function resetAttempt() {
    if (!attempt || resetting) {
      return;
    }
    setResetting(true);
    setError(null);
    try {
      const response = await fetch("/api/attempts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ simulationId, level: attempt.level, forceNew: true })
      });
      const payload = (await response.json()) as { attemptId?: string; error?: string };
      if (!response.ok || !payload.attemptId) {
        setError(payload.error || "Не удалось начать попытку заново.");
        return;
      }
      setResetConfirmOpen(false);
      router.push(`/simulations/${simulationId}/chat?attempt=${payload.attemptId}` as Route);
      router.refresh();
    } catch {
      setError("Не удалось подключиться к серверу. Попробуйте ещё раз.");
    } finally {
      setResetting(false);
    }
  }

  async function requestGrade(attemptId = attempt?.id) {
    if (!attemptId || grading) {
      return;
    }
    setGrading(true);
    setError(null);
    setRetryGrade(false);
    try {
      const response = await fetch(`/api/attempts/${attemptId}/grade`, { method: "POST" });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        await reloadAttempt().catch(() => undefined);
        setRetryGrade(true);
        setError(payload.error || "Не удалось получить разбор.");
        return;
      }
      setAttempt((current) => (current ? { ...current, status: "graded" } : current));
      setRetryGrade(false);
      router.push(`/attempts/${attemptId}/review` as Route);
    } catch {
      setRetryGrade(true);
      setError("Не удалось подключиться к серверу разбора.");
    } finally {
      setGrading(false);
    }
  }

  return (
    <section className="mx-auto flex h-[calc(100dvh-92px)] max-w-5xl flex-col gap-3 overflow-hidden px-4 py-4 lg:h-auto lg:gap-5 lg:overflow-visible lg:px-8 lg:py-8">
      <div className="shrink-0 rounded-lg border border-line bg-white p-4 shadow-sm lg:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-brand">{speakers.join(", ")}</p>
            <h1 className="mt-1 font-heading text-xl font-bold tracking-tight text-ink lg:text-2xl">{title}</h1>
            <p className="mt-2 text-xs text-muted">
              Вы — НОП. {participants.length === 1 ? "Собеседник" : "Собеседники"}: {participants.map((participant) => participant.name).join(", ")}
            </p>
            {participants.length > 1 ? (
              <p className="mt-1 text-xs text-muted">
                Порядок реплик: {turnOrder.join(" → ") || "по ходу диалога"}
                {turnOrder.length < participants.length ? " · остальные подключаются по ходу" : ""}
              </p>
            ) : null}
          </div>
          {attempt ? (
            <div className="text-left text-sm text-muted sm:text-right">
              <p>Уровень: {attempt.level}</p>
              <p>Реплик НОП: {studentCount}/{maxReplies}</p>
              {attempt.status === "active" ? (
                <p className={repliesLeft ? "text-brand" : "font-semibold text-success"}>
                  {repliesLeft ? `До разбора: ${repliesLeft}` : "Разбор доступен"}
                </p>
              ) : null}
            </div>
          ) : loading ? (
            <p className="text-sm text-muted">Загружаем попытку…</p>
          ) : null}
        </div>
        {attempt?.status === "active" ? (
          <div className="mt-4">
            <div className="h-2 overflow-hidden rounded-full bg-line">
              <div
                className="h-2 rounded-full bg-gradient-to-r from-brand to-brand-dark transition-[width]"
                style={{ width: `${Math.min(100, (studentCount / minReplies) * 100)}%` }}
              />
            </div>
          </div>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <button type="button" onClick={() => setBriefingOpen(true)} className="inline-flex items-center gap-2 text-sm font-semibold text-brand-dark">
            <BookOpenText className="h-4 w-4" />
            Цель и вводные
          </button>
          {attempt ? (
            <button
              type="button"
              onClick={() => setResetConfirmOpen(true)}
              disabled={sending || grading || resetting}
              className="inline-flex items-center gap-2 text-sm font-semibold text-muted transition hover:text-brand-dark disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" />
              {resetting ? "Сбрасываем..." : "Начать заново"}
            </button>
          ) : null}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-line bg-white p-4 shadow-sm lg:min-h-[460px] lg:flex-none lg:p-5">
        {loading ? (
          <div className="flex h-64 items-center justify-center text-muted">
            <Loader2 className="mr-2 h-5 w-5 animate-spin" />
            Загружаем попытку...
          </div>
        ) : (
          <div className="space-y-4">
            <div className="sr-only" aria-live="polite" aria-atomic="true">
              {streamingText}
            </div>
            {messages.map((message) => (
              <div key={message.id} className={`chat-message flex max-w-3xl gap-3 ${message.role === "student" ? "ml-auto flex-row-reverse" : "mr-auto"}`}>
                <Avatar name={messageLabel(message)} student={message.role === "student"} />
                <div className={message.role === "student" ? "text-right" : "text-left"}>
                  <p className="mb-1 text-xs font-semibold text-muted">{messageLabel(message)}</p>
                  <div className={message.role === "student" ? "rounded-lg bg-brand px-4 py-3 text-left text-white" : "rounded-lg bg-brand-soft px-4 py-3 text-ink"}>
                    {message.content}
                  </div>
                </div>
              </div>
            ))}
            {streamingText ? (
              <div className="chat-message mr-auto flex max-w-3xl gap-3">
                <Avatar name={speakers[0] || "Персонаж"} />
                <div>
                  <p className="mb-1 text-xs font-semibold text-muted">{speakers[0] || "Персонаж"}</p>
                  <div className="rounded-2xl rounded-tl-md border border-line/70 bg-gradient-to-br from-brand-soft/90 to-white px-4 py-3 text-ink shadow-sm">{streamingText}</div>
                </div>
              </div>
            ) : null}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {briefingOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Вводные симуляции"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setBriefingOpen(false);
            }
          }}
        >
          <div className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-lg bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-brand">Вводные</p>
                <h2 className="mt-1 font-heading text-2xl font-bold text-ink">{title}</h2>
              </div>
              <button type="button" onClick={() => setBriefingOpen(false)} className="rounded-md p-2 text-muted hover:bg-brand-soft" aria-label="Закрыть вводные" autoFocus>
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-5 rounded-md border border-brand bg-brand-soft p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-brand">Цель симуляции</p>
              <div className="markdown-lite mt-2 text-sm leading-6 text-ink" dangerouslySetInnerHTML={{ __html: renderMarkdownLite(goal) }} />
            </div>
            <div className="mt-4 rounded-md border border-line bg-white px-4 py-3 text-sm text-ink">
              <p className="premium-kicker text-brand">Кто с кем говорит</p>
              <p className="mt-1">Вы — НОП. {participants.length === 1 ? "Собеседник" : "В сцене"}: {participants.map((participant) => `${participant.name} (${participant.role})`).join(", ")}.</p>
              <p className="mt-1 text-muted">
                Порядок: {turnOrder.join(" → ") || "по ходу диалога"}
                {turnOrder.length < participants.length ? " · остальные подключаются по ходу" : ""}
              </p>
            </div>
            <div className="mt-4 rounded-md border border-line bg-white px-4 py-3 text-sm text-ink">
              Чтобы получить разбор: не меньше {minReplies} реплик, затем «Завершить и получить разбор».
            </div>
            <h3 className="mt-5 font-heading text-lg font-bold text-ink">Вводные</h3>
            <div className="markdown-lite mt-2 overflow-x-auto text-sm leading-6 text-ink" dangerouslySetInnerHTML={{ __html: renderMarkdownLite(briefing) }} />
          </div>
        </div>
      ) : null}

      {error ? (
        <div role="alert" className="shrink-0 rounded-md border border-brand-red bg-white px-4 py-3 text-sm text-brand-red">
          <p>{error}</p>
          {retryContent || retryGrade ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {retryContent ? (
                <button
                  type="button"
                  onClick={() => sendMessage(retryContent)}
                  className="inline-flex items-center gap-2 rounded-md border border-brand-red bg-white px-3 py-1.5 font-semibold text-brand-red"
                >
                  <RefreshCw className="h-4 w-4" />
                  Повторить
                </button>
              ) : null}
              {retryGrade ? (
                <button
                  type="button"
                  onClick={() => requestGrade()}
                  className="inline-flex items-center gap-2 rounded-md border border-brand-red bg-white px-3 py-1.5 font-semibold text-brand-red"
                >
                  <RefreshCw className="h-4 w-4" />
                  Повторить разбор
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {attempt && attempt.status !== "active" ? (
        <div className="shrink-0 rounded-lg border border-line bg-white p-5 shadow-sm">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-success" />
            <div>
              <h2 className="font-heading text-xl font-bold text-ink">Диалог завершён</h2>
              <p className="mt-1 text-sm text-muted">
                Реплик НОП: {studentCount}. {attempt.status === "graded" ? "Разбор готов." : "Теперь можно получить разбор."}
              </p>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            {attempt.status === "graded" ? (
              <Link
                href={`/attempts/${attempt.id}/review` as Route}
                className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2 font-semibold text-white"
              >
                <ClipboardCheck className="h-4 w-4" />
                Открыть разбор
              </Link>
            ) : canGrade ? (
              <button
                type="button"
                onClick={() => requestGrade()}
                disabled={grading}
                className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 font-semibold text-white disabled:opacity-60"
              >
                <ClipboardCheck className="h-4 w-4" />
                {grading ? "Разбор..." : attempt.status === "grading_failed" ? "Повторить разбор" : "Получить разбор"}
              </button>
            ) : (
              <p className="text-sm text-muted">
                Разбор доступен после {minReplies} реплик НОП. Сейчас: {studentCount}.{" "}
                <Link href={`/simulations/${simulationId}` as Route} className="font-semibold text-brand-dark underline">
                  Начать новую попытку
                </Link>
                .
              </p>
            )}
            <Link
              href={`/simulations/${simulationId}` as Route}
              className="rounded-xl border border-line bg-white px-4 py-2 font-semibold text-brand-dark"
            >
              В брифинг
            </Link>
          </div>
        </div>
      ) : (
        <div className="shrink-0 rounded-lg border border-line bg-white p-4 shadow-sm lg:p-5">
          <label className="text-sm font-semibold text-ink" htmlFor="message">
            Реплика НОП
          </label>
          <textarea
            id="message"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            className="premium-input mt-2 h-24 w-full resize-none rounded-xl border border-line p-3 outline-none focus:border-brand lg:h-28"
            maxLength={2000}
            disabled={!attempt || attempt.status !== "active" || sending || studentCount >= maxReplies}
            placeholder={attempt ? "Пишите как в реальном управленческом разговоре." : "Сначала начните попытку из брифинга."}
          />
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                if (canFinish) {
                  setFinishConfirmOpen(true);
                }
              }}
              disabled={!canFinish || sending}
              title={canFinish ? "Завершить диалог и получить разбор" : `Доступно после ${minReplies} реплик`}
              className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-4 py-2 font-semibold text-brand-dark disabled:opacity-50"
            >
              <Square className="h-4 w-4" />
              Завершить
            </button>
            <button
              type="button"
              onClick={() => sendMessage(draft)}
              disabled={!attempt || attempt.status !== "active" || sending || !draft.trim()}
              className="premium-button inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2 font-semibold text-white disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
              {sending ? "Отправляем..." : "Отправить"}
            </button>
          </div>
          {attempt?.status === "active" ? (
            <p className="mt-3 hidden text-sm text-muted lg:block">
              {repliesLeft
                ? `До разбора осталось ${repliesLeft} ${repliesLeft === 1 ? "реплика" : repliesLeft < 5 ? "реплики" : "реплик"}. «Завершить» станет доступно после ${minReplies}.`
                : "Можно завершить диалог — разбор откроется сразу после финальной реплики."}
            </p>
          ) : null}
          {!attemptId ? (
            <p className="mt-3 text-sm text-muted">
              <Link className="font-semibold text-brand-dark" href={`/simulations/${simulationId}` as Route}>
                Вернуться в брифинг
              </Link>
              , выбрать уровень и начать попытку.
            </p>
          ) : null}
        </div>
      )}

      {finishConfirmOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Завершение диалога"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setFinishConfirmOpen(false);
            }
          }}
        >
          <div className="w-full max-w-lg rounded-lg bg-white p-6 shadow-xl">
            <h2 className="font-heading text-2xl font-bold text-ink">Завершить диалог?</h2>
            <p className="mt-3 text-muted">
              После завершения продолжить диалог нельзя. Сейчас {studentCount} реплик НОП; разбор откроется сразу после финальной реплики персонажа.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                autoFocus
                onClick={() => {
                  setFinishConfirmOpen(false);
                  sendMessage("СТОП", { autoGrade: true });
                }}
                disabled={sending}
                className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 font-semibold text-white disabled:opacity-60"
              >
                <ClipboardCheck className="h-4 w-4" />
                Завершить и получить разбор
              </button>
              <button
                type="button"
                onClick={() => setFinishConfirmOpen(false)}
                className="rounded-md border border-line bg-white px-4 py-2 font-semibold text-brand-dark"
              >
                Отмена
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {resetConfirmOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Начать заново"
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setResetConfirmOpen(false);
            }
          }}
        >
          <div className="w-full max-w-lg rounded-lg bg-white p-6 shadow-xl">
            <h2 className="font-heading text-2xl font-bold text-ink">Начать заново?</h2>
            <p className="mt-3 text-muted">
              Текущий диалог закроется и останется в истории как «Сброшена». Новая попытка начнётся с первой реплики персонажа и текущего контента.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                autoFocus
                onClick={resetAttempt}
                disabled={resetting}
                className="premium-button inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 font-semibold text-white disabled:opacity-60"
              >
                <RotateCcw className="h-4 w-4" />
                {resetting ? "Создаём..." : "Начать заново"}
              </button>
              <button
                type="button"
                onClick={() => setResetConfirmOpen(false)}
                className="rounded-md border border-line bg-white px-4 py-2 font-semibold text-brand-dark"
              >
                Отмена
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
