import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { utcWindowStart } from "@/lib/rate-window";

export { utcWindowStart } from "@/lib/rate-window";

export async function takeRateLimit(input: { scope: string; key: string; window: "day" | "hour"; limit: number }) {
  const windowAt = utcWindowStart(input.window);
  const rows = await prisma.$queryRaw<Array<{ count: number }>>(Prisma.sql`
    INSERT INTO "RateCounter" ("id", "scope", "key", "windowAt", "count", "createdAt", "updatedAt")
    VALUES (concat('rl_', md5(random()::text || clock_timestamp()::text)), ${input.scope}, ${input.key}, ${windowAt}, 1, NOW(), NOW())
    ON CONFLICT ("scope", "key", "windowAt") DO UPDATE
      SET "count" = "RateCounter"."count" + 1, "updatedAt" = NOW()
      WHERE "RateCounter"."count" < ${input.limit}
    RETURNING "count"
  `);
  return rows.length > 0;
}

export function getDailyTokenBudget() {
  const parsed = Number.parseInt(process.env.DAILY_TOKEN_BUDGET ?? "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export async function hasDailyTokenBudget() {
  const budget = getDailyTokenBudget();
  if (budget === null) return true;
  const usage = await prisma.llmCall.aggregate({
    where: { createdAt: { gte: utcWindowStart("day") } },
    _sum: { totalTokens: true }
  });
  return (usage._sum.totalTokens ?? 0) < budget;
}
