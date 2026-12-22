"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { BookOpenText, CheckCircle2, ClipboardCheck, Loader2, RefreshCw, RotateCcw, Send, Square } from "lucide-react";
import { appConfig } from "@/lib/config";
import { detectDirectAddressee, parseCharacterReplies } from "@/lib/character-reply";
import { ROLE_STREAM_ERROR_PREFIX } from "@/lib/role-stream";
import type { SceneParticipant } from "@/lib/scene";
import type { PublicCriterion, PublicRedFlag } from "@/lib/types";
import { normalizeEvidenceText } from "@/lib/text-normalization";
import { BriefingDrawer } from "@/app/simulations/[id]/chat/briefing-drawer";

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
    feedbackReady?: boolean;
    training?: boolean;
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
  criteria: PublicCriterion[];
  avoid: PublicRedFlag[];
  attemptId?: string;
  mode?: "exam" | "training";
  budget?: { maxNop: number; remainingCalls: number; canFinish: boolean; finishOnly: boolean; estimated: boolean; note: string } | null;
  continueFrom?: string;
};

function isStopCommand(value: string) {
  return normalizeEvidenceText(value).replace(/[.!?…]+$/g, "").trim() === "стоп";
}

function isNextSpeakerCommand(value: string) {
  return /^(?:(?:ну|пожалуйста|давай|давайте)[,\s]+)*(?:следующ(?:ий|его|ая)|дальше)(?:[,\s]+пожалуйста)?$/.test(normalizeEvidenceText(value));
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

export function ChatClient({ simulationId, title, speakers, goal, briefing, participants, turnOrder, criteria, avoid, attemptId, mode = "exam", budget = null, continueFrom }: Props) {
  const router = useRouter();
  const training = mode === "training";
  const [attempt, setAttempt] = useState<AttemptPayload["attempt"] | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [selectedSpeaker, setSelectedSpeaker] = useState<string | null>(null);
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
  const [speakerConflict, setSpeakerConflict] = useState<{ addressee: string | null; selected: string } | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const draftKey = training && attemptId ? `nop-training-draft:${attemptId}` : null;
  const draftLoaded = useRef(false);
  const speakerKey = training && simulationId === "c5-1" && attemptId ? `nop-training-speaker:${attemptId}` : null;
  const speakerLoaded = useRef(false);

  const studentCount = attempt?.studentMessageCount ?? 0;
  const minReplies = appConfig.minStudentMessagesForGrading;
  const maxReplies = appConfig.maxStudentMessagesPerAttempt;
  const repliesLeft = Math.max(0, minReplies - studentCount);
  const canFinish = Boolean(attempt && attempt.status === "active" && studentCount >= minReplies && !sending);
  const canGrade = useMemo(
    () => Boolean(
      attempt
      && (training
        ? attempt.status === "finished" && !attempt.feedbackReady
        : attempt.status === "finished" || attempt.status === "grading_failed")
      && studentCount >= minReplies
    ),
    [attempt, studentCount, minReplies, training]
  );
  const reviewed = training ? Boolean(attempt?.feedbackReady) : attempt?.status === "graded";
  const briefingPath = training ? `/training/${simulationId}` : `/simulations/${simulationId}`;

  useEffect(() => {
    if (!attemptId) {
      return;
    }
    let cancelled = false;
    speakerLoaded.current = false;
    async function loadAttempt() {
      setLoading(true);
      setError(null);
      try {
        const response = await fetch(training ? `/api/training/attempts/${attemptId}` : `/api/attempts/${attemptId}`, { cache: "no-store" });
        const payload = (await response.json()) as AttemptPayload & { error?: string };
        if (!response.ok) {
          setError(payload.error || "Не удалось загрузить попытку.");
          return;
        }
        if (!cancelled) {
          setAttempt(payload.attempt);
          setMessages(payload.attempt.messages);
          if (speakerKey) {
            const lastCharacter = [...payload.attempt.messages].reverse().find((message) => message.role === "character" && message.speaker)?.speaker ?? null;
            let saved: string | null = null;
            try {
              saved = window.localStorage.getItem(speakerKey);
            } catch {
              // Storage can be unavailable; the last character still gives a valid fallback.
            }
            setSelectedSpeaker(saved && speakers.includes(saved) ? saved : lastCharacter ?? speakers[0] ?? null);
            speakerLoaded.current = true;
          }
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
  }, [attemptId, training]);

  useEffect(() => {
    if (!speakerKey || !speakerLoaded.current || !selectedSpeaker) return;
    try {
      window.localStorage.setItem(speakerKey, selectedSpeaker);
    } catch {
      // The in-memory selection is still usable.
    }
  }, [selectedSpeaker, speakerKey]);

  useEffect(() => {
    draftLoaded.current = false;
    if (!draftKey) {
      return;
    }
    try {
      const saved = window.localStorage.getItem(draftKey);
      if (saved) setDraft(saved);
      else if (continueFrom) {
        const previous = window.localStorage.getItem(`nop-training-draft:${continueFrom}`);
        if (previous) {
          setDraft(previous);
          window.localStorage.setItem(draftKey, previous);
        }
      }
    } catch {
      // Storage can be unavailable in private contexts; the in-memory draft still works.
    }
    draftLoaded.current = true;
  }, [draftKey, continueFrom]);

  useEffect(() => {
    if (!draftKey || !draftLoaded.current) return;
    try {
      if (draft) window.localStorage.setItem(draftKey, draft);
      else window.localStorage.removeItem(draftKey);
    } catch {
      // Do not make a send failure worse because localStorage is unavailable.
    }
  }, [draft, draftKey]);

  async function reloadAttempt() {
    if (!attemptId) return null;
    const response = await fetch(training ? `/api/training/attempts/${attemptId}` : `/api/attempts/${attemptId}`, { cache: "no-store" });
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
        body: JSON.stringify({
          content: trimmed,
          ...(training && simulationId === "c5-1" && selectedSpeaker ? { targetSpeaker: selectedSpeaker } : {})
        })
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
        if (response.status === 409) {
          // Вкладка могла остаться открытой после «Начать заново» или создания новой попытки.
          // Подтягиваем актуальный статус, чтобы не показывать активный ввод у закрытой попытки.
          await reloadAttempt().catch(() => undefined);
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
      if (characterText.startsWith(ROLE_STREAM_ERROR_PREFIX)) {
        let message = stop ? "Не удалось завершить разговор. Повторите завершение" : "Не удалось получить корректный ответ сотрудника. Повторите отправку сообщения";
        try {
          const payload = JSON.parse(characterText.slice(ROLE_STREAM_ERROR_PREFIX.length)) as { error?: string };
          if (payload.error) message = payload.error;
        } catch {
          // Keep the user-facing fallback; never expose a parser error.
        }
        if (localStudentMessage) {
          setMessages((current) => current.filter((item) => item.id !== localStudentMessage.id));
        }
        if (!stop) setDraft(trimmed);
        setRetryContent(trimmed);
        setStreamingText("");
        await reloadAttempt().catch(() => undefined);
        setError(message);
        return;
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
      const lastReplySpeaker = replies.at(-1)?.speaker;
      if (lastReplySpeaker) setSelectedSpeaker(lastReplySpeaker);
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

  function requestSend(content: string) {
    if (
      training
      && simulationId === "c5-1"
      && attempt?.status === "active"
      && selectedSpeaker
      && content.trim()
      && !isStopCommand(content)
    ) {
      const direct = detectDirectAddressee(content.trim(), speakers);
      if (direct && direct !== selectedSpeaker) {
        setSpeakerConflict({ addressee: direct, selected: selectedSpeaker });
        return;
      }
      if (!direct && isNextSpeakerCommand(content.trim())) {
        const next = speakers.find((speaker) => !messages.some((message) => message.role === "character" && message.speaker === speaker));
        if (next && next !== selectedSpeaker) {
          setSpeakerConflict({ addressee: next, selected: selectedSpeaker });
          return;
        }
        if (!next) {
          setSpeakerConflict({ addressee: null, selected: selectedSpeaker });
          return;
        }
      }
    }
    void sendMessage(content);
  }

  async function resetAttempt() {
    if (!attempt || resetting) {
      return;
    }
    setResetting(true);
    setError(null);
    try {
      const response = await fetch(training ? "/api/training/attempts" : "/api/attempts", {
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
      router.push((training ? `/training/${simulationId}/chat` : `/simulations/${simulationId}/chat`) + `?attempt=${payload.attemptId}` as Route);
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
      const response = await fetch(
        training ? `/api/training/attempts/${attemptId}/feedback` : `/api/attempts/${attemptId}/grade`,
        { method: "POST" }
      );
      const payload = (await response.json()) as { error?: string; unavailable?: boolean };
      if (!response.ok) {
        await reloadAttempt().catch(() => undefined);
        setRetryGrade(true);
        setError(payload.error || (training ? "Разбор пока недоступен. Диалог сохранён, можно повторить разбор." : "Не удалось получить разбор."));
        return;
      }
      setAttempt((current) =>
        current
          ? training
            ? { ...current, feedbackReady: true }
            : { ...current, status: "graded" }
          : current
      );
      setRetryGrade(false);
      router.push((training ? `/training/review/${attemptId}` : `/attempts/${attemptId}/review`) as Route);
    } catch {
      setRetryGrade(true);
      setError("Не удалось подключиться к серверу разбора.");
    } finally {
      setGrading(false);
    }
  }

  return (
    <section className="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col gap-3 overflow-hidden px-4 py-3 sm:px-5 lg:gap-4 lg:px-8 lg:py-4">
      <div className="ai-console sticky top-0 z-20 shrink-0 rounded-xl border border-line bg-white/95 p-3.5 shadow-sm backdrop-blur lg:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="signal-label" role="status">
              <span className={sending||grading?"voice busy":"voice"} aria-hidden="true">{[1,2,3,4,5,6,7].map(n=><i key={n}/>)}</span>
              {grading ? "ИИ готовит разбор" : sending ? "ИИ отвечает" : (training ? "Тренировка · " : "AI · ") + speakers.join(", ")}
            </div>
            <h1 className="mt-1 font-heading text-xl font-bold tracking-tight text-ink lg:text-2xl">{title}</h1>
            {participants.length > 1 ? (
              <p className="mt-1 text-xs text-muted">
                Порядок реплик: {turnOrder.join(" → ") || "вы (НОП) начинаете"}
                {turnOrder.length < participants.length ? " · остальные подключаются по ходу" : ""}
              </p>
            ) : null}
          </div>
          {attempt ? (
            <div className="flex shrink-0 items-center gap-3 rounded-xl border border-line/80 bg-page/70 px-3 py-2 sm:items-start sm:px-3.5">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Уровень {attempt.level}</p>
                <p className="mt-0.5 font-heading text-lg font-bold leading-none text-ink">
                  {studentCount}
                  <span className="ml-1 text-xs font-semibold text-muted">/ {minReplies} для разбора</span>
                </p>
                <p className={`mt-0.5 text-[11px] ${repliesLeft ? "text-brand" : "font-semibold text-success"}`}>
                  {repliesLeft ? `До разбора: ${repliesLeft}` : "Разбор доступен"}
                </p>
              </div>
              <span className="h-9 w-px bg-line" aria-hidden="true" />
              <p className="text-[11px] leading-4 text-muted">всего<br /><strong className="text-ink">{studentCount}/{maxReplies}</strong></p>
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
        {training && budget ? (
          <p className="mt-2 text-[11px] leading-4 text-muted">
            {budget.finishOnly
              ? "Можно завершить и получить разбор: оставшегося лимита достаточно."
              : budget.maxNop > 0
                ? `Оценочно доступно реплик НОП: ${budget.maxNop}${budget.estimated ? " (оценка по общему лимиту)" : ""}.`
                : budget.canFinish
                  ? "Новые платные реплики недоступны; можно завершить диалог и получить разбор."
                  : "Платные реплики сейчас недоступны: лимит запросов или бюджета исчерпан."}
            {" "}{budget.note}
          </p>
        ) : null}
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <button
            type="button"
            onClick={() => setBriefingOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-brand/25 bg-brand-soft px-3 py-2 text-sm font-semibold text-brand-dark transition hover:border-brand/45 hover:bg-white"
          >
            <BookOpenText className="h-4 w-4" />
            Вводные и CRM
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

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-xl border border-line bg-white p-4 shadow-sm lg:p-5">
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
                <Avatar name={selectedSpeaker || speakers[0] || "Персонаж"} />
                <div>
                  <p className="mb-1 text-xs font-semibold text-muted">{selectedSpeaker || speakers[0] || "Персонаж"}</p>
                  <div className="streaming rounded-2xl rounded-tl-md border border-line/70 bg-gradient-to-br from-brand-soft/90 to-white px-4 py-3 text-ink shadow-sm">{streamingText}</div>
                </div>
              </div>
            ) : null}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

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
              <h2 className="font-heading text-xl font-bold text-ink">
                {attempt.status === "abandoned" ? "Попытка сброшена" : training ? "Тренировочный диалог завершён" : "Диалог завершён"}
              </h2>
              <p className="mt-1 text-sm text-muted">
                {attempt.status === "abandoned"
                  ? "Эта попытка закрыта. Начните новую из брифинга — диалог начнётся заново."
                  : `Реплик НОП: ${studentCount}. ${reviewed ? "Разбор готов." : "Теперь можно получить разбор."}`}
              </p>
            </div>
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            {reviewed ? (
              <Link
                href={(training ? `/training/review/${attempt.id}` : `/attempts/${attempt.id}/review`) as Route}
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
                <Link href={briefingPath as Route} className="font-semibold text-brand-dark underline">
                  Начать новую попытку
                </Link>
                .
              </p>
            )}
            <Link
              href={briefingPath as Route}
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
            onChange={(event) => {
              setDraft(event.target.value);
              setSpeakerConflict(null);
            }}
            className="premium-input mt-2 h-24 w-full resize-none rounded-xl border border-line p-3 outline-none focus:border-brand lg:h-28"
            maxLength={2000}
            disabled={!attempt || attempt.status !== "active" || sending || studentCount >= maxReplies}
            placeholder={attempt ? "Пишите как в реальном управленческом разговоре." : "Сначала начните попытку из брифинга."}
            onKeyDown={(event) => {
              if (training && event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                requestSend(draft);
              }
            }}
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
                onClick={() => requestSend(draft)}
              disabled={!attempt || attempt.status !== "active" || sending || !draft.trim()}
              className="premium-button inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2 font-semibold text-white disabled:opacity-60"
            >
              <Send className="h-4 w-4" />
              {sending ? "Отправляем..." : "Отправить"}
            </button>
          </div>
          {speakerConflict ? (
            <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="alert">
              {speakerConflict.addressee ? (
                <p>
                  В тексте вы обращаетесь к <strong>{speakerConflict.addressee}</strong>; ответит <strong>{speakerConflict.addressee}</strong>.
                  Выбранная кнопка <strong>{speakerConflict.selected}</strong> не изменит адресата. Подтвердите адресата до отправки.
                </p>
              ) : (
                <p>Команда «следующий» не найдёт свободного сотрудника: все три уже выступили. Выберите имя в тексте или измените реплику.</p>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                {speakerConflict.addressee ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedSpeaker(speakerConflict.addressee);
                      setSpeakerConflict(null);
                    }}
                    className="rounded-lg bg-brand px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    Выбрать {speakerConflict.addressee.split(" ")[0]}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setSpeakerConflict(null)}
                  className="rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-semibold text-brand-dark"
                >
                  Проверить текст
                </button>
              </div>
            </div>
          ) : null}
          {attempt?.status === "active" ? (
            <p className="mt-3 hidden text-sm text-muted lg:block">
              {repliesLeft
                ? `До разбора осталось ${repliesLeft} ${repliesLeft === 1 ? "реплика" : repliesLeft < 5 ? "реплики" : "реплик"}. «Завершить» станет доступно после ${minReplies}.`
                : "Можно завершить диалог — разбор откроется сразу после финальной реплики."}
            </p>
          ) : null}
        {training && simulationId === "c5-1" && attempt?.status === "active" && selectedSpeaker ? (
          <div className="mt-3 flex flex-wrap items-center gap-2" role="group" aria-label="Кому адресована следующая реплика">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted">
              Сейчас отвечает: <span className="text-ink">{selectedSpeaker}</span>
            </span>
            <div className="flex flex-wrap gap-1.5">
              {speakers.map((speaker) => {
                const active = selectedSpeaker === speaker;
                return (
                  <button
                    key={speaker}
                    type="button"
                    aria-pressed={active}
                    disabled={sending}
                    onClick={() => {
                      setSelectedSpeaker(speaker);
                      setSpeakerConflict(null);
                    }}
                    className={`rounded-full border px-2.5 py-1 text-xs font-semibold transition disabled:opacity-50 ${
                      active ? "border-brand bg-brand text-white" : "border-line bg-white text-brand-dark hover:border-brand/50"
                    }`}
                  >
                    {speaker.split(" ")[0]}
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
          {!attemptId ? (
            <p className="mt-3 text-sm text-muted">
              <Link className="font-semibold text-brand-dark" href={briefingPath as Route}>
                Вернуться в брифинг
              </Link>
              , выбрать уровень и начать попытку.
            </p>
          ) : null}
        </div>
      )}

      <BriefingDrawer
        open={briefingOpen}
        onClose={() => setBriefingOpen(false)}
        title={title}
        goal={goal}
        briefing={briefing}
        participants={participants}
        turnOrder={turnOrder}
        criteria={criteria}
        avoid={avoid}
        minReplies={minReplies}
        training={training}
      />

      {finishConfirmOpen ? (
        <Confirmation label="Завершение диалога" dismiss={() => setFinishConfirmOpen(false)}>
          <div className="w-full max-w-lg rounded-lg bg-white p-6 shadow-xl">
            <h2 className="font-heading text-2xl font-bold text-ink">Завершить диалог?</h2>
            <p className="mt-3 text-muted">
              После завершения продолжить диалог нельзя. Сейчас {studentCount} реплик НОП; разбор откроется сразу после финальной реплики персонажа.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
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
                data-cancel
                onClick={() => setFinishConfirmOpen(false)}
                className="rounded-md border border-line bg-white px-4 py-2 font-semibold text-brand-dark"
              >
                Отмена
              </button>
            </div>
          </div>
        </Confirmation>
      ) : null}

      {resetConfirmOpen ? (
        <Confirmation label="Начать заново" dismiss={() => setResetConfirmOpen(false)}>
          <div className="w-full max-w-lg rounded-lg bg-white p-6 shadow-xl">
            <h2 className="font-heading text-2xl font-bold text-ink">Начать заново?</h2>
            <p className="mt-3 text-muted">
              Текущий диалог закроется и останется в истории как «Сброшена». Новая попытка начнётся с первой реплики персонажа и текущего контента.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={resetAttempt}
                disabled={resetting}
                className="premium-button inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 font-semibold text-white disabled:opacity-60"
              >
                <RotateCcw className="h-4 w-4" />
                {resetting ? "Создаём..." : "Начать заново"}
              </button>
              <button
                type="button"
                data-cancel
                onClick={() => setResetConfirmOpen(false)}
                className="rounded-md border border-line bg-white px-4 py-2 font-semibold text-brand-dark"
              >
                Отмена
              </button>
            </div>
          </div>
        </Confirmation>
      ) : null}
    </section>
  );
}

function Confirmation({ label, dismiss, children }: {
  label: string;
  dismiss: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const trigger = document.activeElement;
    dialog.showModal();
    dialog.querySelector<HTMLButtonElement>("[data-cancel]")?.focus();
    return () => {
      dialog.close();
      if (trigger instanceof HTMLElement) trigger.focus();
    };
  }, []);

  return (
    <dialog ref={ref} aria-label={label} aria-modal="true"
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-lg border-0 p-0 backdrop:bg-black/50"
      onCancel={event => { event.preventDefault(); dismiss(); }}
      onKeyDown={event => {
        if (event.key !== "Tab") return;
        const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled"));
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        event.preventDefault();
        buttons[(index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
      }}>
      {children}
    </dialog>
  );
}
