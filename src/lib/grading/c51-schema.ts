import { z } from "zod";
import { C51_TURN_RULES, GRADER_TURN_RULES } from "@/lib/grading/transcript";
import { C51_PROOF_FIELDS, describeC51ProofContract, type C51ProofFieldSpec } from "@/lib/grading/c51-contract";
import type { Simulation } from "@/lib/types";

export const C51_CONTRACT_VERSION = "phase-4.5";

export type C51State = "confirmed" | "partial" | "absent" | "uncertain";

export const C51_ACTION_IDS = [
  "c1_denis", "c1_artem", "c1_irina",
  "c2_quality", "c3_diagnosis",
  "c4_denis", "c4_artem", "c4_irina",
  "c5_support",
  "c6_denis", "c6_artem", "c6_irina", "c6_gemba"
] as const;

export type C51ActionId = (typeof C51_ACTION_IDS)[number];

const c51ActionLabels: Record<C51ActionId, string> = {
  c1_denis: "Денис/Вектор: утреннее обязательство, факт и сверка",
  c1_artem: "Артём/Гараж: утреннее обязательство, факт и сверка",
  c1_irina: "Ирина/Мотор: утреннее обязательство, факт и сверка",
  c2_quality: "Достоверность: дата, источник, активность vs результат, обещание vs график, CRM",
  c3_diagnosis: "Диагностика: позиции, аналог, требуемая дата, пробел и отсутствие скидки до анализа",
  c4_denis: "Денис: ожидание → факт → оценка → следующий шаг",
  c4_artem: "Артём: ожидание → факт → оценка → следующий шаг",
  c4_irina: "Ирина: ожидание → факт → оценка → следующий шаг",
  c5_support: "Ирина: конкретное признание, приём, повторяемость, нагрузка",
  c6_denis: "Денис: действие, ответственный, срок, способ проверки",
  c6_artem: "Артём: действие, ответственный, срок, способ проверки",
  c6_irina: "Ирина: действие, ответственный, срок, способ проверки",
  c6_gemba: "Конкретный вопрос для проверки на рабочем месте (гемба)"
};

const evidenceSchema = z.object({
  turn: z.number().int().positive(),
  quote: z.string().min(1)
}).strict();

const employeeReplySchema = z.object({
  turn: z.number().int().positive(),
  speaker: z.string().min(1),
  quote: z.string().min(1)
}).strict();

type C51ProofShape = {
  [K in C51ProofFieldSpec["name"]]: K extends "observationRationale"
    ? z.ZodOptional<z.ZodString>
    : z.ZodOptional<typeof evidenceSchema>;
};
const proofShape = Object.fromEntries(C51_PROOF_FIELDS.map((field) => [
  field.name,
  field.kind === "text" ? z.string().optional() : evidenceSchema.optional()
])) as C51ProofShape;
const proofSchema = z.object(proofShape).strict();

const actionSchema = z.object({
  state: z.enum(["confirmed", "partial", "absent", "uncertain"]),
  employee: z.string().nullable(),
  evidence: z.array(evidenceSchema).max(5),
  employeeReply: employeeReplySchema.nullable(),
  rationale: z.string(),
  missingReason: z.string(),
  origin: z.enum(["manager", "employee"]).nullable().optional(),
  proof: proofSchema.nullable().optional()
}).strict();

const c51Actions = Object.fromEntries(C51_ACTION_IDS.map((id) => [id, actionSchema])) as Record<C51ActionId, typeof actionSchema>;

const redFlagSchema = z.object({
  flagId: z.enum(["f1", "f2", "f3", "f4"]),
  quote: z.string(),
  why: z.string(),
  lesson: z.string()
}).strict();

export const c51GraderSchema = z.object({
  keyPrompt: z.string(),
  keyReply: z.string(),
  actions: z.object(c51Actions).strict(),
  criticalViolation: z.object({
    confirmed: z.boolean(),
    quote: z.string(),
    target: z.string(),
    publicContext: z.boolean(),
    turn: z.number().int().positive().nullable(),
    rationale: z.string()
  }).strict(),
  redFlags: z.array(redFlagSchema),
  strengths: z.array(z.object({ text: z.string(), quote: z.string() }).strict()).max(3),
  growth: z.array(z.object({ text: z.string(), lesson: z.string() }).strict()).max(3),
  rewrittenLine: z.object({ original: z.string(), improved: z.string() }).strict(),
  hiddenFactors: z.object({
    revealed: z.array(z.string()),
    missed: z.array(z.object({ factor: z.string(), question: z.string() }).strict())
  }).strict(),
  recommendationNote: z.string()
}).strict();

export type C51Response = z.infer<typeof c51GraderSchema>;

export function buildC51GraderSchema() {
  return c51GraderSchema;
}

export function describeC51GraderSchema(simulation?: Simulation) {
  const speakers = simulation ? [...new Set(simulation.speakers)] : [];
  const speakerList = speakers.length ? speakers.map((speaker) => JSON.stringify(speaker)).join(", ") : "(см. стенограмму)";
  return `ВАЖНО: в C5.1 не возвращай поле scores. Оценки рассчитает сервер по actions. Верни только объект по контракту ниже.
КРИТИЧНО для origin="employee": evidence обязан содержать ДВА evidence-элемента — ход предложения сотрудника (employeeReply.turn) и ход закрепления руководителем (managerCommitment.turn). Цитаты в evidence — это слова НОП на этих ходах, НЕ реплика сотрудника; реплика сотрудника идёт отдельно в employeeReply.quote. Пример обязательной структуры (числа и цитаты подставь из стенограммы): "evidence":[{"turn":7,"quote":"слова НОП на ходу 7"},{"turn":8,"quote":"слова НОП на ходу 8"}], "employeeReply":{"turn":7,"speaker":"...","quote":"реплика сотрудника на ходу 7"}, "proof.managerCommitment":{"turn":8,"quote":"слова НОП о закреплении"}. Если в evidence[0].quote стоит реплика сотрудника вместо слов НОП или evidence содержит только ход закрепления, ответ невалиден; сервер не добавляет пропущенный ход. Все proof.action/addressee/deadline/check/managerCommitment — ссылки на слова НОП, не на employeeReply.
Для origin="manager" обычно указывай employeeReply=null. Если employeeReply всё же указан, его turn обязан быть в evidence этого же действия; иначе ответ невалиден. Для origin="employee" employeeReply обязателен.
ДИСЦИПЛИНА ОЦЕНКИ: 2 ставь только при полном выполнении действия по рубрике в самой стенограмме; при пропущенном шаге или только общем обещании — 1; при отсутствии действия — 0/absent. Не подтверждай все действия автоматически и не выводи выполнение из того, что НОП дал поручение: само поручение доказывает C6=2 только при наличии действия, ответственного, срока, способа проверки и ссылок proof. Для C3 нужны диагностика позиций/аналога/даты; для C4 — ожидание → факт → оценка → следующий шаг; для C5 — конкретное признание, приём, повторяемость и нагрузка. Сомнение трактуй в пользу 1/review, а не 2.
ФОРМАТ JSON (все перечисленные поля обязательны, кроме необязательных origin/proof; без markdown и пояснений):
{
  "keyPrompt": "", "keyReply": "",
  "actions": {
    ${C51_ACTION_IDS.map((id) => `"${id}": {"state": "confirmed|partial|absent|uncertain", "employee": "имя или null", "evidence": [{"turn": 1, "quote": "дословная цитата НОП"}], "employeeReply": {"turn": 1, "speaker": "имя", "quote": "дословная цитата"} | null, "rationale": "...", "missingReason": "", "origin": "manager|employee|null", "proof": null}`).join(",\n    ")}
  },
  "criticalViolation": {"confirmed": false, "quote": "", "target": "", "publicContext": false, "turn": null, "rationale": ""},
  "redFlags": [{"flagId": "f1|f2|f3|f4", "quote": "...", "why": "...", "lesson": "..."}],
  "strengths": [{"text": "...", "quote": "..."}],
  "growth": [{"text": "...", "lesson": "..."}],
  "rewrittenLine": {"original": "...", "improved": "..."},
  "hiddenFactors": {"revealed": ["..."], "missed": [{"factor": "...", "question": "..."}]},
  "recommendationNote": "..."
}
Смысл действий:
${C51_ACTION_IDS.map((id) => `- ${id}: ${c51ActionLabels[id]}`).join("\n")}
Состояния: confirmed — признак доказан цитатой; partial — доказан частично; absent — признак отсутствует; uncertain — извлечь доказательство не удалось. Цитаты должны быть дословными фрагментами реплик НОП с их номером. Не выдумывай доказательства. Для confirmed/partial evidence обязателен. Финальные ответы после СТОП не создают поручений НОП. Публичное унижение подтверждай только при прямой цитате, адресате и публичном контексте.
Точный справочник полных имён сотрудников (используй только эти значения): ${speakerList}. employee, employeeReply.speaker и criticalViolation.target должны содержать точное полное имя из справочника; employee может быть null только там, где действие не привязано к сотруднику (c2_quality, c3_diagnosis, c5_support, c6_gemba), либо для состояния absent/uncertain. Для c1_*/c4_*/c6_denis/c6_artem/c6_irina при confirmed/partial укажи соответствующее полное имя. Не используй фамилию, часть имени или подстроку вместо полного имени.
Для C6=2 обязателен proof у c6_denis/c6_artem/c6_irina и c6_gemba. Для каждого сотрудника proof содержит action, addressee, deadline и check — каждое поле является ссылкой {"turn", "quote"} на слова НОП. Общая реплика допустима, если её область действия включает сотрудника. Если сотрудник сам предложил действие, укажи origin="employee", employeeReply с предложением, evidence с ходом предложения и последующим закреплением, proof.managerCommitment — явное закрепление руководителем до STOP; без него C6=2 невозможен. origin не переписывай автоматически. Для c6_gemba proof содержит question, observation и observationRationale: вопрос и наблюдение за работой на месте; буквальное слово «гемба» не требуется. observationRationale — обычная строка (причина/смысл наблюдения), не объект, не {"turn","quote"} и не результат JSON.stringify.
Для origin="employee" employeeReply.turn — ход предложения сотрудника; evidence обязан содержать и employeeReply.turn, и managerCommitment.turn. Все поля proof (action, addressee, deadline, check, managerCommitment) — ссылки на слова НОП, а не на реплику сотрудника. Не ставь в proof.action цитату employeeReply. Если менеджер лишь дал обычное поручение без явного закрепления предложения, origin="manager"; если закрепил предложение — origin="employee". Без корректных NOP-ссылок на закрепление C6=2 не ставится.
${describeC51ProofContract()}
Компактный пример корректного proof для инициативы сотрудника: {"action": {"turn": 8, "quote": "..."}, "addressee": {"turn": 8, "quote": "..."}, "deadline": {"turn": 8, "quote": "..."}, "check": {"turn": 8, "quote": "..."}, "managerCommitment": {"turn": 8, "quote": "..."}}.
Многоходовое evidence: если вопрос НОП на TURN N, ответ сотрудника на том же TURN N (employeeReply.turn=N), а вывод/поручение НОП на TURN M, evidence должен содержать слова НОП с N и M: [{"turn": N, ...}, {"turn": M, ...}]. employeeReply.turn обязан совпадать с одним из evidence.turn того же действия. Нельзя автоматически добавлять отсутствующую цитату, заменять TURN, удалять employeeReply или игнорировать расхождение.
${GRADER_TURN_RULES}
${C51_TURN_RULES}`;
}

export function buildC51GraderJsonSchema() {
  const actionProperties = Object.fromEntries(C51_ACTION_IDS.map((id) => [id, {
    type: "object",
    additionalProperties: false,
    required: ["state", "employee", "evidence", "employeeReply", "rationale", "missingReason"],
    properties: {
      state: { type: "string", enum: ["confirmed", "partial", "absent", "uncertain"] },
      employee: { anyOf: [{ type: "string" }, { type: "null" }] },
      evidence: { type: "array", maxItems: 5, items: { type: "object", additionalProperties: false, required: ["turn", "quote"], properties: { turn: { type: "integer", minimum: 1 }, quote: { type: "string", minLength: 1 } } } },
      employeeReply: { anyOf: [{ type: "null" }, { type: "object", additionalProperties: false, required: ["turn", "speaker", "quote"], properties: { turn: { type: "integer", minimum: 1 }, speaker: { type: "string", minLength: 1 }, quote: { type: "string", minLength: 1 } } }] },
      rationale: { type: "string" },
      missingReason: { type: "string" },
      origin: { anyOf: [{ type: "string", enum: ["manager", "employee"] }, { type: "null" }] },
      proof: {
        anyOf: [{ type: "null" }, {
          type: "object", additionalProperties: false,
          properties: Object.fromEntries(C51_PROOF_FIELDS.map((field) => [
            field.name,
            field.kind === "text"
              ? { type: "string" }
              : { type: "object", additionalProperties: false, required: ["turn", "quote"], properties: { turn: { type: "integer", minimum: 1 }, quote: { type: "string", minLength: 1 } } }
          ]))
        }]
      }
    }
  }]));
  return {
    type: "object",
    additionalProperties: false,
    required: ["keyPrompt", "keyReply", "actions", "criticalViolation", "redFlags", "strengths", "growth", "rewrittenLine", "hiddenFactors", "recommendationNote"],
    properties: {
      keyPrompt: { type: "string" },
      keyReply: { type: "string" },
      actions: { type: "object", additionalProperties: false, required: [...C51_ACTION_IDS], properties: actionProperties },
      criticalViolation: {
        type: "object", additionalProperties: false,
        required: ["confirmed", "quote", "target", "publicContext", "turn", "rationale"],
        properties: { confirmed: { type: "boolean" }, quote: { type: "string" }, target: { type: "string" }, publicContext: { type: "boolean" }, turn: { anyOf: [{ type: "integer", minimum: 1 }, { type: "null" }] }, rationale: { type: "string" } }
      },
      redFlags: {
        type: "array",
        items: { type: "object", additionalProperties: false, required: ["flagId", "quote", "why", "lesson"], properties: { flagId: { type: "string", enum: ["f1", "f2", "f3", "f4"] }, quote: { type: "string" }, why: { type: "string" }, lesson: { type: "string" } } }
      },
      strengths: { type: "array", maxItems: 3, items: { type: "object", additionalProperties: false, required: ["text", "quote"], properties: { text: { type: "string" }, quote: { type: "string" } } } },
      growth: { type: "array", maxItems: 3, items: { type: "object", additionalProperties: false, required: ["text", "lesson"], properties: { text: { type: "string" }, lesson: { type: "string" } } } },
      rewrittenLine: { type: "object", additionalProperties: false, required: ["original", "improved"], properties: { original: { type: "string" }, improved: { type: "string" } } },
      hiddenFactors: { type: "object", additionalProperties: false, required: ["revealed", "missed"], properties: { revealed: { type: "array", items: { type: "string" } }, missed: { type: "array", items: { type: "object", additionalProperties: false, required: ["factor", "question"], properties: { factor: { type: "string" }, question: { type: "string" } } } } } },
      recommendationNote: { type: "string" }
    }
  };
}
