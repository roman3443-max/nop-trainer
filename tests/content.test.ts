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
      if (simulation.id === "c5-1") {
        expect(simulation.firstLine.trim()).toBe("");
      } else {
        expect(simulation.firstLine.length).toBeGreaterThan(0);
      }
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

  it("starts C5.1 without a character cue so NOP opens the meeting", () => {
    const simulation = readSimulation("c5-1.json");
    expect(simulation.firstLine.trim()).toBe("");
    expect(parseCharacterReplies(simulation.firstLine, simulation.speakers)).toEqual([]);
  });

  it("keeps C5.1 role facts attached to the role prompt", () => {
    const simulation = readSimulation("c5-1.json");
    expect(simulation.rolePrompt).toContain("ФАКТЫ ПО РОЛЯМ");
    expect(simulation.rolePrompt).toContain("| Денис | «Вектор»");
    expect(simulation.rolePrompt).toContain("«Деталь» — другой клиент");
    expect(simulation.rolePrompt).toContain("Один заказ не доказывает восстановление объёма");
  });

  it("keeps the agreed C2 task aligned with its source and does not reveal a growth breakdown", () => {
    const c2 = readSimulation("c2.json");
    const agreed = "План отдела по Miles — 900 тыс. ₽. Проверьте, как Артём собирается выполнить свой план на 200 тыс. ₽. Уточните, на чём основан прирост, и решите, принять план или вернуть на доработку. Не составляйте план за Артёма.";
    expect(c2.goal).toBe(agreed);
    expect(source).toContain(`**Цель.** ${agreed}`);
    expect(c2.briefing).toContain("Ирина — 300, Денис — 250, Артём — 200");
    expect(c2.goal).not.toContain("25");
    expect(c2.goal).not.toContain("25 + 25");
    expect(c2.goal).not.toContain("50 =");
  });

  it("keeps C2 about accepting the plan and C2.2 about rebuilding it", () => {
    const c2 = readSimulation("c2.json");
    const c22 = readSimulation("c2-2.json");
    expect(c2.briefing).not.toContain("задачи: А");
    expect(c2.briefing).not.toContain("Согласование «Востока»");
    expect(c2.rolePrompt).not.toContain("Событие 2");
    expect(c2.criteria.map((criterion) => criterion.text).join(" ")).not.toContain("160 > 150");
    expect(c22.briefing).toContain("150 тыс. ₽ — уже обеспеченная часть плана");
    expect(c22.briefing).toContain("Осталось обеспечить 50 тыс. ₽");
    expect(c22.rolePrompt).toContain("на понедельник");
    expect(c22.criteria.find((criterion) => criterion.id === "c6")?.text).toContain("после сбоя");
  });

  it("does not reveal C5.2 ready totals in public briefing", () => {
    const c52 = readSimulation("c5-2.json");
    expect(c52.briefing).not.toContain("740");
    expect(c52.briefing).not.toContain("890");
    expect(c52.briefing).not.toContain("160");
    expect(c52.graderRubric).toContain("740");
    expect(c52.graderRubric).toContain("890");
    expect(c52.graderRubric).toContain("160");
  });

  it("keeps C3 logistics, timing and level constraints", () => {
    const simulation = readSimulation("c3.json");
    expect(simulation.rolePrompt).toContain("ПРАВИЛА ДИАЛОГА");
    expect(simulation.rolePrompt).toContain("«Оля» — это Ольга");
    expect(simulation.rolePrompt).toContain("[Наталья]");
    expect(simulation.rolePrompt).toContain("ответ дам в течение 3 часов");
    expect(simulation.rolePrompt).toContain("Доставку не подтверждаю");
    expect(simulation.rolePrompt).toContain("10:15");
    expect(simulation.rolePrompt).toContain("14:00");
    expect(simulation.rolePrompt).toContain("Уровни 2–3");
  });
});
