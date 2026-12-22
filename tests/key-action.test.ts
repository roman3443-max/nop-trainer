import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { Simulation } from "../src/lib/types";
import { hasKeyAction, keyActionDefinition, keyActionDoneForAttempt, keyActionMissingText, keyActions } from "../src/lib/key-action";

const simulationDir = join(process.cwd(), "content", "simulations");
const allIds = ["c0", "c1", "c2", "c2-2", "c3", "c4-1", "c4-2", "c5-1", "c5-2"];

function readSimulation(id: string) {
  return JSON.parse(readFileSync(join(simulationDir, `${id}.json`), "utf8")) as Simulation;
}

describe("per-scenario key action", () => {
  it("has a valid explicit criterion for all nine scenarios", () => {
    expect(Object.keys(keyActions).sort()).toEqual([...allIds].sort());
    for (const id of allIds) {
      const definition = keyActionDefinition(id);
      const simulation = readSimulation(id);
      expect(definition, id).not.toBeNull();
      expect(simulation.criteria.some((criterion) => criterion.id === definition?.criterionId), id).toBe(true);
    }
  });

  it("does not use c6 as a hidden fallback for c4-1", () => {
    const scores = [
      { criterionId: "c4", verifiedScore: 0 },
      { criterionId: "c6", verifiedScore: 2 }
    ];
    expect(hasKeyAction("c4-1", scores)).toBe(false);
    expect(keyActionMissingText("c4-1")).toBe("Не было отработки навыка");
  });

  it("does not accept daily sync instead of a rebuilt C2.2 schedule", () => {
    const scores = [
      { criterionId: "c4", verifiedScore: 1 },
      { criterionId: "c6", verifiedScore: 2 }
    ];
    expect(hasKeyAction("c2-2", scores)).toBe(false);
    expect(keyActionMissingText("c2-2")).toBe("Сверка не заменяет перепланирование");
  });

  it("uses the verified score, not the raw model score", () => {
    expect(hasKeyAction("c5-2", [{ criterionId: "c4", verifiedScore: 1 }])).toBe(false);
    expect(hasKeyAction("c5-2", [{ criterionId: "c4", verifiedScore: 2 }])).toBe(true);
  });

  it("recovers historical attempts from saved verified scores and closes missing data", () => {
    expect(keyActionDoneForAttempt({ simulationId: "c4-1", rulesVersion: 1, publicJson: { scores: [{ criterionId: "c4", verifiedScore: 0 }] } })).toBe(false);
    expect(keyActionDoneForAttempt({ simulationId: "c4-1", rulesVersion: 1, publicJson: { scores: [{ criterionId: "c4", verifiedScore: 2 }] } })).toBe(true);
    expect(keyActionDoneForAttempt({ simulationId: "c4-1", rulesVersion: 1, publicJson: null })).toBeUndefined();
  });
});
