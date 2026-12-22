import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Simulation } from "@/lib/types";
import {
  C22_EVENTS,
  PHASE47_VERSION,
  buildPhase47RolePrompt,
  derivePhase47State,
  getPhase47Card,
  phase47Event
} from "@/lib/phase47";

const scenes = ["c0", "c1", "c2", "c2-2", "c3", "c4-1", "c4-2", "c5-1", "c5-2"];
const getSimulation = (id: string) => JSON.parse(readFileSync(`content/simulations/${id}.json`, "utf8")) as Simulation;
const prompt = (id: string, level: number) => buildPhase47RolePrompt(getSimulation(id), { level });

describe("Phase 4.7 unified role cards", () => {
  it("contains all nine approved owner cards, three branches each", () => {
    for (const id of scenes) {
      const card = getPhase47Card(id);
      expect(card.scene).toBe(id);
      expect(card.branches).toHaveLength(3);
      expect(card.position.length).toBeGreaterThan(40);
      expect(card.feedback.length).toBeGreaterThan(20);
    }
    const input = JSON.parse(readFileSync("src/lib/phase47-cards.json", "utf8"));
    expect(input.map((item: { scene: string }) => item.scene)).toEqual(scenes);
  });

  it("builds all 27 level prompts with one marker and without the old guard contradictions", () => {
    for (const id of scenes) {
      for (const level of [1, 2, 3]) {
        const text = prompt(id, level);
        expect(text.startsWith(`PHASE47_CARD: ${id} / L${level}`)).toBe(true);
        expect(text).not.toContain("{{1 / 2 / 3}}");
        expect(text).not.toContain("О самом контакте ты не утверждаешь ни «звонил», ни «не звонил»");
        expect(text).not.toContain("Не выдумывай звонки, встречи, каналы связи");
        expect(text.length).toBeGreaterThan(2500);
      }
    }
  });

  it("keeps the facts that were contradictory in the previous layered prompt", () => {
    const c1 = prompt("c1", 1);
    expect(c1).toContain("«Деталь» 100→75, «Гараж» 100→75");
    expect(c1).not.toContain("В конце попроси");

    const c3 = prompt("c3", 1);
    expect(c3).toContain("три часа не гарантирую");
    expect(c3).not.toContain("ответ дам в течение 3 часов");
    expect(c3).toContain("165");

    for (const level of [1, 2, 3]) {
      expect(prompt("c4-2", level)).toContain("5 рабочих дней");
      expect(prompt("c4-2", level)).not.toContain("предупредили за неделю");
    }

    const c51 = prompt("c5-1", 1);
    expect(c51).toContain("говорил по телефону с представителем «Вектора»");
    expect(c51).toContain("дозвонился до представителя «Гаража»");
    expect(c51).toContain("ответа ему не обещали");
    expect(c51).toContain("На уровне 1 Ирина не предлагает «Деталь» сама");
    expect(c51).not.toMatch(/Ирина[^\n]{0,80}настойчиво предлагает взять «Деталь»/u);

    const c52 = prompt("c5-2", 1);
    expect(c52).toContain("Кто именно отправил КП закупщику");
    expect(c52).toContain("неизвестно");
    expect(c52).toContain("приёмщик его не видел");
  });

  it("does not leak the branch Q&A or grader rubric into the role prompt", () => {
    for (const id of scenes) {
      const card = getPhase47Card(id);
      const simulation = getSimulation(id);
      const text = prompt(id, 1);
      for (const branch of card.branches) {
        expect(text).not.toContain(branch.question);
      }
      expect(text).not.toContain(simulation.graderRubric.slice(0, 160));
    }
  });
});

describe("Phase 4.7 state and events", () => {
  it("does not promote a question or promise to a completed action", () => {
    const state = derivePhase47State("c0", 1, "Артём Гусев", [
      { role: "student", content: "Заказ уже оформлен? Ты мне вчера обещал ускорить." },
      { role: "character", speaker: "Артём Гусев", content: "Не знаю, не уточнял. Я обещал позвонить?" }
    ], null);
    expect(state.recent[0]).toContain("вопрос НОПа");
    expect(state.recent[0]).toContain("не подтверждённый факт");
    expect(state.recent[1]).toContain("намерение/обещание/поручение");
    expect(state.recent[1]).not.toContain("личное действие");
    expect(state.teacherClient).toBe(false);
  });

  it("keeps rehearsal state and whether the date was actually asked", () => {
    const before = derivePhase47State("c4-1", 1, "Денис Орлов", [
      { role: "student", content: "Я клиент. Два комплекта к пятнице." },
      { role: "character", speaker: "Денис Орлов", content: "Какие именно позиции нужны?" }
    ], null);
    expect(before.teacherClient).toBe(true);
    expect(before.dateAskedInRehearsal).toBe(false);

    const after = derivePhase47State("c4-1", 1, "Денис Орлов", [
      { role: "student", content: "Я клиент. Два комплекта к пятнице." },
      { role: "character", speaker: "Денис Орлов", content: "К какому числу вам нужна поставка?" },
      { role: "student", content: "Ты опять забыл спросить дату!" }
    ], null);
    expect(after.teacherClient).toBe(true);
    expect(after.dateAskedInRehearsal).toBe(true);
  });

  it("uses the approved C2.2 schedule by level and never repeats an event", () => {
    expect([1, 2, 3, 4, 5, 6, 7].map((turn) => phase47Event("c2-2", 1, turn, null, [], false)?.key ?? null))
      .toEqual([null, null, "c22-1", "c22-2", "c22-4", null, null]);
    expect([1, 2, 3, 4, 5, 6, 7].map((turn) => phase47Event("c2-2", 2, turn, null, [], false)?.key ?? null))
      .toEqual([null, null, "c22-1", "c22-2", "c22-3", "c22-4", null]);
    expect(phase47Event("c2-2", 1, 5, null, [], true)).toBeNull();
    expect(phase47Event("c2-2", 1, 3, null, [{ role: "character", content: C22_EVENTS[1] }], false)).toBeNull();
    expect(C22_EVENTS[4]).toContain("Объём затронутой части пока неизвестен");
  });

  it("C3 deferral, resume and STOP use only Olga's response slot", () => {
    expect(phase47Event("c3", 1, 2, "Ольга Белова", [], false)).toBeNull();
    expect(phase47Event("c3", 1, 3, "Наталья Ермакова", [], false)).toBeNull();
    const first = phase47Event("c3", 1, 3, "Ольга Белова", [], false);
    expect(first?.text).toContain("10:15");
    expect(phase47Event("c3", 1, 4, "Ольга Белова", [{ role: "character", content: first!.text }], false)).toBeNull();
    expect(phase47Event("c3", 1, 5, "Ольга Белова", [], true)).toBeNull();
  });

  it("phase47 version is explicit", () => {
    expect(PHASE47_VERSION).toMatch(/^phase-4\.7-/);
  });
});
