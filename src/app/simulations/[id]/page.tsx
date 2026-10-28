import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { getPublicSimulations } from "@/lib/content";
import { renderMarkdownLite } from "@/lib/markdown";
import { StartAttemptPanel } from "@/app/simulations/[id]/start-attempt-panel";
import { getCurrentStudentFromCookies } from "@/lib/current-student";
import { prisma } from "@/lib/db";
import { getLevelStates } from "@/lib/progression";
import { stripInlineMarkdown } from "@/lib/markdown";

type Props = {
  params: Promise<{ id: string }>;
};

export default async function SimulationPage({ params }: Props) {
  const { id } = await params;
  const simulation = getPublicSimulations().find((item) => item.id === id);
  if (!simulation) {
    notFound();
  }
  const student = await getCurrentStudentFromCookies();
  const attempts = student
    ? await prisma.attempt.findMany({
        where: { studentId: student.id, simulationId: simulation.id },
        select: { simulationId: true, level: true, finalScore: true, status: true }
      })
    : [];
  const levels = getLevelStates(attempts, simulation.id);

  return (
    <main className="min-h-screen bg-page">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-8 py-5">
          <Link href="/" className="inline-flex items-center gap-2 text-sm font-semibold text-brand-dark">
            <ArrowLeft className="h-4 w-4" />
            В каталог
          </Link>
          <p className="text-sm text-muted">{simulation.sourceId}</p>
        </div>
        <div className="h-1 bg-brand-red" />
      </header>

      <section className="mx-auto grid max-w-6xl grid-cols-[1fr_320px] gap-6 px-8 py-8">
        <article className="rounded-lg border border-line bg-white p-7 shadow-sm">
          <p className="text-sm font-semibold uppercase text-brand">Брифинг</p>
          <h1 className="mt-2 font-heading text-3xl font-bold text-ink">{simulation.title}</h1>
          <p className="mt-4 text-lg text-muted">{simulation.goal}</p>

          <div className="markdown-lite mt-7" dangerouslySetInnerHTML={{ __html: renderMarkdownLite(simulation.briefing) }} />
        </article>

        <aside className="space-y-5">
          <StartAttemptPanel simulationId={simulation.id} levels={levels} />

          <section className="rounded-lg border border-line bg-white p-5 shadow-sm">
            <h2 className="font-heading text-lg font-bold">Критерии</h2>
            <div className="mt-4 space-y-3">
              {simulation.criteria.map((criterion) => (
                <div key={criterion.id} className="rounded-md bg-brand-soft p-3">
                  <p className="text-sm font-semibold text-brand-dark">{criterion.title}</p>
                  <p className="mt-1 text-xs text-muted">{stripInlineMarkdown(criterion.description)}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-lg border border-line bg-white p-5 shadow-sm">
            <div className="flex items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-brand-red" />
              <h2 className="font-heading text-lg font-bold">Красные флаги</h2>
            </div>
            <ul className="mt-4 space-y-2 text-sm text-muted">
              {simulation.redFlags.map((flag) => (
                <li key={flag.id}>{flag.text}</li>
              ))}
            </ul>
          </section>
        </aside>
      </section>
    </main>
  );
}
