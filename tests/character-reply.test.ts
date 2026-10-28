import { describe, expect, it } from "vitest";
import { parseCharacterReply } from "../src/lib/character-reply";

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
});
