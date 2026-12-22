import { describe, expect, it } from "vitest";
import { detectDirectAddressee, parseCharacterReply, parseCharacterReplies, resolveAddressedSpeaker, resolveSpeakerTag } from "../src/lib/character-reply";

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

  it("removes a model-written speaker label from an untagged single-speaker reply", () => {
    expect(parseCharacterReply("Артём Гусев: Сначала уточни, что уже известно клиенту.", speakers)).toEqual({
      speaker: "Артём Гусев",
      content: "Сначала уточни, что уже известно клиенту."
    });
  });

  it("removes a colon or dash after the speaker tag", () => {
    expect(parseCharacterReplies("[Ирина]: Дата отгрузки — следующая неделя. [Денис] — Хорошо.", ["Ирина Соколова", "Денис Орлов"])).toEqual([
      { speaker: "Ирина Соколова", content: "Дата отгрузки — следующая неделя." },
      { speaker: "Денис Орлов", content: "Хорошо." }
    ]);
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

  it("does not assign an unknown tag to the first speaker", () => {
    expect(parseCharacterReplies("[важно] Сначала уточни факты.", speakers)).toEqual([
      { speaker: null, content: "[важно] Сначала уточни факты." }
    ]);
  });

  it("recognizes a known name with a Latin A", () => {
    const groupSpeakers = ["Денис Орлов", "Артём Гусев", "Ирина Соколова"];
    expect(resolveSpeakerTag("Aртём", groupSpeakers)).toBe("Артём Гусев");
    expect(parseCharacterReplies("[Aртём] Срок поставки — пятница.", groupSpeakers)).toEqual([
      { speaker: "Артём Гусев", content: "Срок поставки — пятница." }
    ]);
  });

  it("keeps the last addressed speaker across a follow-up without a name", () => {
    expect(resolveAddressedSpeaker(["Всем привет, Денис, начинай", "Это какой клиент?"], ["Денис Орлов", "Артём Гусев", "Ирина Соколова"])).toBe("Денис Орлов");
    expect(resolveAddressedSpeaker(["Артём, на какую дату отчёт?", "Деньги поступили?"], ["Денис Орлов", "Артём Гусев"])).toBe("Артём Гусев");
    expect(resolveAddressedSpeaker(["Ирина, и каков результат?"], ["Денис Орлов", "Артём Гусев", "Ирина Соколова"])).toBe("Ирина Соколова");
  });

  it("detects the addressee named in the current phrase for the pre-payment UI check", () => {
    const speakers = ["Денис Орлов", "Артём Гусев", "Ирина Соколова"];
    expect(detectDirectAddressee("Ирина тебе слово", speakers)).toBe("Ирина Соколова");
    expect(detectDirectAddressee("денис стоп, ирина продолжай", speakers)).toBe("Ирина Соколова");
    expect(detectDirectAddressee("следующий", speakers)).toBeNull();
  });

  it("does not relabel a known wrong speaker as the addressed one", () => {
    expect(
      parseCharacterReplies("[Денис] Я не выяснил аналоги.", ["Ирина Соколова", "Денис Орлов", "Артём Гусев"])
    ).toEqual([{ speaker: "Денис Орлов", content: "Я не выяснил аналоги." }]);
  });

  it("maps Оля and Наталья to C3 speakers", () => {
    const c3Speakers = ["Ольга Белова", "Наталья Ермакова"];
    expect(resolveSpeakerTag("Оля", c3Speakers)).toBe("Ольга Белова");
    expect(resolveSpeakerTag("Наталья", c3Speakers)).toBe("Наталья Ермакова");
    expect(resolveSpeakerTag("Nаталья", c3Speakers)).toBe("Наталья Ермакова");
  });

  it("returns to Ольга on a C3 follow-up without a name", () => {
    const c3Speakers = ["Ольга Белова", "Наталья Ермакова"];
    const options = { fallback: "Ольга Белова", resetToFallbackWhenUnnamed: true };
    expect(resolveAddressedSpeaker(["Оля, с чего начнёшь?"], c3Speakers, options)).toBe("Ольга Белова");
    expect(resolveAddressedSpeaker(["[Наталья], примешь запрос?"], c3Speakers, options)).toBe("Наталья Ермакова");
    expect(resolveAddressedSpeaker(["[Наталья], примешь запрос?", "Что дальше?"], c3Speakers, options)).toBe("Ольга Белова");
  });

  it("uses the C5.1 direct-address policy, not the last name mentioned", () => {
    const group = ["Денис Орлов", "Артём Гусев", "Ирина Соколова"];
    const options = { fallback: "Денис Орлов" };
    expect(resolveAddressedSpeaker(["Денис, уточни, что Ирина сообщила"], group, options)).toBe("Денис Орлов");
    expect(resolveAddressedSpeaker(["Артём, Денис уже передал документы?"], group, options)).toBe("Артём Гусев");
    expect(resolveAddressedSpeaker(["Ирина, что с заказом Мотора?"], group, options)).toBe("Ирина Соколова");
    expect(resolveAddressedSpeaker(["Ирина, что с заказом Мотора?", "А когда будет подтверждение?"], group, options)).toBe("Ирина Соколова");
    expect(resolveAddressedSpeaker(["Денис, проверь артикул Ирина-2"], group, options)).toBe("Денис Орлов");
    expect(resolveAddressedSpeaker(["Денис, уточни; Ирина, проверь"], group, options)).toBe("Ирина Соколова");
  });

  it("recognizes live C5.1 addresses without commas, in any case, including mid-phrase handoff", () => {
    const group = ["Денис Орлов", "Артём Гусев", "Ирина Соколова"];
    const options = { fallback: "Денис Орлов" };
    for (const phrase of [
      "я понял Ирина продолжай",
      "Ирина тебе слово",
      "по тебе все ясно, Ирина продолжай",
      "денис стоп, ирина продолжай",
      "ИРИНА ТЕБЕ СЛОВО",
      "Ирина продолжай"
    ]) {
      expect(resolveAddressedSpeaker(["[Денис] Начинай", phrase], group, options)).toBe("Ирина Соколова");
    }
    expect(resolveAddressedSpeaker(["[Денис] Начинай", "Теперь Артем расскажи про оплату"], group, options)).toBe("Артём Гусев");
    expect(resolveAddressedSpeaker(["[Денис] Начинай", "Денис, стоп. Артём, тебе слово"], group, options)).toBe("Артём Гусев");
  });

  it("does not treat indirect mentions or subjects as a live handoff", () => {
    const group = ["Денис Орлов", "Артём Гусев", "Ирина Соколова"];
    const options = { fallback: "Денис Орлов" };
    for (const phrase of ["Что Ирина ответила?", "Что с «Ирина-2»?", "Он сказал «Ирина продолжай»", "Денис, уточни, что Ирина сообщила"]) {
      expect(resolveAddressedSpeaker(["[Денис] Начинай", phrase], group, options)).toBe("Денис Орлов");
    }
  });

  it("ignores mentions in quotes, third-person mentions and fragments of words", () => {
    const group = ["Денис Орлов", "Артём Гусев", "Ирина Соколова"];
    const options = { fallback: "Денис Орлов" };
    expect(resolveAddressedSpeaker(["Я передал, что Денис уже всё знает"], group, options)).toBe("Денис Орлов");
    expect(resolveAddressedSpeaker(["«Ирина, проверь заказ» — так я сказал вчера"], group, options)).toBe("Денис Орлов");
    expect(resolveAddressedSpeaker(["Уточни у Ирины, что с заказом"], group, options)).toBe("Денис Орлов");
    expect(resolveAddressedSpeaker(["Денисов уже отправил отчёт"], group, options)).toBe("Денис Орлов");
  });

  it("requires an explicit tag for Natalia in C3", () => {
    const c3 = ["Ольга Белова", "Наталья Ермакова"];
    const options = { fallback: "Ольга Белова", requireExplicitTag: true, resetToFallbackWhenUnnamed: true };
    expect(resolveAddressedSpeaker(["Наталья в курсе нашего процесса?"], c3, options)).toBe("Ольга Белова");
    expect(resolveAddressedSpeaker(["[Наталья] Когда подтвердите срок?"], c3, options)).toBe("Наталья Ермакова");
    expect(resolveAddressedSpeaker(["[Наталья] Когда подтвердите срок?", "Спасибо, что дальше?"], c3, options)).toBe("Ольга Белова");
    expect(resolveAddressedSpeaker(["Наталья, уточни срок"], c3, options)).toBe("Ольга Белова");
    expect(resolveAddressedSpeaker(["[Оля] С чего начнём?"], c3, options)).toBe("Ольга Белова");
  });
});
