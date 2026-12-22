import Link from "next/link";
import type { Route } from "next";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getCharacters, getPublicSimulations } from "@/lib/content";
import { getCurrentStudentFromCookies } from "@/lib/current-student";
import { getSceneParticipants } from "@/lib/scene";
import { assertTrainingDatabase } from "@/lib/training-db";
import { ChatClient } from "@/app/simulations/[id]/chat/chat-client";
import { getTrainingBudgetAvailability } from "@/lib/training-live-budget";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ attempt?: string; continueFrom?: string }>;
};

export default async function TrainingChatPage({ params, searchParams }: Props) {
  await assertTrainingDatabase();
  const student = await getCurrentStudentFromCookies();
  if (!student) redirect("/login");
  const { id } = await params;
  const { attempt, continueFrom } = await searchParams;
  const simulation = getPublicSimulations().find((item) => item.id === id);
  if (!simulation) notFound();
  const scene = getSceneParticipants(simulation.speakers, simulation.firstLine, getCharacters());
  const budget = getTrainingBudgetAvailability();
  return (
    <main className="flex h-dvh flex-col overflow-hidden bg-page">
      <header className="shrink-0 border-b border-line bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-4 lg:px-8">
          <Link href={`/training/${simulation.id}` as Route} className="inline-flex items-center gap-2 text-sm font-semibold text-brand-dark">
            <ArrowLeft className="h-4 w-4" />К брифингу
          </Link>
          <div className="text-right">
            <p className="font-heading text-lg font-bold">Тренировка</p>
            <p className="text-xs text-muted">
              {process.env.TRAINING_LLM_MODE === "live" ? "Живой режим · RouterAI" : "Демо-режим · mock"} · Можно повторять. Результат не влияет на аттестацию.
            </p>
          </div>
        </div>
        <div className="h-1 bg-brand-red" />
      </header>
      <ChatClient
        mode="training"
        simulationId={simulation.id}
        title={simulation.title}
        speakers={simulation.speakers}
        goal={simulation.goal}
        briefing={simulation.briefing}
        participants={scene.participants}
        turnOrder={scene.turnOrder}
        criteria={simulation.criteria}
        avoid={simulation.avoid}
        attemptId={attempt}
        continueFrom={continueFrom}
        budget={budget}
      />
    </main>
  );
}
