export const PROGRESS_RULES_VERSION = 2;

export type KeyActionScore = { criterionId: string; verifiedScore: number };

export type KeyActionDefinition = {
  criterionId: string;
  label: string;
  missingText: string;
};

// Один источник истины: ключевой критерий и текст объяснения для каждого сценария.
export const keyActions: Record<string, KeyActionDefinition> = {
  c0: { criterionId: "c6", label: "согласовать проверку результата", missingText: "Не согласована проверка результата" },
  c1: { criterionId: "c6", label: "сформулировать вывод и следующую проверку", missingText: "Не сформулирована следующая проверка" },
  c2: { criterionId: "c6", label: "обоснованно принять или вернуть план", missingText: "План не принят и не возвращён по критериям" },
  "c2-2": { criterionId: "c4", label: "пересобрать график после сбоя", missingText: "Сверка не заменяет перепланирование" },
  c3: { criterionId: "c3", label: "делегировать с границами и проверить понимание", missingText: "Не делегированы границы самостоятельности" },
  "c4-1": { criterionId: "c4", label: "отработать навык с обратной связью", missingText: "Не было отработки навыка" },
  "c4-2": { criterionId: "c6", label: "согласовать обязательства и сроки", missingText: "Не согласованы взаимные обязательства и сроки" },
  "c5-1": { criterionId: "c6", label: "зафиксировать решения по всем трём", missingText: "Не зафиксированы решения по всем трём" },
  "c5-2": { criterionId: "c4", label: "вывести обоснованный прогноз", missingText: "Прогноз не обоснован по суммам" }
};

export function keyActionDefinition(simulationId: string) {
  return keyActions[simulationId] ?? null;
}

export function hasKeyAction(simulationId: string, scores: KeyActionScore[] | undefined | null) {
  const definition = keyActionDefinition(simulationId);
  if (!definition) {
    return false;
  }
  return Boolean(scores?.some((score) => score.criterionId === definition.criterionId && score.verifiedScore === 2));
}

export function keyActionMissingText(simulationId: string) {
  return keyActionDefinition(simulationId)?.missingText ?? "Не выполнено ключевое действие сценария";
}

export function keyActionDoneForAttempt(input: {
  simulationId: string;
  rulesVersion?: number | null;
  publicJson?: unknown;
}) {
  const publicJson = input.publicJson as { scores?: KeyActionScore[] } | null | undefined;
  // Исторические попытки восстанавливаем из сохранённых проверенных результатов.
  // Если данных нет — не придумываем 2/2: уровень остаётся закрытым до подтверждения.
  if (!Array.isArray(publicJson?.scores)) {
    return undefined;
  }
  return hasKeyAction(input.simulationId, publicJson.scores);
}
