import { describe, expect, it } from "vitest";
import { roleEventGuidance } from "../src/lib/role-events";

describe("deterministic role events", () => {
  it("uses the approved C2.2 event sequence for level 1", () => {
    expect(roleEventGuidance("c2-2", 1, 3, "Денис Орлов", [])).toContain("событие 1");
    expect(roleEventGuidance("c2-2", 1, 4, "Денис Орлов", [])).toContain("событие 2");
    expect(roleEventGuidance("c2-2", 1, 5, "Денис Орлов", [])).toContain("событие 4");
    expect(roleEventGuidance("c2-2", 1, 6, "Денис Орлов", [])).not.toContain("событие 3");
    expect(roleEventGuidance("c2-2", 1, 6, "Денис Орлов", [])).toContain("Новое событие не вводится");
  });

  it("keeps event 3 for levels 2 and 3", () => {
    for (const level of [2, 3]) {
      expect(roleEventGuidance("c2-2", level, 5, "Денис Орлов", [])).toContain("событие 3");
      expect(roleEventGuidance("c2-2", level, 6, "Денис Орлов", [])).toContain("событие 4");
    }
  });

  it("defers the C3 urgent event while Natalia is answering", () => {
    expect(roleEventGuidance("c3", 1, 3, "Ольга Белова", [])).toContain("введи её сейчас");
    expect(roleEventGuidance("c3", 1, 4, "Наталья Ермакова", [])).toContain("остаётся ожидающей");
    expect(roleEventGuidance("c3", 1, 5, "Ольга Белова", [])).toContain("введи её сейчас");
  });

  it("does not repeat the C3 event after it was introduced", () => {
    const history = [{ role: "character", content: "В 10:15 приходит срочная задача.", speaker: "Ольга Белова" }];
    expect(roleEventGuidance("c3", 1, 5, "Ольга Белова", history)).toContain("уже введена");
  });
});
