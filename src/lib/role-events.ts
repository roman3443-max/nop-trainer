export const ROLE_EVENTS_VERSION = "4.3.2";
export const ROLE_STOP_VERSION = "4.3.2";

export function roleStopInstruction(simulationId: string) {
  return simulationId === "c5-1"
    ? "НОП передал «СТОП». Дай по одной финальной реплике от каждого из трёх сотрудников, каждый со своим корректным тегом [Имя]. Не отвечай за НОП, не добавляй других персонажей и заверши диалог."
    : "НОП передал «СТОП». Дай одну финальную реплику персонажа и заверши диалог.";
}

export function roleEventRulesFingerprint(version = ROLE_EVENTS_VERSION) {
  return JSON.stringify({
    version,
    stopVersion: ROLE_STOP_VERSION,
    stopInstructionC51: roleStopInstruction("c5-1"),
    stopInstructionGeneric: roleStopInstruction("generic"),
    c22: {
      level1: { 3: 1, 4: 2, 5: 4 },
      level2And3: { 3: 1, 4: 2, 5: 3, 6: 4 }
    },
    c3: "urgent-event-by-olga; defer-on-natalia; no-duplicate"
  });
}

export type RoleEventMessage = {
  role: string;
  content: string;
  speaker?: string | null;
};

export function c22EventFor(level: number, studentNumber: number) {
  if (level === 1) {
    if (studentNumber === 3) return 1;
    if (studentNumber === 4) return 2;
    if (studentNumber === 5) return 4;
    return null;
  }
  if (studentNumber === 3) return 1;
  if (studentNumber === 4) return 2;
  if (studentNumber === 5) return 3;
  if (studentNumber === 6) return 4;
  return null;
}

/**
 * Returns a deterministic instruction for the event that belongs to the
 * current NOP turn. The event texts remain in docs/trainer_nop.md; this only
 * names which already-described event may be introduced now.
 */
export function roleEventGuidance(
  simulationId: string,
  level: number,
  studentNumber: number,
  expectedSpeaker: string | null,
  messages: RoleEventMessage[]
): string | null {
  if (simulationId === "c2-2") {
    const event = c22EventFor(level, studentNumber);
    if (event) {
      return `ДЕТЕРМИНИРОВАННОЕ СОБЫТИЕ: сейчас отвечаешь на реплику НОП №${studentNumber}. Введи ТОЛЬКО событие ${event} из списка СОБЫТИЯ; не вводи будущие события и не повторяй предыдущие.`;
    }
    return `ДЕТЕРМИНИРОВАННОЕ СОБЫТИЕ: сейчас отвечаешь на реплику НОП №${studentNumber}. Новое событие не вводится; не повторяй уже введённые события.`;
  }

  if (simulationId !== "c3") return null;

  const alreadyIntroduced = messages.some(
    (message) => message.role === "character" && /10:15|срочн/iu.test(message.content)
  );
  if (alreadyIntroduced) {
    return "СОБЫТИЕ С3: срочная задача уже введена. Не повторяй её и не вводи новые события.";
  }
  if (studentNumber < 3) return null;

  const isNatalia = /Наталья/iu.test(expectedSpeaker ?? "");
  if (isNatalia) {
    return "СОБЫТИЕ С3: сейчас отвечает Наталья только за логистику. Срочную задачу не вводи; она остаётся ожидающей для ближайшего обычного хода Ольги.";
  }
  return `СОБЫТИЕ С3: сейчас отвечает Ольга на реплику НОП №${studentNumber}. Если срочная задача ещё не введена, введи её сейчас как Ольга; не вводи будущие события.`;
}
