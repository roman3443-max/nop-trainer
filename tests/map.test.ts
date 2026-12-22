import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(join(process.cwd(), "docs", "trainer_nop.md"), "utf8");

describe("trainer map", () => {
  it("separates supporting lessons from observable results", () => {
    expect(source).toContain("**Опорные уроки**");
    expect(source).toContain("**Наблюдаемый результат**");
    for (const id of ["С0", "С1", "С2", "С2.2", "С3", "С4.1", "С4.2", "С5.1", "С5.2"]) {
      expect(source).toContain(`| ${id} |`);
    }
  });

  it("places C2.2 after C2 as a recommendation, not a lock", () => {
    expect(source).toContain("| С2.2 | после С2");
    expect(source).toContain("не блокировка доступа");
  });

  it("marks the certification scope honestly", () => {
    expect(source).toContain("не проверяют планирование");
    expect(source).toContain("делегирование");
  });
});
