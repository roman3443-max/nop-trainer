import { appConfig } from "@/lib/config";

export type CertificationAttempt = {
  simulationId: string;
  level: number;
  status: string;
  rawScore: number | null;
  penalty: number | null;
  gradedAt: Date | null;
  startedAt?: Date | null;
  finishedAt?: Date | null;
  studentMessageCount?: number;
  criticalViolation?: boolean;
  gradingStatus?: "verified" | "review" | string;
};

export function isCertificationSimulation(simulationId: string) {
  return appConfig.certificationSlots.some((slot) => slot.includes(simulationId as never));
}

export function isCertificationPass(attempt: CertificationAttempt) {
  return attempt.status === "graded" &&
    attempt.level === 3 &&
    (attempt.rawScore ?? 0) >= appConfig.passingScoreBeforeFlags &&
    (attempt.penalty ?? 0) === 0 &&
    (attempt.gradingStatus === undefined || attempt.gradingStatus === "verified") &&
    attempt.criticalViolation !== true;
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
  if (!isCertificationSimulation(simulationId)) {
    return null;
  }
  const failed = attempts
    .filter((attempt) => {
      if (attempt.simulationId !== simulationId || attempt.level !== 3 || isCertificationPass(attempt)) {
        return false;
      }
      if (attempt.status === "graded") {
        return Boolean(attempt.gradedAt);
      }
      const closedWithoutGrade = attempt.status === "finished" || attempt.status === "grading_failed" || attempt.status === "abandoned";
      return closedWithoutGrade && (attempt.studentMessageCount ?? 0) >= appConfig.minStudentMessagesForGrading;
    })
    .map((attempt) => ({
      attempt,
      at: attempt.gradedAt ?? attempt.finishedAt ?? attempt.startedAt ?? null
    }))
    .filter((item): item is { attempt: CertificationAttempt; at: Date } => Boolean(item.at))
    .sort((a, b) => b.at.getTime() - a.at.getTime())[0];

  if (!failed) return null;
  const until = new Date(failed.at);
  until.setUTCDate(until.getUTCDate() + appConfig.certificationCooldownDays);
  return until > now ? until : null;
}
