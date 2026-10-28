import { appConfig } from "@/lib/config";

export type AttemptProgress = {
  simulationId: string;
  level: number;
  finalScore: number | null;
  status: string;
};

export type LevelState = {
  level: number;
  unlocked: boolean;
  bestScore: number | null;
  lockReason: string | null;
};

export function bestScoreForLevel(attempts: AttemptProgress[], simulationId: string, level: number) {
  return attempts
    .filter((attempt) => attempt.simulationId === simulationId && attempt.level === level && attempt.status === "graded")
    .reduce((best, attempt) => Math.max(best, attempt.finalScore ?? -1), -1);
}

export function canStartLevel(attempts: AttemptProgress[], simulationId: string, level: number) {
  if (level === 1) {
    return true;
  }
  if (level !== 2 && level !== 3) {
    return false;
  }
  return bestScoreForLevel(attempts, simulationId, level - 1) >= appConfig.levelUnlockScore;
}

export function levelLockReason(level: number) {
  if (level === 2) {
    return "Наберите 10+ на уровне 1, чтобы открыть уровень 2.";
  }
  if (level === 3) {
    return "Наберите 10+ на уровне 2, чтобы открыть уровень 3.";
  }
  return "Такого уровня нет.";
}

export function getLevelStates(attempts: AttemptProgress[], simulationId: string): LevelState[] {
  return [1, 2, 3].map((level) => {
    const score = bestScoreForLevel(attempts, simulationId, level);
    const unlocked = canStartLevel(attempts, simulationId, level);
    return {
      level,
      unlocked,
      bestScore: score >= 0 ? score : null,
      lockReason: unlocked ? null : levelLockReason(level)
    };
  });
}
