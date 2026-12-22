import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { calibrateRolePrompt, ROLE_CALIBRATION_VERSION } from "@/lib/role-prompt-calibration";
import { roleSimulationGuard } from "@/lib/role-simulation-guards";

function prompt(id: string) {
  const path = join(process.cwd(), "content", "simulations", `${id}.json`);
  return (JSON.parse(readFileSync(path, "utf8")) as { rolePrompt: string }).rolePrompt;
}

describe("Phase 4.6 course acceptance — role prompt calibration", () => {
  it("substitutes the owner-approved facts inside the card and keeps the version", () => {
    expect(ROLE_CALIBRATION_VERSION).toContain("course-acceptance");
    const c0 = calibrateRolePrompt(prompt("c0"), "c0");
    expect(c0).toContain("Статус заказа по остальным позициям ты не знаешь");
    const c2 = calibrateRolePrompt(prompt("c2"), "c2");
    expect(c2).toContain("личный план — 200");
    expect(c2).toContain("снижение до 150 без компенсации оставит 850");
    const c3 = calibrateRolePrompt(prompt("c3"), "c3");
    expect(c3).not.toContain("в течение 3 часов");
    expect(c3).toContain("окно ответа не согласовано");
    const c42 = calibrateRolePrompt(prompt("c4-2"), "c4-2");
    expect(c42).toContain("за 5 рабочих дней");
    const c51 = calibrateRolePrompt(prompt("c5-1"), "c5-1");
    expect(c51).toContain("служебная строка");
    expect(c51).not.toContain("от лица каждого");
    expect(calibrateRolePrompt(prompt("c5-1"), "c5-1", { level: 1 })).toContain("Ирина на уровне 1 не предлагает сама взять «Деталь»");
    expect(calibrateRolePrompt(prompt("c5-1"), "c5-1", { level: 2 })).not.toContain("Ирина на уровне 1 не предлагает сама взять «Деталь»");
    const c52 = calibrateRolePrompt(prompt("c5-2"), "c5-2");
    expect(c52).toContain("Кто именно отправил КП");
  });

  it("excludes future C2.2 events for the current level/turn and removes event 3 on L1", () => {
    const atCall2 = calibrateRolePrompt(prompt("c2-2"), "c2-2", { level: 1, nextStudentNumber: 2 });
    expect(atCall2).not.toContain("Событие 1 —");
    expect(atCall2).not.toContain("Событие 4 —");
    const atCall3 = calibrateRolePrompt(prompt("c2-2"), "c2-2", { level: 2, nextStudentNumber: 3 });
    expect(atCall3).toContain("Событие 1 —");
    expect(atCall3).not.toContain("Событие 2 —");
    const l1AtCall5 = calibrateRolePrompt(prompt("c2-2"), "c2-2", { level: 1, nextStudentNumber: 5 });
    expect(l1AtCall5).toContain("Событие 4 —");
    expect(l1AtCall5).not.toContain("Событие 3 —");
  });

  it("keeps only the current-level behavior paragraph and its explicit level", () => {
    const c51Level1 = calibrateRolePrompt(prompt("c5-1"), "c5-1", { level: 1 });
    expect(c51Level1).toContain("УРОВЕНЬ СЛОЖНОСТИ: 1");
    expect(c51Level1).not.toContain("3 — как 2");
    expect(c51Level1).not.toContain("Ирина настойчиво предлагает");
    const c42Level2 = calibrateRolePrompt(prompt("c4-2"), "c4-2", { level: 2 });
    expect(c42Level2).toContain("УРОВЕНЬ СЛОЖНОСТИ: 2");
    expect(c42Level2).not.toContain("3 — как 2");
    const c3Level1 = calibrateRolePrompt(prompt("c3"), "c3", { level: 1 });
    expect(c3Level1).toContain("Срочную задачу вводит Ольга");
    expect(c3Level1).not.toContain("3 — как 2");
  });

  it("does not use a priority-over-card override paragraph", () => {
    for (const id of ["c0", "c1", "c2", "c2-2", "c3", "c4-1", "c4-2", "c5-1", "c5-2"]) {
      expect(prompt(id)).not.toContain("приоритетнее карточки");
      expect(roleSimulationGuard(id)).not.toContain("приоритетнее карточки");
    }
    expect(roleSimulationGuard("c5-1")).toContain("На уровне 1 Ирина не предлагает");
  });
});
