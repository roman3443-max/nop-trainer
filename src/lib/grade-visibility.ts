import type { CheckedGrade } from "@/lib/grading";

export function toPublicGrade(grade: CheckedGrade, options: { level: number; isCertification: boolean }) {
  if (options.level <= 2 && !options.isCertification) {
    return grade;
  }
  const { hiddenFactors: _hiddenFactors, ...publicGrade } = grade;
  return publicGrade;
}
