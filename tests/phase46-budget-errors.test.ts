import { describe, expect, it } from "vitest";
import { trainingBudgetStatus, trainingBudgetUserMessage } from "../src/lib/training-budget-errors";

describe("Phase 4.6 — user-visible budget errors", () => {
  it("maps exhausted budget to a real reason, not an LLM connection error", () => {
    expect(trainingBudgetUserMessage("training_budget_total_money")).toContain("500 ₽");
    expect(trainingBudgetUserMessage("training_budget_queue_requests")).toContain("лимит платных запросов");
    expect(trainingBudgetStatus("training_budget_total_money")).toBe(402);
  });

  it("keeps the finish reserve and diagnostic cap distinct", () => {
    expect(trainingBudgetUserMessage("training_finish_reserve")).toContain("завершение диалога");
    expect(trainingBudgetStatus("training_finish_reserve")).toBe(409);
    expect(trainingBudgetUserMessage("training_package_call_limit")).toContain("диагностического прогона");
    expect(trainingBudgetUserMessage("training_package_call_limit")).toContain("не пользовательской");
  });

  it("returns null for ordinary provider errors", () => {
    expect(trainingBudgetUserMessage("role_start_failed")).toBeNull();
  });
});
