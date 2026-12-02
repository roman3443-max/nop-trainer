import { Prisma, PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function argValue(name, fallback = undefined) {
  const index = process.argv.indexOf(name);
  if (index === -1) {
    return fallback;
  }
  return process.argv[index + 1] ?? fallback;
}

function parseStart(value) {
  if (!value) {
    return null;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Некорректная дата --from: ${value}`);
  }
  return date;
}

function parseEnd(value) {
  if (!value) {
    return null;
  }
  const date = new Date(`${value}T23:59:59.999Z`);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Некорректная дата --to: ${value}`);
  }
  return date;
}

function startOfPeriod(period, now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (period === "week") {
    const weekday = start.getUTCDay();
    const offset = (weekday + 6) % 7;
    start.setUTCDate(start.getUTCDate() - offset);
  }
  if (period === "month") {
    start.setUTCDate(1);
  }
  return start;
}

function formatDate(date) {
  return date.toISOString().slice(0, 10);
}

function pad(value, width) {
  return String(value).padEnd(width, " ");
}

function printUsage() {
  console.log(`Usage: npm run costs -- [--period day|week|month] [--from YYYY-MM-DD] [--to YYYY-MM-DD] [--user NAME] [--model MODEL] [--json]`);
}

const period = argValue("--period", "month");
if (!["day", "week", "month"].includes(period)) {
  console.error(`Неизвестный период: ${period}`);
  printUsage();
  process.exit(1);
}

const from = parseStart(argValue("--from")) ?? startOfPeriod(period);
const to = parseEnd(argValue("--to")) ?? new Date();
if (from > to) {
  console.error("--from не может быть позже --to");
  process.exit(1);
}

const user = argValue("--user");
const model = argValue("--model");
const asJson = process.argv.includes("--json");

const userFilter = user
  ? Prisma.sql`AND (
      s."displayName" ILIKE ${`%${user}%`}
      OR s."normalizedName" ILIKE ${`%${user.toLocaleLowerCase("ru-RU")}%`}
      OR s."id" = ${user}
    )`
  : Prisma.empty;

const modelFilter = model
  ? Prisma.sql`AND lc."model" ILIKE ${`%${model}%`}`
  : Prisma.empty;

const format = period === "month" ? "YYYY-MM" : "YYYY-MM-DD";

try {
  const rows = await prisma.$queryRaw(Prisma.sql`
    SELECT
      to_char(date_trunc(${period}, lc."createdAt"), ${format}) AS period,
      COALESCE(s."displayName", '—') AS student,
      COALESCE(lc."provider", '—') AS provider,
      lc."model" AS model,
      COUNT(*)::int AS calls,
      COALESCE(SUM(lc."promptTokens"), 0)::bigint AS input_tokens,
      COALESCE(SUM(lc."outputTokens"), 0)::bigint AS output_tokens,
      COALESCE(SUM(lc."costMicroUsd"), 0)::bigint AS cost_micro_usd,
      COALESCE(SUM(lc."costRubMicro"), 0)::bigint AS cost_micro_rub
    FROM "LlmCall" lc
    LEFT JOIN "Attempt" a ON a.id = lc."attemptId"
    LEFT JOIN "Student" s ON s.id = a."studentId"
    WHERE lc."createdAt" >= ${from}
      AND lc."createdAt" <= ${to}
      ${userFilter}
      ${modelFilter}
    GROUP BY 1, 2, 3, 4
    ORDER BY 1 DESC, 2 ASC, 3 ASC, 4 ASC
  `);

  const normalized = rows.map((row) => ({
    period: row.period,
    student: row.student,
    provider: row.provider,
    model: row.model,
    calls: Number(row.calls),
    inputTokens: Number(row.input_tokens),
    outputTokens: Number(row.output_tokens),
    costUsd: Number(row.cost_micro_usd) / 1_000_000,
    costRub: Number(row.cost_micro_rub) / 1_000_000
  }));

  if (asJson) {
    console.log(
      JSON.stringify(
        {
          period,
          from: from.toISOString(),
          to: to.toISOString(),
          timezone: "UTC",
          rows: normalized
        },
        null,
        2
      )
    );
  } else {
    console.log(`Расходы на LLM, разрез: ${period} (UTC)`);
    console.log(`Период: ${formatDate(from)} — ${formatDate(to)}${user ? `, пользователь: ${user}` : ""}${model ? `, модель: ${model}` : ""}`);
    console.log("");

    if (!normalized.length) {
      console.log("За период нет вызовов LLM.");
    } else {
      const headers = ["Период", "Пользователь", "Провайдер", "Модель", "Вызовов", "Вход", "Выход", "USD", "RUB"];
      const widths = headers.map((header, index) => {
        const values = normalized.map((row) => {
          const valuesByColumn = [
            row.period,
            row.student,
            row.provider,
            row.model,
            row.calls,
            row.inputTokens,
            row.outputTokens,
            `$${row.costUsd.toFixed(4)}`,
            `${row.costRub.toFixed(2)} ₽`
          ];
          return String(valuesByColumn[index]);
        });
        return Math.max(header.length, ...values.map((value) => value.length));
      });

      console.log(headers.map((header, index) => pad(header, widths[index])).join("  "));
      console.log(widths.map((width) => "-".repeat(width)).join("  "));
      for (const row of normalized) {
        const values = [
          row.period,
          row.student,
          row.provider,
          row.model,
          row.calls,
          row.inputTokens,
          row.outputTokens,
          `$${row.costUsd.toFixed(4)}`,
          `${row.costRub.toFixed(2)} ₽`
        ];
        console.log(values.map((value, index) => pad(value, widths[index])).join("  "));
      }

      const totalCalls = normalized.reduce((sum, row) => sum + row.calls, 0);
      const totalInput = normalized.reduce((sum, row) => sum + row.inputTokens, 0);
      const totalOutput = normalized.reduce((sum, row) => sum + row.outputTokens, 0);
      const totalCostUsd = normalized.reduce((sum, row) => sum + row.costUsd, 0);
      const totalCostRub = normalized.reduce((sum, row) => sum + row.costRub, 0);
      console.log("");
      console.log(
        `ИТОГО: ${totalCalls} вызовов, ${totalInput} входных, ${totalOutput} выходных токенов, $${totalCostUsd.toFixed(4)} / ${totalCostRub.toFixed(2)} ₽`
      );
    }
  }
} catch (error) {
  console.error(`Не удалось посчитать расходы: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
