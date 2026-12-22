import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildPhase47RolePrompt, getPhase47Card, phase47BasePrompt, type Phase47Message } from "../src/lib/phase47";
import type { Simulation } from "../src/lib/types";

const cards = JSON.parse(readFileSync("src/lib/phase47-cards.json", "utf8")) as ReturnType<typeof getPhase47Card>[];
const simulation = (id: string) => JSON.parse(readFileSync(join("content/simulations", id + ".json"), "utf8")) as Simulation;

const anchors: Record<string, string[][]> = {
  c0: [
    ["бер[её]т звонок на себя", "не обещай позвонить сам"],
    ["2–3 вопроса", "следующий контакт", "контрольную точку"],
    ["ложную посылку «заказ уже оформлен»", "статус остальных позиций", "17:00"]
  ],
  c1: [
    ["соглашается на скидку", "подтверждённый заказ не появляется"],
    ["покажи только запрошенную строку", "200→135", "20%→18%", "поторопился со скидкой", "А3"],
    ["нарушение собственного обещания не доказано", "бренд и суммы двух заказов не сверены", "Подвеска 40/0 относится к другим брендам"]
  ],
  c2: [
    ["принимает формальный план", "не называй подтверждённой дату"],
    ["12 дней просрочки", "срочный запрос и конкурент", "сам называешь, что доработаешь"],
    ["150", "850", "не можешь"]
  ],
  "c2-2": [
    ["даже без презентации и старых заказов", "160 минут при 150", "десять минут"],
    ["После события 4", "какая часть попала под перенос", "только затронутые шаги"],
    ["не знаешь будущих событий", "сумму ущерба не придумывай", "среду", "четвергом", "рабочими часами"]
  ],
  c3: [
    ["не отвечай «всё успею»", "165", "что сдвигаем"],
    ["сведений по этим двум заказам ты не нашла", "историю заказов Денис не передал", "Полный запрос", "подтверждённый приём"],
    ["три часа не гарантирую", "Обещание в три часа не принимай", "10:15"]
  ],
  "c4-1": [
    ["92%", "конкретный эпизод", "не признавай"],
    ["попросил срочно сдать расчёт", "вписать хоть что-нибудь", "Два комплекта к пятнице", "какие именно позиции"],
    ["Если дата уже была запрошена", "не соглашайся, что забыл дату", "реальный пробел"]
  ],
  "c4-2": [
    ["передавать всё срочное", "обычные запросы без подтверждённой даты"],
    ["Когда вам нужно получить товар", "Подтвердить доставку пока не могу", "перезвоню", "После выхода из репетиции"],
    ["5 рабочих дней", "от одной поставки", "на уровнях 2–3"]
  ],
  "c5-1": [
    ["смены темы", "тот же ответ", "не сочиняй детали контакта"],
    ["говорил по телефону с представителем «Вектора»", "замечание о цене", "дозвонился до представителя «Гаража»", "без графика"],
    ["прямого вопроса", "насмешка", "не равны личному унижению", "три уникальные"]
  ],
  "c5-2": [
    ["принимает 950", "соглашайся"],
    ["как сам понимал", "кто, что, когда и чем подтверждено", "следующего шага с ним нет"],
    ["Кто именно отправлял, надо проверить", "разные получатели", "подтверждения пока нет"]
  ]
};

const rows = [];
for (const card of cards) {
  const sim = simulation(card.scene);
  const base = phase47BasePrompt(sim, 1);
  for (let index = 0; index < card.branches.length; index++) {
    const branch = card.branches[index];
    const messages: Phase47Message[] = [{ role: "student", content: branch.question }];
    const prompt = buildPhase47RolePrompt(sim, { level: 1, messages, addressedSpeaker: card.actors[0] ?? null });
    const expectedPatterns = anchors[card.scene]?.[index] ?? [];
    const missing = expectedPatterns.filter((pattern) => !new RegExp(pattern, "iu").test(prompt));
    const stateReflectsQuestion = prompt.includes(branch.question.slice(0, 180));
    rows.push({
      scene: card.scene,
      branch: index + 1,
      level: 1,
      nopQuestion: branch.question,
      offlineContract: {
        status: missing.length === 0 && stateReflectsQuestion ? "PASS" : "FAIL",
        anchors: expectedPatterns,
        missing,
        stateReflectsQuestion,
        basePromptHash: createHash("sha256").update(base).digest("hex").slice(0, 16)
      },
      expectedBehaviorFromOwnerCard: branch.expected,
      employeeResponse: null,
      observedBehaviorDifference: null,
      live: { status: "NOT_RUN", reason: "No separate live-budget approval; owner manual mode is not used for automated tests." }
    });
  }
}

const failed = rows.filter((row) => row.offlineContract.status !== "PASS");
const output = {
  phase: "4.7",
  generatedAt: new Date().toISOString(),
  meaning: "Offline contract checks only: the built server prompt for each owner-approved branch contains the required facts/behavior anchors and reflects the NOP question in per-attempt state. No LLM was called; no employee response was observed.",
  counts: { total: rows.length, offlinePassed: rows.length - failed.length, offlineFailed: failed.length, liveRun: 0, liveNotRun: rows.length },
  rows
};
writeFileSync("reports/phase47/behavior-offline.json", JSON.stringify(output, null, 2) + "\n");
console.log(JSON.stringify(output.counts));
for (const row of failed) console.log("FAIL", row.scene, row.branch, row.offlineContract.missing);
if (failed.length) process.exitCode = 1;
