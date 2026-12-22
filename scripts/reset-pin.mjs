import { randomInt } from "node:crypto";
import bcrypt from "bcryptjs";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

function normalizeStudentName(value) {
  return value
    .toLocaleLowerCase("ru-RU")
    .replace(/ё/g, "е")
    .replace(/\s+/g, " ")
    .trim();
}

function usage() {
  console.error('Usage: npm run reset-pin -- "<имя или ник>" <группа> [новый PIN]');
}

const [, , rawName, group, providedPin] = process.argv;
if (!rawName || !group) {
  usage();
  process.exit(1);
}

const pin = providedPin || String(randomInt(0, 10_000)).padStart(4, "0");
if (!/^\d{4}$/.test(pin)) {
  console.error("PIN должен состоять из 4 цифр.");
  process.exit(1);
}

try {
  const student = await prisma.student.findUnique({
    where: {
      normalizedName_group: {
        normalizedName: normalizeStudentName(rawName),
        group
      }
    },
    select: { id: true, displayName: true, group: true }
  });

  if (!student) {
    console.error("Ученик не найден.");
    process.exit(1);
  }

  await prisma.student.update({
    where: { id: student.id },
    data: { pinHash: await bcrypt.hash(pin, 12) }
  });
  await prisma.session.deleteMany({ where: { studentId: student.id } });

  console.log(`PIN сброшен: ${student.displayName} (${student.group})`);
  console.log(`Новый PIN: ${pin}`);
  console.log("Активные сессии ученика удалены.");
} finally {
  await prisma.$disconnect();
}
