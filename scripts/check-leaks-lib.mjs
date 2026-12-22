import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export const forbiddenMarkers = ["СКРЫТО", "ВНУТРЕННИЕ ШКАЛЫ", "РАСКРЫТИЕ", "rolePrompt", "graderRubric", "Ключевые факты", "225 из 275"];

export function collectFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? collectFiles(path) : [path];
  });
}

export function scanDirectory(dir, { strict = false } = {}) {
  if (!existsSync(dir)) {
    if (strict) {
      throw new Error(`Build directory is missing: ${dir}`);
    }
    return { skipped: true, files: 0, hits: [] };
  }
  const files = collectFiles(dir).filter((file) => file.endsWith(".js") || file.endsWith(".mjs") || file.endsWith(".css") || file.endsWith(".json"));
  if (strict && files.length === 0) {
    throw new Error(`No client files found in ${dir}`);
  }
  const hits = [];
  for (const file of files) {
    let text;
    try {
      text = readFileSync(file, "utf8");
    } catch (error) {
      if (strict) {
        throw new Error(`Cannot read client file ${file}: ${error instanceof Error ? error.message : String(error)}`);
      }
      continue;
    }
    for (const needle of forbiddenMarkers) {
      if (text.includes(needle)) {
        hits.push(`${file}: ${needle}`);
      }
    }
  }
  return { skipped: false, files: files.length, hits };
}
