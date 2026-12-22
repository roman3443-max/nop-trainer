import { appConfig } from "@/lib/config";
import { isCertified, type CertificationAttempt } from "@/lib/certification";

export type AchievementAttempt = CertificationAttempt & {
  finalScore: number | null;
};

function moduleFor(simulationId: string) {
  if (simulationId === "c0") return "0";
  return simulationId.slice(1).split("-")[0];
}

export function earnedBadgeIds(attempts: AchievementAttempt[]) {
  const graded = attempts.filter((attempt) => attempt.status === "graded");
  const badges = new Set<string>();
  if (graded.length) badges.add("first-dialog");
  if (graded.some((attempt) => attempt.finalScore === 12)) badges.add("clean-12");
  if (isCertified(attempts)) badges.add("certified");

  for (const module of ["0", "1", "2", "3", "4", "5"]) {
    const moduleAttempts = graded.filter((attempt) => moduleFor(attempt.simulationId) === module && attempt.level === 1 && (attempt.finalScore ?? 0) >= 7);
    const simulationIds = new Set(moduleAttempts.map((attempt) => attempt.simulationId));
    const required = module === "4" || module === "5" ? 2 : 1;
    if (simulationIds.size >= required) badges.add(`module-${module}`);
  }

  const recent = [...graded].sort((a, b) => (b.gradedAt?.getTime() ?? 0) - (a.gradedAt?.getTime() ?? 0)).slice(0, 3);
  if (recent.length === 3 && recent.every((attempt) => (attempt.penalty ?? 0) === 0)) badges.add("no-flags");

  const levelThreeUnlocked = new Set(
    graded.filter((attempt) =>
      attempt.level === 2 &&
      (attempt.finalScore ?? 0) >= appConfig.levelUnlockScore &&
      attempt.criticalViolation !== true &&
      attempt.gradingStatus !== "review"
    ).map((attempt) => attempt.simulationId)
  );
  if (levelThreeUnlocked.size >= 4) badges.add("level-3-master");

  const bySimulation = new Map<string, AchievementAttempt[]>();
  for (const attempt of graded) bySimulation.set(attempt.simulationId, [...(bySimulation.get(attempt.simulationId) ?? []), attempt]);
  for (const simulationAttempts of bySimulation.values()) {
    const ordered = [...simulationAttempts].sort((a, b) => (a.gradedAt?.getTime() ?? 0) - (b.gradedAt?.getTime() ?? 0));
    const first = ordered[0]?.finalScore ?? 0;
    if (ordered.some((attempt) => (attempt.finalScore ?? 0) >= first + 4)) badges.add("persistence");
  }
  return badges;
}
