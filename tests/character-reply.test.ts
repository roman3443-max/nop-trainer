import { describe, expect, it } from "vitest";
import { parseCharacterReply, parseCharacterReplies } from "../src/lib/character-reply";

describe("character reply parser", () => {
  const speakers = ["Артём Гусев", "Наталья Ермакова"];

  it("uses a declared speaker prefix and removes it from the saved reply", () => {
    expect(parseCharacterReply("[Наталья Ермакова] Подтверждение дам после проверки.", speakers)).toEqual({
      speaker: "Наталья Ермакова",
      content: "Подтверждение дам после проверки."
    });
  });

  it("keeps an unprefixed reply with the first simulation speaker", () => {
    expect(parseCharacterReply("Сначала уточни, что уже известно клиенту.", speakers)).toEqual({
      speaker: "Артём Гусев",
      content: "Сначала уточни, что уже известно клиенту."
    });
  });

  it("resolves short names to the full speaker name", () => {
    expect(parseCharacterReplies("[Наталья] Полный запрос приму, ответ дам в течение 3 часов.", speakers)).toEqual([
      { speaker: "Наталья Ермакова", content: "Полный запрос приму, ответ дам в течение 3 часов." }
    ]);
  });

  it("splits one streamed response into several speaker messages", () => {
    const groupSpeakers = ["Ирина Соколова", "Денис Орлов", "Артём Гусев"];
    expect(
      parseCharacterReplies("[Ирина] По «Мотору» заказ на 95 тысяч. [Денис] По «Вектору» дорого. [Артём] По «Гаражу» обещали оплатить.", groupSpeakers)
    ).toEqual([
      { speaker: "Ирина Соколова", content: "По «Мотору» заказ на 95 тысяч." },
      { speaker: "Денис Орлов", content: "По «Вектору» дорого." },
      { speaker: "Артём Гусев", content: "По «Гаражу» обещали оплатить." }
    ]);
  });

  it("does not treat an unknown bracket as a speaker prefix", () => {
    expect(parseCharacterReplies("[важно] Сначала уточни факты.", speakers)).toEqual([
      { speaker: "Артём Гусев", content: "[важно] Сначала уточни факты." }
    ]);
  });
});
