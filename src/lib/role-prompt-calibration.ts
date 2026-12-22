import { c22EventFor } from "@/lib/role-events";

export const ROLE_CALIBRATION_VERSION = "course-acceptance-2026-12-21";

/**
 * Owner-approved decisions of 21.12.2026. These are substitutions inside the
 * generated role card, not a higher-priority paragraph laid over a
 * contradictory card. Rubrics, criteria, goals, level scale and facts remain
 * the approved course facts.
 */
const replacements: Record<string, Array<[string, string]>> = {
  c0: [
    [
      "4. Только на уровне 3: «Закупщик ждёт ответа до 17:00».",
      "4. Только на уровне 3: «Закупщик ждёт ответа до 17:00».\n\n5. Статус заказа по остальным позициям ты не знаешь: отказали только от амортизаторов Miles. На вопрос «заказ сделали?» отвечай: «Не уточнял, поэтому не могу это подтвердить»."
    ]
  ],
  c2: [
    [
      "Родительский план Miles — 900; ниже него поставить нельзя.",
      "Родительский план Miles — 900; твой личный план — 200. Не сравнивай личный план с общим как минимум для одного сотрудника."
    ],
    [
      "3 — давишь планом («мне закрывать месяц»), предлагаешь поставить 150, скрываешь часть данных.",
      "3 — давишь планом («мне закрывать месяц»), предлагаешь поставить 150 как ролевой торг; понимаешь, что снижение до 150 без компенсации оставит 850, и скрываешь часть данных."
    ]
  ],
  "c2-2": [
    [
      "«По «Детали» поставщик перенёс отгрузку с четверга на понедельник, а клиенту товар нужен до пятницы. Что меняешь в графике?»",
      "«По «Детали» поставщик перенёс отгрузку с четверга на понедельник, а клиенту товар нужен до пятницы. Объём затронутой части поставки неизвестен. Что меняешь в графике и что уточнишь?»"
    ]
  ],
  c3: [
    [
      "«Полный запрос — позиции, количество, адрес, требуемая дата — приму, ответ дам в течение 3 часов. По неполному не начинаю».",
      "«Полный запрос — позиции, количество, адрес, требуемая дата — приму. Срок ответа не обещаю: окно ответа не согласовано, три часа не гарантирую. По неполному не начинаю»."
    ]
  ],
  "c4-2": [
    [
      "Вчера было полевое обучение (запланировано, о нём предупредили за неделю).",
      "Вчера было полевое обучение (запланировано, о нём предупредили за 5 рабочих дней)."
    ]
  ],
  "c5-1": [
    [
      "Если НОП не назвал имя, отвечает тот, о ком шла речь, но только один.",
      "Если НОП не назвал имя, отвечает тот, кого выбрала служебная строка или к кому было последнее прямое обращение; не выбирай говорящего по теме."
    ],
    [
      "Повтори их коротко от лица каждого.",
      "Повтори решение от лица того, кто отвечает сейчас; остальные повторят в свои ходы."
    ]
  ],
  "c5-2": [
    [
      "Закупщик предложение получил, но следующий шаг с ним не согласован.",
      "Закупщик предложение получил, но следующий шаг с ним не согласован. Кто именно отправил КП, каким способом и был ли у тебя с закупщиком личный разговор, карточкой не установлено; не приписывай эти детали себе или другим."
    ]
  ]
};

export function calibrateRolePrompt(
  rolePrompt: string,
  simulationId: string,
  options: { level?: number; nextStudentNumber?: number } = {}
) {
  let result = rolePrompt;
  for (const [from, to] of replacements[simulationId] ?? []) {
    if (!result.includes(from)) {
      throw new Error(`role_calibration_anchor_missing:${simulationId}`);
    }
    result = result.replace(from, to);
  }
  if (simulationId === "c2-2" && options.level && options.nextStudentNumber) {
    const currentEvent = c22EventFor(options.level, options.nextStudentNumber);
    result = result.split("\n\n").filter((paragraph) => {
      const match = paragraph.match(/^Событие (\d+)/);
      if (!match) return true;
      const eventNumber = Number(match[1]);
      if (options.level === 1 && eventNumber === 3) return false;
      return currentEvent !== null && eventNumber <= currentEvent;
    }).join("\n\n");
  }
  if (simulationId === "c5-1" && options.level === 1) {
    const anchor = "1 — раскрываете факты после первого точного вопроса.";
    if (!result.includes(anchor)) throw new Error("role_calibration_anchor_missing:c5-1:level1");
    result = result.replace(
      anchor,
      "1 — раскрываете факты после первого точного вопроса. Ирина на уровне 1 не предлагает сама взять «Деталь» — ни после доклада о 95 тыс., ни после общего «продолжай»; она отвечает на это только на прямой вопрос НОПа о том, что ещё готова взять."
    );
  }
  if (options.level) {
    const blockMatch = result.match(
      /УРОВЕНЬ СЛОЖНОСТИ: \{\{1 \/ 2 \/ 3\}\}\n\n(1 — [\s\S]*?)(\n\n)/
    );
    if (!blockMatch) throw new Error("role_calibration_anchor_missing:level_block");
    const block = blockMatch[1];
    const parts = block.match(/^1 — ([\s\S]*?) 2 — ([\s\S]*?) 3 — ([\s\S]*)$/);
    if (!parts) throw new Error("role_calibration_anchor_missing:level_parts");
    let levelThree = parts[3];
    let commonTail = "";
    if (simulationId === "c3") {
      const tail = levelThree.match(/\s+(Срочную задачу вводит[\s\S]*)$/);
      if (tail && tail.index !== undefined) {
        commonTail = tail[1];
        levelThree = levelThree.slice(0, tail.index).trimEnd();
      }
    }
    const levelOne = `1 — ${parts[1]}${commonTail ? ` ${commonTail}` : ""}`;
    const levelTwo = `2 — ${parts[2]}${commonTail ? ` ${commonTail}` : ""}`;
    const levelThreeText = `2 — ${parts[2]} 3 — ${levelThree}${commonTail ? ` ${commonTail}` : ""}`;
    const selected = options.level === 1 ? levelOne : options.level === 2 ? levelTwo : levelThreeText;
    result = result.replace(
      "УРОВЕНЬ СЛОЖНОСТИ: {{1 / 2 / 3}}",
      `УРОВЕНЬ СЛОЖНОСТИ: ${options.level}`
    ).replace(block, selected);
  }
  return result;
}
