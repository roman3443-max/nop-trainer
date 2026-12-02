import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const root = process.cwd();
const staticDir = join(root, ".next", "static");
const forbidden = ["СКРЫТО", "ВНУТРЕННИЕ ШКАЛЫ", "РАСКРЫТИЕ", "rolePrompt", "graderRubric", "Ключевые факты", "225 из 275"];

if (!existsSync(staticDir)) {
  console.log("No .next/static directory yet; skipping bundle leak scan. Run next build for the full check.");
  process.exit(0);
}

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

const hits = [];
for (const file of files(staticDir)) {
  const text = readFileSync(file, "utf8");
  for (const needle of forbidden) {
    if (text.includes(needle)) {
      hits.push(`${file}: ${needle}`);
    }
  }
}

if (hits.length) {
  console.error("Potential hidden-content leak detected:");
  console.error(hits.join("\n"));
  process.exit(1);
}

console.log("No forbidden hidden-content markers found in .next/static.");
