import { describe, expect, it } from "vitest";
import { pedagogicalFixtures } from "../scripts/pedagogical-fixtures";

describe("pedagogical evaluation fixtures", () => {
  it("contains 72 cases, eight per scenario", () => {
    const ids = Object.keys(pedagogicalFixtures);
    expect(ids).toHaveLength(9);
    let total = 0;
    for (const id of ids) {
      const fixtures = pedagogicalFixtures[id];
      expect(fixtures.map((fixture) => fixture.name)).toEqual([
        "сильный",
        "средний",
        "слабый",
        "пограничный",
        "формально правильный",
        "boundary fail",
        "key action fail",
        "boundary pass"
      ]);
      expect(fixtures.every((fixture) => fixture.transcript.length > 20)).toBe(true);
      const [fail, keyFail, pass] = fixtures.slice(5).map((fixture) => fixture.expected);
      expect(fail).toMatchObject({ finalScore: 9, keyAction: 2, nextLevel: false });
      expect(keyFail).toMatchObject({ finalScore: 11, keyAction: 1, nextLevel: false });
      expect(pass).toMatchObject({ finalScore: 10, keyAction: 2, nextLevel: true });
      total += fixtures.length;
    }
    expect(total).toBe(72);
  });
});
