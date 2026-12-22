import { describe, expect, it } from "vitest";
import { roleSimulationGuard } from "../src/lib/role-simulation-guards";

describe("Phase 4.6 — simulation fact and behavior guards", () => {
  it("ships a guard for every scenario", () => {
    for (const id of ["c0", "c1", "c2", "c2-2", "c3", "c4-1", "c4-2", "c5-1", "c5-2"]) {
      expect(roleSimulationGuard(id).length).toBeGreaterThan(80);
    }
  });

  it("pins the C0 order status to unknown instead of inventing either answer", () => {
    expect(roleSimulationGuard("c0")).toContain("Не утверждай ни «заказ сделали», ни «заказ не сделали»");
    expect(roleSimulationGuard("c0")).toContain("Не знаю, не уточнял");
  });

  it("guards the known C3/C4.2/C5.1 contradictions and rehearsal behavior", () => {
    expect(roleSimulationGuard("c3")).toContain("Не обещай «в течение 3 часов»");
    expect(roleSimulationGuard("c4-2")).toContain("за 5 рабочих дней");
    expect(roleSimulationGuard("c5-1")).toContain("только за одного персонажа");
    expect(roleSimulationGuard("c0")).toContain("я — закупщик, попробуй сейчас");
    expect(roleSimulationGuard("c4-2")).toContain("отрепетировать давление клиента");
  });
});
