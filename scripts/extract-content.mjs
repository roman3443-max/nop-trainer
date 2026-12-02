import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const sourcePath = join(root, "docs", "trainer_nop.md");
const source = readFileSync(sourcePath, "utf8").replace(/\r\n/g, "\n");
const anchorsPath = join(root, "content", "criterion-anchors.json");
const criterionAnchors = existsSync(anchorsPath) ? JSON.parse(readFileSync(anchorsPath, "utf8")) : {};

const simulationIds = ["С0", "С1", "С2", "С2.2", "С3", "С4.1", "С4.2", "С5.1", "С5.2"];
const fileIds = {
  "С0": "c0",
  "С1": "c1",
  "С2": "c2",
  "С2.2": "c2-2",
  "С3": "c3",
  "С4.1": "c4-1",
  "С4.2": "c4-2",
  "С5.1": "c5-1",
  "С5.2": "c5-2"
};
const speakers = {
  "С0": ["Артём Гусев"],
  "С1": ["Денис Орлов"],
  "С2": ["Артём Гусев"],
  "С2.2": ["Артём Гусев"],
  "С3": ["Ольга Белова", "Наталья Ермакова"],
  "С4.1": ["Денис Орлов"],
  "С4.2": ["Максим Ким"],
  "С5.1": ["Денис Орлов", "Артём Гусев", "Ирина Соколова"],
  "С5.2": ["Денис Орлов"]
};

function mustMatch(text, pattern, label) {
  const match = text.match(pattern);
  if (!match) {
    throw new Error(`Could not extract ${label}`);
  }
  return match;
}

function between(text, start, end, label) {
  const from = text.indexOf(start);
  if (from === -1) {
    throw new Error(`Could not find start for ${label}`);
  }
  const startOffset = from + start.length;
  const to = text.indexOf(end, startOffset);
  if (to === -1) {
    throw new Error(`Could not find end for ${label}`);
  }
  return text.slice(startOffset, to).trim();
}

function headingFor(id) {
  return new RegExp(`^### ${id.replace(".", "\\.")}\\.?(.*)$`, "m");
}

function simulationSection(id) {
  const match = mustMatch(source, headingFor(id), `heading ${id}`);
  const start = match.index;
  const nextId = simulationIds[simulationIds.indexOf(id) + 1];
  const end = nextId ? mustMatch(source, headingFor(nextId), `heading ${nextId}`).index : source.indexOf("\n## 3. Универсальный бот-разборщик");
  return source.slice(start, end).trim();
}

function parseCriteria(section, simulationId) {
  const block = mustMatch(
    section,
    /\*\*Критерии оценки \(0–2(?: каждый)?\)\.\*\*\n\n([\s\S]*?)\n\n\*\*Красные флаги/,
    "criteria"
  )[1].trim();
  return block
    .split("\n")
    .filter((line) => /^\d+\.\s/.test(line.trim()))
    .map((line, index) => {
      const raw = line.trim();
      const body = raw.replace(/^\d+\.\s*/, "");
      const rich = body.match(/^\*\*(.*?)\*\*:?\s*(.*)$/);
      const title = rich ? rich[1].trim() : body.split(":")[0].trim();
      const description = rich ? rich[2].trim() : body.trim();
      const id = `c${index + 1}`;
      const anchors = criterionAnchors[simulationId]?.[id];
      return {
        id,
        title,
        text: body,
        score0: "0 — не сделано или сделано вредно.",
        score1: "1 — частично, общими словами или поздно.",
        score2: description ? `2 — ${description}` : "2 — сделано явно, конкретно и вовремя.",
        ...(Array.isArray(anchors) && anchors.length ? { score2Anchors: anchors } : {})
      };
    });
}

function parseRedFlags(section, simulationId) {
  const text = mustMatch(section, /\*\*Красные флаги \(−2\):\*\*\s*(.*?)\n\n\*\*Промпт/s, "red flags")[1].trim();
  return text
    .split(";")
    .map((item) => item.trim().replace(/\.$/, ""))
    .filter(Boolean)
    .map((text, index) => {
      const id = `f${index + 1}`;
      const anchors = criterionAnchors[simulationId]?.flags?.[id];
      return {
        id,
        text,
        ...(Array.isArray(anchors) && anchors.length ? { anchors } : {})
      };
    });
}

function parseRolePrompt(section) {
  return mustMatch(section, /\*\*Промпт для бота-роли\*\*\n\n([\s\S]*?)\n\nПервая реплика:/, "role prompt")[1].trim();
}

function parseFirstLine(section) {
  return mustMatch(section, /Первая реплика:\s*([\s\S]*?)$/, "first line")[1].trim();
}

function parseGoal(section) {
  return mustMatch(section, /\*\*Цель\.\*\*\s*([\s\S]*?)\n\n\*\*Вводные для участника\./, "goal")[1].trim();
}

function parseBriefing(section, teamTable) {
  const intro = mustMatch(section, /\*\*Вводные для участника\.\*\*\s*([\s\S]*?)\n\n\*\*Персонаж(?:и)? и скрытые факторы\./, "briefing")[1].trim();
  return `${intro}\n\n**Команда**\n\n${teamTable}`;
}

function parseLessons(section) {
  return mustMatch(section, /\*\*Уроки:\*\*\s*(.*?)\n\n\*\*Цель\./s, "lessons")[1].trim();
}

function parseTitle(id, section) {
  const heading = mustMatch(section, headingFor(id), `title ${id}`)[1].trim();
  return heading.replace(/^\.\s*/, "").trim();
}

function parseGraderRubrics() {
  const rubrics = {};
  const graderSection = between(source, "РУБРИКИ:\n\n", "\n\nФОРМАТ ОТВЕТА", "grader rubrics");
  simulationIds.forEach((id, index) => {
    const escaped = id.replace(".", "\\.");
    const startMatch = mustMatch(graderSection, new RegExp(`^${escaped} `, "m"), `rubric ${id}`);
    const nextId = simulationIds[index + 1];
    const start = startMatch.index;
    const end = nextId
      ? mustMatch(graderSection, new RegExp(`^${nextId.replace(".", "\\.")} `, "m"), `rubric ${nextId}`).index
      : graderSection.length;
    rubrics[id] = graderSection.slice(start, end).trim();
  });
  return rubrics;
}

const teamTable = between(source, "**Команда**\n\n", "\n\n**Ключевые факты кейса", "team table");
const fullLegend = between(source, "### 1.1. Сквозная легенда\n\n", "\n\n### 1.2. Таблица симуляций", "legend");
const hiddenLegendMarker = "**Ключевые факты кейса";
const hiddenLegendIndex = fullLegend.indexOf(hiddenLegendMarker);
if (hiddenLegendIndex === -1) {
  throw new Error("Could not split public and hidden parts of the legend");
}
// data room остаётся только в docs/trainer_nop.md и server-only content;
// в content/legend.md кладём только публичную часть.
const publicLegend = fullLegend.slice(0, hiddenLegendIndex).trim();
const graderBase = `${between(source, "Ты — бот-разборщик", "\n\nРУБРИКИ:", "grader base")}\n\nОтвет строго по JSON-схеме.`;
const rubrics = parseGraderRubrics();

const simulations = simulationIds.map((id) => {
  const section = simulationSection(id);
  const simulation = {
    id: fileIds[id],
    sourceId: id,
    title: parseTitle(id, section),
    lessons: parseLessons(section),
    goal: parseGoal(section),
    briefing: parseBriefing(section, teamTable),
    firstLine: parseFirstLine(section),
    speakers: speakers[id],
    rolePrompt: parseRolePrompt(section),
    criteria: parseCriteria(section, fileIds[id]),
    redFlags: parseRedFlags(section, fileIds[id]),
    graderRubric: rubrics[id],
    todos: []
  };

  if (id === "С1") {
    simulation.todos.push("В описании С1 есть конфликт про событие «Деталь»: «на 15-й минуте» и «к 6-й реплике НОП». В приложении используется счётчик реплик.");
  }
  if (id === "С3") {
    simulation.todos.push("В С3 Наталья появляется только по запросу, поэтому UI должен поддерживать динамического говорящего по префиксу [Наталья].");
  }
  return simulation;
});

const index = simulations.map((simulation) => ({
  id: simulation.id,
  sourceId: simulation.sourceId,
  title: simulation.title,
  lessons: simulation.lessons,
  speakers: simulation.speakers,
  file: `${simulation.id}.json`
}));

const characters = [
  { id: "student", name: "НОП", role: "Участник курса", description: "Руководитель отдела продаж, который тренирует управленческий цикл.", avatar: "/avatars/student.png" },
  { id: "lebedev", name: "Сергей Викторович Лебедев", role: "Коммерческий директор филиала", description: "Требовательный руководитель, который проверяет факты, план и управленческую логику.", avatar: "/avatars/lebedev.png" },
  { id: "denis", name: "Денис Орлов", role: "МП, ключевые клиенты", description: "Ведёт КП «Автолинии» и склонен защищать свою версию событий.", avatar: "/avatars/denis.png" },
  { id: "artem", name: "Артём Гусев", role: "МП, опытный менеджер", description: "Опытный и немного уставший менеджер, которому нужна граница помощи НОП.", avatar: "/avatars/artem.png" },
  { id: "irina", name: "Ирина Соколова", role: "МП, лучший оборот", description: "Сильный менеджер, которому часто отдают срочные сложные вопросы.", avatar: "/avatars/irina.png" },
  { id: "olga", name: "Ольга Белова", role: "МП, новичок", description: "Новичок в отделе, замещает коллег и ещё осваивает самостоятельные расчёты.", avatar: "/avatars/olga.png" },
  { id: "maxim", name: "Максим Ким", role: "МП, развивающийся менеджер", description: "Передаёт НОП похожие обращения после резких отказов клиентов.", avatar: "/avatars/maxim.png" },
  { id: "natalya", name: "Наталья Ермакова", role: "Логистика", description: "Смежный специалист по логистике, подключается к вопросам сроков и подтверждений.", avatar: "/avatars/natalya.png" }
];

const contentRoot = join(root, "content");
const tempRoot = join(root, ".content.tmp");
rmSync(tempRoot, { force: true, recursive: true });
mkdirSync(join(tempRoot, "simulations"), { recursive: true });

try {
  writeFileSync(join(tempRoot, "legend.md"), `${publicLegend}\n`, "utf8");
  const quoteRule = `

ПРАВИЛА ЦИТИРОВАНИЯ В JSON:
- В полях quote (scores, redFlags, strengths) цитируй ТОЛЬКО слова ученика — реплики, начинающиеся с «НОП:». Никогда не цитируй реплики персонажа.
- Копируй один непрерывный дословный фрагмент из одной реплики НОП, без «...», «…», перефраза и склейки нескольких реплик.
- Если дословной цитаты нет — score 0 и пустая quote.`;
  writeFileSync(join(tempRoot, "grader.md"), `Ты — бот-разборщик ${graderBase}${quoteRule}`, "utf8");
  for (const simulation of simulations) {
    writeFileSync(join(tempRoot, "simulations", `${simulation.id}.json`), `${JSON.stringify(simulation, null, 2)}\n`, "utf8");
  }
  writeFileSync(join(tempRoot, "characters.json"), `${JSON.stringify(characters, null, 2)}\n`, "utf8");
  writeFileSync(join(tempRoot, "simulations", "index.json"), `${JSON.stringify(index, null, 2)}\n`, "utf8");
  writeFileSync(join(tempRoot, "generated-at.txt"), `${new Date().toISOString()}\n`, "utf8");

  // Не удаляем content целиком: на Windows открытый handle каталога даёт EPERM.
  // Все файлы уже распарсены во временную папку, поэтому перезаписываем их по одному.
  mkdirSync(join(contentRoot, "simulations"), { recursive: true });
  const generatedFiles = [
    "legend.md",
    "grader.md",
    "characters.json",
    "generated-at.txt",
    ...simulations.map((simulation) => `simulations/${simulation.id}.json`),
    "simulations/index.json"
  ];
  for (const relativePath of generatedFiles) {
    writeFileSync(join(contentRoot, relativePath), readFileSync(join(tempRoot, relativePath)));
  }
  const expectedSimulationFiles = new Set([...simulations.map((simulation) => `${simulation.id}.json`), "index.json"]);
  for (const file of readdirSync(join(contentRoot, "simulations"))) {
    if (file.endsWith(".json") && !expectedSimulationFiles.has(file)) {
      unlinkSync(join(contentRoot, "simulations", file));
    }
  }
  rmSync(tempRoot, { force: true, recursive: true });
} catch (error) {
  rmSync(tempRoot, { force: true, recursive: true });
  throw error;
}

console.log(`Generated ${index.length} simulations from docs/trainer_nop.md`);
