import type { PublicSimulation, Simulation } from "@/lib/types";

function publicCriterionDescription(text: string) {
  return text.replace(/^\*\*[^*]+\*\*:?\s*/, "").trim();
}

export function toPublicSimulation(simulation: Simulation): PublicSimulation {
  return {
    id: simulation.id,
    sourceId: simulation.sourceId,
    title: simulation.title,
    lessons: simulation.lessons,
    goal: simulation.goal,
    briefing: simulation.briefing,
    firstLine: simulation.firstLine,
    speakers: simulation.speakers,
    criteria: simulation.criteria.map((criterion) => ({
      id: criterion.id,
      title: criterion.title,
      description: publicCriterionDescription(criterion.text),
      score0: criterion.score0,
      score1: criterion.score1,
      score2: criterion.score2
    })),
    avoid: simulation.redFlags.map((flag) => ({
      id: flag.id,
      title: flag.text
    }))
  };
}
