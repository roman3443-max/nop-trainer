import { appConfig } from "@/lib/config";

export type C51GradingStatus = "verified" | "review";

export type C51Decision = {
  passed: boolean;
  nextLevel: number | null;
  gradingStatus: C51GradingStatus;
  criticalViolation: boolean;
  blockingReason: string | null;
};

export function c51Decision(input: {
  finalScore: number;
  keyActionScore: number | undefined;
  criticalViolation: boolean;
  gradingStatus: C51GradingStatus;
  level: number;
}): C51Decision {
  const thresholdMissing = input.finalScore < appConfig.levelUnlockScore;
  const keyMissing = input.keyActionScore !== 2;
  const passed = !thresholdMissing && !keyMissing && !input.criticalViolation && input.gradingStatus === "verified";
  const blockingReason = passed
    ? null
    : input.criticalViolation
      ? "Подтверждено критическое нарушение: публичное унижение сотрудника. Прохождение заблокировано независимо от суммы баллов."
      : input.gradingStatus === "review"
        ? "Разбор не подтверждён: часть наблюдаемых действий имеет статус uncertain или обнаружено противоречие по критическому нарушению. Автоматический допуск закрыт; доступен повтор уровня."
        : thresholdMissing
          ? "Не достигнут порог 10 из 12 баллов."
          : keyMissing
            ? "Не подтверждено ключевое действие C6: 2 из 2."
            : null;
  return {
    passed,
    nextLevel: passed && input.level < 3 ? input.level + 1 : null,
    gradingStatus: input.gradingStatus,
    criticalViolation: input.criticalViolation,
    blockingReason
  };
}

export function c51MetaFromPublicJson(publicJson: unknown) {
  const value = publicJson as {
    criticalViolation?: boolean | { confirmed?: boolean };
    gradingStatus?: string;
    c51?: { version?: string; criticalViolation?: { confirmed?: boolean }; gradingStatus?: string };
  } | null | undefined;
  const critical =
    value?.c51?.criticalViolation?.confirmed === true ||
    value?.criticalViolation === true ||
    (typeof value?.criticalViolation === "object" && value?.criticalViolation?.confirmed === true);
  const hasC51Record = Boolean(value?.c51 && typeof value.c51 === "object");
  const hasNewFields = hasC51Record || value?.gradingStatus !== undefined || value?.criticalViolation !== undefined;
  if (!hasNewFields) {
    // Historical 4.4.1 and earlier records had no C5.1 grading status at all.
    return { criticalViolation: critical, gradingStatus: undefined };
  }
  // A 4.4.2+ record must carry an explicit version and an explicit verified
  // status. A damaged/missing status must never become "undefined" and thereby
  // fall through to the old permissive default.
  const versioned = typeof value?.c51?.version === "string" && value.c51.version.length > 0;
  const status = value?.c51?.gradingStatus ?? value?.gradingStatus;
  const verified = versioned && status === "verified";
  return {
    criticalViolation: critical,
    gradingStatus: verified ? "verified" as const : "review" as const
  };
}
