import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildTrainingFeedbackIndex, validateTrainingFeedbackResponse } from "../src/lib/training-feedback";
import { boundaryScripts } from "../scripts/boundary-dialogues";
import type { Simulation } from "../src/lib/types";

const simulation = JSON.parse(readFileSync("content/simulations/c0.json", "utf8")) as Simulation;
const messages = boundaryScripts.c0.turns.slice(0, 6).flatMap((turn, index) => [
  ...(index === 0 ? [{ role: "character", speaker: simulation.speakers[0], content: simulation.firstLine }] : []),
  { role: "student", speaker: null, content: turn[0] },
  { role: "character", speaker: simulation.speakers[0], content: turn[1] }
]);
const { indexed, stopIndex } = buildTrainingFeedbackIndex(messages);
const studentIds = indexed.filter((item) => item.role === "student").map((item) => item.id);
const characterId = indexed.find((item) => item.role === "character")!.id;
const characterAfterFirstStudent = indexed.find((item, index) => item.role === "character" && index > indexed.findIndex((source) => source.id === studentIds[0]))!.id;

describe("Phase 4.6 — training feedback validation", () => {
  it("accepts confirmed NOP observations and substitutes the server quote", () => {
    const result = validateTrainingFeedbackResponse({
      strengths: [{ messageId: studentIds[0], comment: "Вы задали проверяемый вопрос." }],
      improvements: [{ messageId: studentIds[1], comment: "Не хватает срока следующего шага." }],
      suggestedPhrase: "Завтра к 12 уточните факт и договоритесь о проверке.",
      nextPractice: "Назовите срок и способ проверки."
    }, simulation, indexed);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.feedback.strengths[0]?.quote).toBe(indexed.find((item) => item.id === studentIds[0])?.content);
      expect(result.feedback.suggestedPhrase).toBeTruthy();
    }
  });

  it("hides character messages and unknown IDs from evidence", () => {
    const result = validateTrainingFeedbackResponse({
      strengths: [{ messageId: characterId, comment: "Так сказал сотрудник." }, { messageId: "m99", comment: "Неизвестный ID." }],
      improvements: [],
      suggestedPhrase: "Пример",
      nextPractice: "Действие"
    }, simulation, indexed);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toBe("feedback_no_confirmed_items");
  });

  it("drops a fabricated quote and a hidden-instruction leak", () => {
    const result = validateTrainingFeedbackResponse({
      strengths: [{ messageId: studentIds[0], comment: "Вы сказали «этой фразы в диалоге нет»." }],
      improvements: [{ messageId: studentIds[1], comment: simulation.graderRubric.slice(0, 180) }],
      suggestedPhrase: null,
      nextPractice: null
    }, simulation, indexed);
    expect(result.ok).toBe(false);
  });

  it("hides sensitive optional fields and returns unavailable without observations", () => {
    const sensitiveValue = ["s", "k", "-", "1234567890abcdef"].join("");
    const result = validateTrainingFeedbackResponse({
      strengths: [],
      improvements: [],
      suggestedPhrase: sensitiveValue,
      nextPractice: "Повторите разговор."
    }, simulation, indexed);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.feedback?.suggestedPhrase).toBeNull();
  });

  it("does not include post-STOP messages in the model index", () => {
    const withStop = [...messages, { role: "system", speaker: null, content: "СТОП" }, { role: "student", speaker: null, content: "Реплика после STOP" }];
    const index = buildTrainingFeedbackIndex(withStop);
    expect(stopIndex).toBe(-1);
    expect(index.stopIndex).toBeGreaterThanOrEqual(0);
    expect(index.indexed.some((item) => item.content === "Реплика после STOP")).toBe(false);
  });

  it("keeps strengths/improvements to at most two and deduplicates IDs", () => {
    const result = validateTrainingFeedbackResponse({
      strengths: [
        { messageId: studentIds[0], comment: "Первое." },
        { messageId: studentIds[0], comment: "Повтор." },
        { messageId: studentIds[1], comment: "Второе." },
        { messageId: studentIds[2], comment: "Третье." }
      ],
      improvements: [],
      suggestedPhrase: null,
      nextPractice: null
    }, simulation, indexed);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.feedback.strengths).toHaveLength(2);
      expect(new Set(result.feedback.strengths.map((item) => item.messageId)).size).toBe(2);
    }
  });

  it("accepts evidence-linked employee reaction and remaining action, but rejects reversed sequence", () => {
    const result = validateTrainingFeedbackResponse({
      strengths: [],
      improvements: [],
      suggestedPhrase: null,
      nextPractice: "Назовите срок проверки.",
      employeeReaction: [
        {
          studentMessageId: studentIds[0],
          characterMessageId: characterAfterFirstStudent,
          comment: "После этого сотрудник уточнил срок."
        }
      ],
      remaining: [{ messageId: studentIds[0], comment: "Осталось зафиксировать запись в CRM." }]
    }, simulation, indexed);
    expect(result.ok).toBe(false);

    const valid = validateTrainingFeedbackResponse({
      strengths: [{ messageId: studentIds[0], comment: "Вы задали проверяемый вопрос." }],
      improvements: [],
      suggestedPhrase: null,
      nextPractice: "Назовите срок проверки.",
      employeeReaction: [
        {
          studentMessageId: studentIds[0],
          characterMessageId: characterAfterFirstStudent,
          comment: "После этого сотрудник уточнил срок."
        }
      ],
      remaining: [{ messageId: studentIds[0], comment: "Осталось зафиксировать запись в CRM." }]
    }, simulation, indexed);
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.feedback.employeeReaction?.[0]?.characterMessageId).toBe(characterAfterFirstStudent);
      expect(valid.feedback.remaining?.[0]?.comment).toContain("CRM");
    }

    const reversed = validateTrainingFeedbackResponse({
      strengths: [{ messageId: studentIds[0], comment: "Вы задали проверяемый вопрос." }],
      improvements: [],
      suggestedPhrase: null,
      nextPractice: null,
      employeeReaction: [{ studentMessageId: studentIds[0], characterMessageId: characterId, comment: "Реакция." }]
    }, simulation, indexed);
    expect(reversed.ok).toBe(true);
    if (reversed.ok) expect(reversed.feedback.employeeReaction).toBeUndefined();
  });
});
