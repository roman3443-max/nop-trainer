import "server-only";

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cache } from "react";
import { toPublicSimulation } from "@/lib/public-simulation";
import type { Character, Simulation } from "@/lib/types";

const contentRoot = join(process.cwd(), "content");

function readJson<T>(...segments: string[]): T {
  return JSON.parse(readFileSync(join(contentRoot, ...segments), "utf8")) as T;
}

export const getSimulationIndex = cache(() => {
  return readJson<Array<{ id: string; sourceId: string; title: string; lessons: string; speakers: string[]; file: string }>>(
    "simulations",
    "index.json"
  );
});

export const getSimulation = cache((id: string): Simulation => {
  const entry = getSimulationIndex().find((item) => item.id === id || item.sourceId === id);
  if (!entry) {
    throw new Error(`Unknown simulation: ${id}`);
  }
  return readJson<Simulation>("simulations", entry.file);
});

export const getAllSimulations = cache(() => getSimulationIndex().map((item) => getSimulation(item.id)));

export const getPublicSimulations = cache(() => getAllSimulations().map(toPublicSimulation));

export const getCharacters = cache(() => readJson<Character[]>("characters.json"));

export const getLegend = cache(() => readFileSync(join(contentRoot, "legend.md"), "utf8"));

export const getGraderPrompt = cache(() => readFileSync(join(contentRoot, "grader.md"), "utf8"));
