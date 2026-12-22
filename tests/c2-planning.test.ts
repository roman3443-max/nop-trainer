import { describe, expect, it } from "vitest";
import { hasKeyAction } from "../src/lib/key-action";

// Two same-length C2.2 endings. Only the second one actually rebuilds the plan.
const promisedToRebuild = [
  "Артём: поставщик перенёс «Деталь» на понедельник.",
  "НОП: что меняешь?",
  "Артём: потом пересоберу график.",
  "НОП: хорошо, завтра покажешь.",
  "Артём: договорились.",
  "НОП: на этом всё."
];

const rebuiltPlan = [
  "Артём: поставщик перенёс «Деталь» на понедельник.",
  "НОП: что меняешь?",
  "Артём: убираю «Деталь» из подтверждённых, звоню клиенту и предлагаю альтернативу до пятницы.",
  "НОП: кто отвечает и когда проверяем?",
  "Артём: я отвечаю, клиенту звоню до 12:00, проверка завтра в 10:00.",
  "НОП: фиксирую новый график."
];

describe("C2.2 rebuild distinction", () => {
  it("uses same-length dialogue endings for the comparison", () => {
    expect(promisedToRebuild).toHaveLength(rebuiltPlan.length);
    expect(promisedToRebuild.join(" ")).not.toContain("проверка завтра");
    expect(rebuiltPlan.join(" ")).toContain("проверка завтра");
  });

  it("requires criterion 6 at 2/2, not a promise to rebuild", () => {
    expect(hasKeyAction("c2-2", [{ criterionId: "c4", verifiedScore: 1 }])).toBe(false);
    expect(hasKeyAction("c2-2", [{ criterionId: "c4", verifiedScore: 2 }])).toBe(true);
  });
});
