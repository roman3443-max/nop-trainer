import { appConfig } from "@/lib/config";

export type CertificationAttempt = {
  simulationId: string;
  level: number;
  status: string;
  rawScore: number | null;
  penalty: number | null;
  gradedAt: Date | null;
};

export function isCertificationSimulation(simulationId: string) {
  return appConfig.certificationSlots.some((slot) => slot.includes(simulationId as never));
}

export function isCertificationPass(attempt: CertificationAttempt) {
  return attempt.status === "graded" && attempt.level === 3 && (attempt.rawScore ?? 0) >= appConfig.passingScoreBeforeFlags && (attempt.penalty ?? 0) === 0;
}

export function certificationSlots(attempts: CertificationAttempt[]) {
  return appConfig.certificationSlots.map((simulationIds) => {
    const qualifying = attempts
      .filter((attempt) => simulationIds.includes(attempt.simulationId as never) && isCertificationPass(attempt))
      .sort((a, b) => (b.rawScore ?? 0) - (a.rawScore ?? 0))[0];
    return { simulationIds, attempt: qualifying ?? null, complete: Boolean(qualifying) };
  });
}

export function isCertified(attempts: CertificationAttempt[]) {
  return certificationSlots(attempts).every((slot) => slot.complete);
}

export function certificationCooldownUntil(attempts: CertificationAttempt[], simulationId: string, now = new Date()) {
  const failed = attempts
    .filter((attempt) => attempt.simulationId === simulationId && attempt.level === 3 && attempt.status === "graded" && !isCertificationPass(attempt) && attempt.gradedAt)
    .sort((a, b) => (b.gradedAt?.getTime() ?? 0) - (a.gradedAt?.getTime() ?? 0))[0];
  if (!failed?.gradedAt) return null;
  const until = new Date(failed.gradedAt);
  until.setUTCDate(until.getUTCDate() + appConfig.certificationCooldownDays);
  return until > now ? until : null;
}
