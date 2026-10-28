"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { BookOpenText, ClipboardCheck, Loader2, Send, Square, X } from "lucide-react";
import { parseCharacterReply } from "@/lib/character-reply";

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
    status: "active" | "finished" | "graded" | "grading_failed";
    messages: ChatMessage[];
    studentMessageCount: number;
  };
};

type Props = {
  simulationId: string;
  title: string;
  speakers: string[];
  briefing: string;
  attemptId?: string;
};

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
    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold ${student ? "bg-brand text-white" : "bg-brand-soft text-brand-dark"}`} aria-hidden="true">
      {student ? "НО" : initials(name)}
    </span>
  );
}

export function ChatClient({ simulationId, title, speakers, briefing, attemptId }: Props) {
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
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const canGrade = useMemo(() => attempt && attempt.status === "finished" && attempt.studentMessageCount >= 6, [attempt]);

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
    if (!attemptId) return;
    const response = await fetch(`/api/attempts/${attemptId}`, { cache: "no-store" });
    const payload = (await response.json()) as AttemptPayload;
    if (response.ok) {
      setAttempt(payload.attempt);
      setMessages(payload.attempt.messages);
    }
  }

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, streamingText]);

  async function sendMessage(content: string) {
    if (!attempt || !content.trim() || sending) {
      return;
    }
    const localStudentMessage: ChatMessage = {
      id: `local-${Date.now()}`,
      role: "student",
      speaker: null,
      content: content.trim(),
      turn: attempt.studentMessageCount + 1
    };
    setMessages((current) => [...current, localStudentMessage]);
    setDraft("");
    setSending(true);
    setStreamingText("");
    setError(null);
    try {
      const response = await fetch(`/api/attempts/${attempt.id}/messages`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: content.trim() })
      });
      if (!response.ok || !response.body) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string; studentMessageSaved?: boolean };
        if (!payload.studentMessageSaved) {
          setMessages((current) => current.filter((message) => message.id !== localStudentMessage.id));
        } else {
          setAttempt((current) =>
            current
              ? {
                  ...current,
                  studentMessageCount: current.studentMessageCount + 1
                }
              : current
          );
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
      const characterReply = parseCharacterReply(characterText, speakers);
      setMessages((current) => [
        ...current,
        {
          id: `character-${Date.now()}`,
          role: "character",
          speaker: characterReply.speaker,
          content: characterReply.content,
          turn: localStudentMessage.turn + 1
        }
      ]);
      setStreamingText("");
      setAttempt((current) =>
        current
          ? {
              ...current,
              status: content.trim().toLocaleLowerCase("ru-RU").replace(/ё/g, "е") === "стоп" ? "finished" : current.status,
              studentMessageCount: current.studentMessageCount + 1
            }
          : current
      );
    } catch {
      setDraft(content.trim());
      await reloadAttempt().catch(() => undefined);
      setError("Связь с ответом персонажа оборвалась. История обновлена: при необходимости отправьте реплику ещё раз.");
    } finally {
      setSending(false);
    }
  }

  async function requestGrade() {
    if (!attempt || grading) {
      return;
    }
    setGrading(true);
    setError(null);
    try {
      const response = await fetch(`/api/attempts/${attempt.id}/grade`, { method: "POST" });
      const payload = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(payload.error || "Не удалось получить разбор.");
        return;
      }
      setAttempt((current) => (current ? { ...current, status: "graded" } : current));
      router.push(`/attempts/${attempt.id}/review` as Route);
    } catch {
      setError("Не удалось подключиться к серверу разбора.");
    } finally {
      setGrading(false);
    }
  }

  return (
    <section className="mx-auto flex max-w-5xl flex-col gap-5 px-8 py-8">
      <div className="rounded-lg border border-line bg-white p-5 shadow-sm">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold text-brand">{speakers.join(", ")}</p>
            <h1 className="mt-1 font-heading text-2xl font-bold text-ink">{title}</h1>
          </div>
          <div className="text-right text-sm text-muted">
            <p>Уровень: {attempt?.level ?? "-"}</p>
            <p>Реплик НОП: {attempt?.studentMessageCount ?? 0}/40</p>
          </div>
        </div>
        <button type="button" onClick={() => setBriefingOpen(true)} className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-brand-dark">
          <BookOpenText className="h-4 w-4" />
          Посмотреть вводные
        </button>
      </div>

      <div className="min-h-[460px] rounded-lg border border-line bg-white p-5 shadow-sm">
        {loading ? (
          <div className="flex h-64 items-center justify-center text-muted">
            <Loader2 className="mr-2 h-5 w-5 animate-spin" />
            Загружаем попытку...
          </div>
        ) : (
          <div className="space-y-4">
            {messages.map((message) => (
              <div key={message.id} className={`flex max-w-3xl gap-3 ${message.role === "student" ? "ml-auto flex-row-reverse" : "mr-auto"}`}>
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
              <div className="mr-auto flex max-w-3xl gap-3">
                <Avatar name={speakers[0] || "Персонаж"} />
                <div>
                  <p className="mb-1 text-xs font-semibold text-muted">{speakers[0] || "Персонаж"}</p>
                  <div className="rounded-lg bg-brand-soft px-4 py-3 text-ink">{streamingText}</div>
                </div>
              </div>
            ) : null}
            <div ref={bottomRef} />
          </div>
        )}
      </div>

      {briefingOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4" role="dialog" aria-modal="true" aria-label="Вводные симуляции">
          <div className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-lg bg-white p-6 shadow-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-brand">Вводные</p>
                <h2 className="mt-1 font-heading text-2xl font-bold text-ink">{title}</h2>
              </div>
              <button type="button" onClick={() => setBriefingOpen(false)} className="rounded-md p-2 text-muted hover:bg-brand-soft" aria-label="Закрыть вводные">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="mt-5 whitespace-pre-wrap text-sm leading-6 text-ink">{briefing}</div>
          </div>
        </div>
      ) : null}

      {error ? <div className="rounded-md border border-brand-red bg-white px-4 py-3 text-sm text-brand-red">{error}</div> : null}

      <div className="rounded-lg border border-line bg-white p-5 shadow-sm">
        <label className="text-sm font-semibold text-ink" htmlFor="message">
          Реплика НОП
        </label>
        <textarea
          id="message"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          className="mt-2 h-28 w-full resize-none rounded-md border border-line p-3 outline-none focus:border-brand"
          maxLength={2000}
          disabled={!attempt || attempt.status !== "active" || sending}
          placeholder={attempt ? "Пишите как в реальном управленческом разговоре." : "Сначала начните попытку из брифинга."}
        />
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => sendMessage("СТОП")}
              disabled={!attempt || attempt.status !== "active" || sending}
              className="inline-flex items-center gap-2 rounded-md border border-line bg-white px-4 py-2 font-semibold text-brand-dark disabled:opacity-50"
            >
              <Square className="h-4 w-4" />
              Завершить
            </button>
            <button
              type="button"
              onClick={requestGrade}
              disabled={!canGrade || grading}
              className="inline-flex items-center gap-2 rounded-md border border-line bg-white px-4 py-2 font-semibold text-brand-dark disabled:opacity-50"
            >
              <ClipboardCheck className="h-4 w-4" />
              {grading ? "Разбор..." : "Получить разбор"}
            </button>
          </div>
          <button
            type="button"
            onClick={() => sendMessage(draft)}
            disabled={!attempt || attempt.status !== "active" || sending || !draft.trim()}
            className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2 font-semibold text-white disabled:opacity-60"
          >
            <Send className="h-4 w-4" />
            {sending ? "Отправляем..." : "Отправить"}
          </button>
        </div>
        {attempt?.status === "finished" && !canGrade ? (
          <p className="mt-3 text-sm text-muted">Разбор доступен после 6 реплик НОП. Сейчас: {attempt.studentMessageCount}.</p>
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
    </section>
  );
}
