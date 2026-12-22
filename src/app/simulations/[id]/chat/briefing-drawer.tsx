"use client";

import { useEffect, useState } from "react";
import { BookOpenText, FileText, ShieldCheck, X } from "lucide-react";
import { renderMarkdownLite } from "@/lib/markdown";
import type { SceneParticipant } from "@/lib/scene";
import type { PublicCriterion, PublicRedFlag } from "@/lib/types";

type Props = {
  open: boolean;
  onClose: () => void;
  title: string;
  goal: string;
  briefing: string;
  participants: SceneParticipant[];
  turnOrder: string[];
  criteria: PublicCriterion[];
  avoid: PublicRedFlag[];
  minReplies: number;
  training?: boolean;
};

export function BriefingDrawer({ open, onClose, title, goal, briefing, participants, turnOrder, criteria, avoid, minReplies, training = false }: Props) {
  const [tab, setTab] = useState<"briefing" | "criteria">("briefing");

  useEffect(() => {
    if (!open) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKey);
    return () => document.removeEventListener("keydown", handleKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-ink/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Вводные и критерии"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <p className="premium-kicker text-brand">Шпаргалка</p>
            <h2 className="mt-1 truncate font-heading text-xl font-bold text-ink">{title}</h2>
          </div>
          <button type="button" onClick={onClose} className="rounded-lg p-2 text-muted hover:bg-brand-soft hover:text-brand-dark" aria-label="Закрыть шпаргалку" autoFocus>
            <X className="h-5 w-5" />
          </button>
        </div>

        {!training && <div className="flex shrink-0 gap-1 border-b border-line px-4 py-2">
          <button
            type="button"
            onClick={() => setTab("briefing")}
            className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition ${tab === "briefing" ? "bg-brand-soft text-brand-dark" : "text-muted hover:bg-page hover:text-ink"}`}
          >
            <BookOpenText className="h-4 w-4" />
            Вводные и CRM
          </button>
          <button
            type="button"
            onClick={() => setTab("criteria")}
            className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition ${tab === "criteria" ? "bg-brand-soft text-brand-dark" : "text-muted hover:bg-page hover:text-ink"}`}
          >
            <ShieldCheck className="h-4 w-4" />
            Критерии
          </button>
        </div>}

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {training || tab === "briefing" ? (
            <div className="space-y-4">
              <section className="goal-card rounded-xl border border-brand/30 p-4">
                <p className="premium-kicker text-brand">Ваша задача</p>
                <div className="markdown-lite mt-2 text-sm leading-6 text-ink" dangerouslySetInnerHTML={{ __html: renderMarkdownLite(goal) }} />
              </section>

              <section className="rounded-xl border border-line/80 bg-page/50 p-4">
                <p className="premium-kicker text-brand">Кто с кем говорит</p>
                <p className="mt-2 text-sm text-ink">Вы — НОП. {participants.length === 1 ? "Собеседник" : "В сцене"}: {participants.map((participant) => `${participant.name} (${participant.role})`).join(", ")}.</p>
                <p className="mt-2 text-xs text-muted">
                  Порядок: {turnOrder.join(" → ") || "по ходу диалога"}
                  {turnOrder.length < participants.length ? " · остальные подключаются по ходу" : ""}
                </p>
              </section>

              <section>
                <div className="flex items-center gap-2">
                  <FileText className="h-4 w-4 text-brand" />
                  <h3 className="font-heading text-base font-bold text-ink">Вводные и данные CRM</h3>
                </div>
                <div className="markdown-lite mt-2 overflow-x-auto text-sm leading-6 text-ink" dangerouslySetInnerHTML={{ __html: renderMarkdownLite(briefing) }} />
              </section>

              <p className="rounded-lg border border-line bg-white px-3 py-2 text-xs text-muted">
                Для разбора нужно не меньше {minReplies} реплик. Панель не сбрасывает ввод и переписку.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="text-sm text-muted">На что смотрит разбор: 6 критериев, каждый до 2 баллов. Максимум 12.</p>
              {criteria.map((criterion, index) => (
                <article key={criterion.id} className="rounded-xl border border-line/70 bg-gradient-to-br from-brand-soft/60 to-white p-3.5">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-brand">Критерий {index + 1}</p>
                  <h3 className="mt-1 text-sm font-semibold text-brand-dark">{criterion.title}</h3>
                  <p className="mt-1 text-xs leading-5 text-muted">{criterion.description}</p>
                </article>
              ))}
              {avoid.length ? (
                <article className="rounded-xl border border-brand-red/25 bg-brand-red/5 p-3.5">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-brand-red">Чего избегать (красные флаги)</p>
                  <ul className="mt-2 space-y-1.5">
                    {avoid.map((flag) => (
                      <li key={flag.id} className="flex gap-2 text-xs leading-5 text-ink">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-red" aria-hidden="true" />
                        <span>{flag.title}</span>
                      </li>
                    ))}
                  </ul>
                </article>
              ) : null}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
