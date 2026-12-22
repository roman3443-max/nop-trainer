import "server-only";

import { prisma } from "@/lib/db";

const forbiddenDatabases = new Set(["nop_trainer", "nop_trainer_test"]);

export function trainingModeEnabled() {
  return process.env.TRAINING_MODE === "1";
}

export function trainingStorageDir() {
  const configured = process.env.TRAINING_STORAGE_DIR?.trim();
  if (!configured) {
    throw new Error("training_storage_not_configured");
  }
  return configured;
}

/**
 * Training is a separate process and a separate database. This guard is
 * intentionally evaluated at delivery time, too, so a misconfigured process
 * cannot use the official database even if it was started with the wrong env.
 */
export async function assertTrainingDatabase() {
  if (!trainingModeEnabled()) {
    throw new Error("training_disabled");
  }
  if (process.env.TRAINING_LLM_MODE !== "mock" && process.env.TRAINING_LLM_MODE !== "live") {
    throw new Error("training_mode_invalid");
  }
  if (process.env.TRAINING_LLM_MODE === "live" && process.env.TRAINING_LIVE_APPROVED !== "1") {
    throw new Error("training_live_not_approved");
  }
  if (process.env.TRAINING_LLM_MODE === "live" && process.env.LLM_PROVIDER !== "chat") {
    throw new Error("training_live_requires_routerai");
  }
  if (process.env.TRAINING_LLM_MODE === "mock") {
    const url = new URL(process.env.CHAT_BASE_URL || "");
    if (process.env.LLM_PROVIDER !== "chat" || !["localhost","127.0.0.1"].includes(url.hostname)) throw new Error("training_mock_not_local");
  }
  const expected = process.env.TRAINING_DB_NAME?.trim();
  if (!expected || !expected.endsWith("_test") || forbiddenDatabases.has(expected)) {
    throw new Error("training_database_not_allowed");
  }
  const rawUrl = process.env.DATABASE_URL?.trim();
  if (!rawUrl) {
    throw new Error("training_database_url_missing");
  }
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error("training_database_url_invalid");
  }
  const actualDatabase = url.pathname.replace(/^\//, "");
  if (url.port === "5433" || actualDatabase !== expected || !/^(?:localhost|127\.0\.0\.1)$/.test(url.hostname)) {
    throw new Error("training_database_not_allowed");
  }
  trainingStorageDir();
  const rows = await prisma.$queryRaw<Array<{ name: string }>>`SELECT current_database() AS name`;
  if (rows[0]?.name !== expected) {
    throw new Error("training_database_mismatch");
  }
  return { database: expected };
}

// Only isolated mock regression runs may explicitly request the full matrix.
export function pilotOnly() {
  return trainingModeEnabled() && !(process.env.TRAINING_LLM_MODE === "mock" && process.env.NOP_MOCK_MATRIX === "1");
}
