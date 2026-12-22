import "server-only";

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { trainingStorageDir } from "@/lib/training-db";
import type { TrainingFeedbackFile } from "@/lib/training-feedback";

export function trainingFeedbackPath(attemptId: string) {
  const directory = join(trainingStorageDir(), "feedback");
  mkdirSync(directory, { recursive: true });
  return join(directory, `${attemptId}.json`);
}

export function readTrainingFeedback(attemptId: string): TrainingFeedbackFile | null {
  const path = trainingFeedbackPath(attemptId);
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as TrainingFeedbackFile;
  } catch {
    return null;
  }
}

export function writeTrainingFeedback(attemptId: string, value: TrainingFeedbackFile) {
  const path = trainingFeedbackPath(attemptId);
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, JSON.stringify(value, null, 2) + "\n", "utf8");
  renameSync(temporary, path);
}
