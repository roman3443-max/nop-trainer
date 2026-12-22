import { PrismaClient } from "@prisma/client";

const expected = process.env.TRAINING_DB_NAME?.trim();
const raw = process.env.DATABASE_URL?.trim();
if (process.env.TRAINING_MODE !== "1" || !expected || !raw) {
  console.error("Refusing: TRAINING_MODE=1, TRAINING_DB_NAME and DATABASE_URL are required.");
  process.exit(1);
}
if (!expected.endsWith("_test") || expected === "nop_trainer" || expected === "nop_trainer_test") {
  console.error(`Refusing training database name: ${expected}`);
  process.exit(1);
}
let url;
try { url = new URL(raw); } catch { console.error("DATABASE_URL is invalid."); process.exit(1); }
if (url.port === "5433" || url.pathname.replace(/^\//, "") !== expected || !/^(localhost|127\.0\.0\.1)$/.test(url.hostname)) {
  console.error("Refusing: training must use its own local *_test database on port 5434.");
  process.exit(1);
}
const prisma = new PrismaClient();
try {
  const rows = await prisma.$queryRaw`SELECT current_database() AS name`;
  const actual = rows[0]?.name;
  if (actual !== expected) throw new Error(`current_database=${actual}; expected=${expected}`);
  console.log(JSON.stringify({ ok: true, database: actual, mode: "training" }));
} catch (error) {
  console.error(error instanceof Error ? error.message : "training database check failed");
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
