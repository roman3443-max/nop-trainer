import { describe, expect, it } from "vitest";
import { validateRoleReply } from "../src/lib/role-response-validation";

const group = ["Денис Орлов", "Артём Гусев", "Ирина Соколова"];
const base = { simulationId: "c5-1", isStop: false, expectedSpeaker: "Денис Орлов", speakers: group };

describe("role reply validation", () => {
  it("accepts one tagged C5.1 reply from the expected speaker", () => {
    const result = validateRoleReply("[Денис] Проверю артикул и вернусь с датой.", base);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.replies).toEqual([{ speaker: "Денис Орлов", content: "Проверю артикул и вернусь с датой." }]);
  });

  it("rejects untagged, wrong-speaker, multi-speaker, unknown and NOP replies", () => {
    for (const raw of [
      "Проверю артикул и вернусь с датой.",
      "[Ирина] Проверю артикул и вернусь с датой.",
      "[Денис] Проверю. [Ирина] Проверю тоже.",
      "[Сергей] Проверю артикул и вернусь с датой.",
      "НОП: Проверю артикул и вернусь с датой.",
      "Проверю артикул и вернусь с датой. [#1]"
    ]) {
      expect(validateRoleReply(raw, base).ok, raw).toBe(false);
    }
  });

  it("accepts the C5.1 STOP only with three unique tagged employees", () => {
    const stop = { ...base, isStop: true, expectedSpeaker: null };
    const valid = "[Ирина] Заказ «Мотора» подтверждён.\n[Денис] По «Вектору» проверю оплату.\n[Артём] По «Гаражу» уточню дату.";
    expect(validateRoleReply(valid, stop).ok).toBe(true);
    for (const raw of [
      "[Денис] Готово.\n[Ирина] Готово.",
      "[Денис] Готово.\n[Денис] Готово ещё раз.\n[Ирина] Готово.",
      "[Денис] Готово.\n[Артём] Готово.\n[Сергей] Готово.",
      "[Денис] Готово.\n[Артём] Готово.\n[Ирина] ",
      "[Денис] Готово.\n[Артём] Готово.\n[Ирина] Готово.\n[Денис] Лишнее."
    ]) {
      expect(validateRoleReply(raw, stop).ok, raw).toBe(false);
    }
  });

  it("keeps untagged compatibility for single scenes but rejects extra speakers", () => {
    const single = { simulationId: "c2", isStop: false, expectedSpeaker: "Денис Орлов", speakers: ["Денис Орлов"] };
    expect(validateRoleReply("Уточню факты и вернусь с датой.", single).ok).toBe(true);
    expect(validateRoleReply("[Денис] Уточню.\n[Ирина] Лишнее.", single).ok).toBe(false);
    expect(validateRoleReply("[Ирина] Уточню.", single).ok).toBe(false);
  });

  it("rejects a C3 reply addressed to the wrong known speaker", () => {
    const c3 = { simulationId: "c3", isStop: false, expectedSpeaker: "Ольга Белова", speakers: ["Ольга Белова", "Наталья Ермакова"] };
    expect(validateRoleReply("[Наталья] Приму запрос.", c3).ok).toBe(false);
    expect(validateRoleReply("[Ольга] Приму запрос.", c3).ok).toBe(true);
  });

  it("strips brackets around brand and client names without accepting unknown people", () => {
    const single = { simulationId: "c2-2", isStop: false, expectedSpeaker: "Артём Гусев", speakers: ["Артём Гусев"] };
    const result = validateRoleReply("Позвоню [Гаражу] и встречусь с [Деталью].", single);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.replies[0]?.content).toBe("Позвоню Гаражу и встречусь с Деталью.");
    expect(validateRoleReply("[Сергей] Позвоню.", single).ok).toBe(false);
  });

  it("treats a leading known speaker label as the explicit speaker", () => {
    const c3 = { simulationId: "c3", isStop: false, expectedSpeaker: "Наталья Ермакова", speakers: ["Ольга Белова", "Наталья Ермакова"] };
    const result = validateRoleReply("Наталья Ермакова: Приму запрос, срок не обещаю.", c3);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.replies[0]?.speaker).toBe("Наталья Ермакова");
  });
});
