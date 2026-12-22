import { describe, expect, it } from "vitest";
import { quoteAppearsInStudentMessages } from "../src/lib/text-normalization";

const messages = ["Скажи клиенту: «Срок поставки — пять дней», и зафиксируй это в CRM."];

describe("quote validation", () => {
  it("accepts a quote with different quotes, dashes, case and ё", () => {
    expect(quoteAppearsInStudentMessages("срок поставки - пять дней", messages)).toBe(true);
    expect(quoteAppearsInStudentMessages("Срок поставки — пять дней", messages)).toBe(true);
  });

  it("rejects a paraphrase", () => {
    expect(quoteAppearsInStudentMessages("сообщи клиенту про пять дней поставки", messages)).toBe(false);
  });

  it("rejects a quote from a character reply", () => {
    const character = "Клиент сказал, что амортизаторы долго ждать.";
    expect(character).toContain("амортизаторы долго ждать");
    expect(quoteAppearsInStudentMessages("амортизаторы долго ждать", messages)).toBe(false);
  });

  it("rejects a quote shorter than 12 characters", () => {
    expect(quoteAppearsInStudentMessages("пять дней", messages)).toBe(false);
  });

  it("accepts two real NOP fragments separated by an ellipsis", () => {
    const parts = ["Сначала уточни объём", "Потом зафиксируй дату"];
    expect(quoteAppearsInStudentMessages("Сначала уточни объём... Потом зафиксируй дату", parts)).toBe(true);
    expect(quoteAppearsInStudentMessages("Сначала уточни объём… Потом зафиксируй дату", parts)).toBe(true);
  });

  it("rejects an ellipsis quote with a fabricated part", () => {
    expect(quoteAppearsInStudentMessages("Сначала уточни объём... Придумай скидку", ["Сначала уточни объём"])).toBe(false);
  });

  it("rejects an ellipsis quote with a character part", () => {
    expect(quoteAppearsInStudentMessages("Сначала уточни объём... Клиент сказал дорого", ["Сначала уточни объём"])).toBe(false);
  });

  it("rejects short ellipsis fragments", () => {
    expect(quoteAppearsInStudentMessages("да ... нет", ["да", "нет"])).toBe(false);
  });

  it("accepts a student quote with a leading NOP label", () => {
    expect(quoteAppearsInStudentMessages("НОП: Срок поставки — пять дней", messages)).toBe(true);
    expect(quoteAppearsInStudentMessages("НОП [#3]: Срок поставки — пять дней", messages)).toBe(true);
  });

  it("does not accept a character quote even with a label", () => {
    expect(quoteAppearsInStudentMessages("Артём: Срок поставки — пять дней", messages)).toBe(false);
  });
});
