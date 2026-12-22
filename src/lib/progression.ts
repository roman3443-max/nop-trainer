import { appConfig } from "@/lib/config";
import { keyActionDefinition, keyActionMissingText } from "@/lib/key-action";

export type AttemptProgress = {
  simulationId: string;
  level: number;
  finalScore: number | null;
  status: string;
  keyActionDone?: boolean;
  criticalViolation?: boolean;
  gradingStatus?: "verified" | "review" | string;
};

export type LevelState = {
  level: number;
  unlocked: boolean;
  bestScore: number | null;
  scoreMissing?: boolean;
  keyActionMissing?: boolean;
  sameAttemptMissing?: boolean;
  criticalViolation?: boolean;
  reviewRequired?: boolean;
  lockReason: string | null;
};

type LockReasonFlags = {
  scoreMissing?: boolean;
  keyActionMissing?: boolean;
  sameAttemptMissing?: boolean;
  criticalViolation?: boolean;
  reviewRequired?: boolean;
};

export function bestScoreForLevel(attempts: AttemptProgress[], simulationId: string, level: number) {
  return attempts
    .filter((attempt) => attempt.simulationId === simulationId && attempt.level === level && attempt.status === "graded")
    .reduce((best, attempt) => Math.max(best, attempt.finalScore ?? -1), -1);
}

export function passingAttempt(attempts: AttemptProgress[], simulationId: string, level: number) {
  return attempts.some(
    (attempt) =>
      attempt.simulationId === simulationId &&
      attempt.level === level &&
      attempt.status === "graded" &&
      (attempt.finalScore ?? 0) >= appConfig.levelUnlockScore &&
      attempt.keyActionDone === true &&
      (attempt.gradingStatus === undefined || attempt.gradingStatus === "verified") &&
      attempt.criticalViolation !== true
  );
}

export function canStartLevel(attempts: AttemptProgress[], simulationId: string, level: number) {
  if (level === 1) {
    return true;
  }
  if (level !== 2 && level !== 3) {
    return false;
  }
  // Оба условия должны быть выполнены в одной и той же завершённой попытке.
  return passingAttempt(attempts, simulationId, level - 1);
}

export function levelLockReason(level: number, simulationId?: string, flags: LockReasonFlags = {}) {
  if (level !== 2 && level !== 3) {
    return "Такого уровня нет.";
  }
  if (flags.criticalViolation) {
    return "Подтверждено критическое нарушение: публичное унижение сотрудника. Прохождение заблокировано независимо от суммы баллов.";
  }
  if (flags.reviewRequired) {
    return "Разбор не подтверждён: часть наблюдаемых действий имеет статус uncertain или обнаружено противоречие по критическому нарушению. Автоматический допуск закрыт; доступен повтор уровня.";
  }
  if (flags.sameAttemptMissing) {
    return `Для перехода нужны минимум 10 из 12 баллов и 2 из 2 за ключевое действие на предыдущем уровне (уровне ${level - 1}). Оба условия должны быть выполнены в одной завершённой попытке.`;
  }
  if (flags.scoreMissing && flags.keyActionMissing) {
    return `Для перехода нужны минимум 10 из 12 баллов и 2 из 2 за ключевое действие на предыдущем уровне (уровне ${level - 1}).`;
  }
  if (flags.scoreMissing) {
    return `Наберите минимум 10 из 12 баллов на предыдущем уровне (уровне ${level - 1}).`;
  }
  if (flags.keyActionMissing) {
    const definition = simulationId ? keyActionDefinition(simulationId) : null;
    const label = definition ? ` Ключевое действие: ${definition.label}.` : "";
    return `Получите 2 из 2 за ключевое действие на предыдущем уровне (уровне ${level - 1}).${label} ${keyActionMissingText(simulationId ?? "")}.`;
  }
  return `Для перехода нужны минимум 10 из 12 баллов и 2 из 2 за ключевое действие на предыдущем уровне (уровне ${level - 1}).`;
}

function gradedLevelAttempts(attempts: AttemptProgress[], simulationId: string, level: number) {
  return attempts.filter((attempt) => attempt.simulationId === simulationId && attempt.level === level && attempt.status === "graded");
}

export function getLevelStates(attempts: AttemptProgress[], simulationId: string): LevelState[] {
  return [1, 2, 3].map((level) => {
    const score = bestScoreForLevel(attempts, simulationId, level);
    const unlocked = canStartLevel(attempts, simulationId, level);
    const previous = level > 1 ? gradedLevelAttempts(attempts, simulationId, level - 1) : [];
    const hasScore = previous.some((attempt) => (attempt.finalScore ?? 0) >= appConfig.levelUnlockScore);
    const hasKeyAction = previous.some((attempt) => attempt.keyActionDone === true);
    const criticalViolation = !unlocked && previous.some((attempt) => attempt.criticalViolation === true && (attempt.finalScore ?? 0) >= appConfig.levelUnlockScore && attempt.keyActionDone === true);
    const reviewRequired = !unlocked && !criticalViolation && previous.some((attempt) => attempt.gradingStatus === "review" && (attempt.finalScore ?? 0) >= appConfig.levelUnlockScore && attempt.keyActionDone === true);
    const sameAttemptMissing = !unlocked && hasScore && hasKeyAction && !criticalViolation && !reviewRequired;
    const scoreMissing = !unlocked && !hasScore;
    const keyActionMissing = !unlocked && !hasKeyAction;
    const flags: LockReasonFlags = level > 1 ? { scoreMissing, keyActionMissing, sameAttemptMissing, criticalViolation, reviewRequired } : {};
    return {
      level,
      unlocked,
      bestScore: score >= 0 ? score : null,
      scoreMissing,
      keyActionMissing,
      sameAttemptMissing,
      ...(criticalViolation ? { criticalViolation: true } : {}),
      ...(reviewRequired ? { reviewRequired: true } : {}),
      lockReason: unlocked ? null : levelLockReason(level, simulationId, flags)
    };
  });
}
