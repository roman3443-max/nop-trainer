import Link from "next/link";
import type { Route } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { getPublicSimulations } from "@/lib/content";
import { ChatClient } from "@/app/simulations/[id]/chat/chat-client";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ attempt?: string }>;
};

export default async function DemoChatPage({ params, searchParams }: Props) {
  const { id } = await params;
  const { attempt } = await searchParams;
  const simulation = getPublicSimulations().find((item) => item.id === id);
  if (!simulation) {
    notFound();
  }

  return (
    <main className="min-h-screen bg-page">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-8 py-5">
          <Link href={`/simulations/${simulation.id}` as Route} className="inline-flex items-center gap-2 text-sm font-semibold text-brand-dark">
            <ArrowLeft className="h-4 w-4" />
            В брифинг
          </Link>
          <div className="text-right">
            <p className="font-heading text-lg font-bold">{simulation.title}</p>
            <p className="text-sm text-muted">Чат с персонажем</p>
          </div>
        </div>
        <div className="h-1 bg-brand-red" />
      </header>

      <ChatClient
        simulationId={simulation.id}
        title={simulation.title}
        speakers={simulation.speakers}
        briefing={simulation.briefing}
        attemptId={attempt}
      />
    </main>
  );
}
