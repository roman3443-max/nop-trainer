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
});
