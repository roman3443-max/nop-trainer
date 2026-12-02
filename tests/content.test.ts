import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseCharacterReplies } from "../src/lib/character-reply";
import { toPublicSimulation } from "../src/lib/public-simulation";
import type { Simulation } from "../src/lib/types";
import { normalizeEvidenceText } from "../src/lib/text-normalization";

const root = process.cwd();
const source = readFileSync(join(root, "docs", "trainer_nop.md"), "utf8");
const normalizedSource = normalizeEvidenceText(source);
const simulationDir = join(root, "content", "simulations");

function simulationFiles() {
  return readdirSync(simulationDir)
    .filter((file) => file.endsWith(".json") && file !== "index.json")
    .sort();
}

function readSimulation(file: string) {
  return JSON.parse(readFileSync(join(simulationDir, file), "utf8")) as Simulation;
}

describe("generated content", () => {
  it("contains all nine simulations with required fields", () => {
    const simulations = simulationFiles().map(readSimulation);
    expect(simulations).toHaveLength(9);
    for (const simulation of simulations) {
      expect(simulation.criteria).toHaveLength(6);
      expect(simulation.redFlags.length).toBeGreaterThanOrEqual(1);
      expect(simulation.firstLine.length).toBeGreaterThan(0);
      expect(simulation.rolePrompt).toContain("{{1 / 2 / 3}}");
      expect(simulation.rolePrompt.replace("{{1 / 2 / 3}}", "1")).not.toContain("{{");
    }
  });

  it("keeps extracted prompts, first lines, criteria and rubrics verbatim after whitespace normalization", () => {
    const simulations = simulationFiles().map(readSimulation);
    for (const simulation of simulations) {
      expect(normalizedSource).toContain(normalizeEvidenceText(simulation.rolePrompt));
      expect(normalizedSource).toContain(normalizeEvidenceText(simulation.firstLine));
      expect(normalizedSource).toContain(normalizeEvidenceText(simulation.graderRubric));
      for (const criterion of simulation.criteria) {
        expect(normalizedSource).toContain(normalizeEvidenceText(criterion.text));
      }
    }
  });

  it("does not expose hidden prompt fields in public DTO", () => {
    const forbidden = ["СКРЫТО", "ВНУТРЕННИЕ ШКАЛЫ", "РАСКРЫТИЕ", "rolePrompt", "graderRubric", "redFlags"];
    for (const simulation of simulationFiles().map(readSimulation)) {
      const publicDto = JSON.stringify(toPublicSimulation(simulation));
      expect(publicDto).not.toContain(simulation.rolePrompt.slice(0, 80));
      for (const needle of forbidden) {
        expect(publicDto).not.toContain(needle);
      }
    }
  });

  it("keeps the hidden case facts out of the public legend", () => {
    const legend = readFileSync(join(root, "content", "legend.md"), "utf8");
    expect(legend).not.toContain("Ключевые факты");
    expect(legend).not.toContain("225 из 275");
    expect(legend).not.toContain("77,1%");
  });

  it("splits C5.1 first line into separate speakers", () => {
    const simulation = readSimulation("c5-1.json");
    const replies = parseCharacterReplies(simulation.firstLine, simulation.speakers);
    expect(replies.map((reply) => reply.speaker)).toEqual(["Ирина Соколова", "Денис Орлов", "Артём Гусев"]);
    expect(replies.every((reply) => reply.content.length > 0)).toBe(true);
  });
});
