import { readFileSync } from "node:fs";
import { join } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { C51Overview } from "../src/app/simulations/[id]/c51-overview";
import { getC51Agreements } from "../src/lib/c51-overview";
import { toPublicSimulation } from "../src/lib/public-simulation";
import type { Simulation } from "../src/lib/types";

const simulation = JSON.parse(
  readFileSync(join(process.cwd(), "content", "simulations", "c5-1.json"), "utf8")
) as Simulation;

describe("C5.1 first screen", () => {
  it("shows the new task block and three morning agreements", () => {
    const agreements = getC51Agreements(simulation.briefing);
    expect(agreements).toHaveLength(3);
    const markup = renderToStaticMarkup(
      React.createElement(
        C51Overview,
        { task: simulation.goal, agreements, teamTable: "" },
        React.createElement("button", { type: "button" }, "Начать диалог")
      )
    );
    expect(markup).toContain("Вечерний отчёт");
    expect(markup).toContain("Вы — начальник отдела продаж. В конце дня вы сверяете утренние договорённости с Денисом, Артёмом и Ириной.");
    expect(markup).toContain("Проведите вечерний отчёт отдела. Оцените выполнение утренних договорённостей, разберитесь в причинах отклонений и отметьте успешные действия сотрудников. Согласуйте дальнейшие действия, сроки и способы контроля. Определите, какой вопрос необходимо проверить непосредственно на рабочем месте в ходе гембы.");
    expect(markup).toContain("Денис · «Вектор»");
    expect(markup).toContain("О чём договорились утром");
    expect(markup).toContain("Начать диалог");
    expect(markup).toContain("Подробнее о команде");
  });

  it("does not expose closed day results in public C5.1 briefing", () => {
    const publicSimulation = toPublicSimulation(simulation);
    expect(publicSimulation.briefing).not.toContain("95");
    expect(publicSimulation.briefing).not.toContain("пятниц");
    expect(publicSimulation.briefing).not.toContain("не выяснил");
    expect(publicSimulation.briefing).not.toContain("один заказ");
  });
});
