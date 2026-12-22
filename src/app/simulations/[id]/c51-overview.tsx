import React, { type ReactNode } from "react";
import { ChevronDown, Target, Users } from "lucide-react";
import { renderMarkdownLite } from "@/lib/markdown";
import type { C51Agreement } from "@/lib/c51-overview";

type Props = {
  task: string;
  agreements: C51Agreement[];
  teamTable: string;
  children?: ReactNode;
};

export function C51Overview({ task, agreements, teamTable, children }: Props) {
  return (
    <div className="rounded-2xl border border-line/80 bg-white p-5 shadow-sm lg:p-7">
      <p className="text-xs font-semibold uppercase tracking-wide text-brand">Брифинг · С5.1</p>
      <h1 className="mt-1 font-heading text-3xl font-bold tracking-tight text-ink lg:text-4xl">Вечерний отчёт</h1>
      <p className="mt-3 text-base leading-7 text-muted">
        Вы — начальник отдела продаж. В конце дня вы сверяете утренние договорённости с Денисом, Артёмом и Ириной.
      </p>

      <section className="goal-card mt-5 rounded-xl border border-brand/40 p-4 shadow-sm lg:p-5">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-white/80 text-brand shadow-sm ring-1 ring-brand/10">
            <Target className="h-5 w-5" />
          </span>
          <p className="premium-kicker text-brand">Ваша задача</p>
        </div>
        <p className="mt-3 text-base font-medium leading-7 text-ink lg:text-lg">{task}</p>
      </section>

      {children ? <div className="mt-4">{children}</div> : null}

      <section className="mt-5" aria-label="Утренние договорённости">
        <h2 className="font-heading text-lg font-bold text-ink">Утренние договорённости</h2>
        <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-3">
          {agreements.map((item) => (
            <article key={`${item.manager}-${item.client}`} className="rounded-xl border border-line bg-page/50 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wide text-muted">Менеджер · клиент</p>
              <h3 className="mt-0.5 font-heading text-base font-bold text-brand-dark">
                {item.manager} · «{item.client}»
              </h3>
              <p className="mt-2 text-[11px] font-semibold uppercase tracking-wide text-muted">О чём договорились утром</p>
              <p className="mt-0.5 text-sm leading-5 text-ink">{item.agreement}</p>
            </article>
          ))}
        </div>
      </section>

      <details className="group mt-4 rounded-xl border border-line bg-page/50">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 text-sm font-semibold text-brand-dark">
          <span className="inline-flex items-center gap-2">
            <Users className="h-4 w-4" />
            Подробнее о команде
          </span>
          <ChevronDown className="h-4 w-4 transition group-open:rotate-180" />
        </summary>
        {teamTable ? (
          <div
            className="markdown-lite overflow-x-auto border-t border-line px-2 pb-3 pt-2 text-sm leading-6 text-ink"
            dangerouslySetInnerHTML={{ __html: renderMarkdownLite(teamTable) }}
          />
        ) : null}
      </details>
    </div>
  );
}
