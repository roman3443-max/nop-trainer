import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function csvCell(value) {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@]/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}

function formatDate(value) {
  return value ? value.toISOString() : "";
}

function confirmedFlagCount(publicJson) {
  if (!publicJson || typeof publicJson !== "object" || !Array.isArray(publicJson.redFlags)) {
    return "";
  }
  return publicJson.redFlags.filter((flag) => flag && typeof flag === "object" && flag.confirmed).length;
}

function isPassed(attempt, flagCount) {
  if (attempt.status !== "graded" || !attempt.isCertification || attempt.level !== 3) {
    return "";
  }
  if (attempt.rawScore === null || attempt.finalScore === null || flagCount === "") {
    return "";
  }
  return attempt.rawScore >= 9 && Number(flagCount) === 0 ? "да" : "нет";
}

const outArgIndex = process.argv.indexOf("--out");
const outPath = outArgIndex === -1 ? null : process.argv[outArgIndex + 1];

try {
  const attempts = await prisma.attempt.findMany({
    include: {
      student: { select: { displayName: true, group: true } },
      grade: { select: { publicJson: true } },
      _count: { select: { messages: true } }
    },
    orderBy: [{ startedAt: "asc" }, { id: "asc" }]
  });

  const rows = [
    [
      "student",
      "group",
      "simulation",
      "level",
      "isCertification",
      "status",
      "startedAt",
      "finishedAt",
      "gradedAt",
      "rawScore",
      "confirmedFlags",
      "penalty",
      "finalScore",
      "passed",
      "messages"
    ],
    ...attempts.map((attempt) => {
      const flags = confirmedFlagCount(attempt.grade?.publicJson);
      return [
        attempt.student.displayName,
        attempt.student.group,
        attempt.sourceSimulationId,
        attempt.level,
        attempt.isCertification ? "да" : "нет",
        attempt.status,
        formatDate(attempt.startedAt),
        formatDate(attempt.finishedAt),
        formatDate(attempt.gradedAt),
        attempt.rawScore ?? "",
        flags,
        attempt.penalty ?? "",
        attempt.finalScore ?? "",
        isPassed(attempt, flags),
        attempt._count.messages
      ];
    })
  ];

  const csv = `${rows.map((row) => row.map(csvCell).join(",")).join("\n")}\n`;
  if (outPath) {
    const absolute = resolve(process.cwd(), outPath);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, csv, "utf8");
    console.log(`CSV exported: ${absolute}`);
  } else {
    process.stdout.write(csv);
  }
} finally {
  await prisma.$disconnect();
}
