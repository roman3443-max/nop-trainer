import { join } from "node:path";
import { scanDirectory } from "./check-leaks-lib.mjs";

const args = new Set(process.argv.slice(2));
const strict = args.has("--strict");
const rootArg = process.argv.find((arg) => arg.startsWith("--root="));
const root = rootArg ? rootArg.slice("--root=".length) : process.cwd();
const staticDir = join(root, ".next", "static");

try {
  const result = scanDirectory(staticDir, { strict });
  if (result.skipped) {
    console.log("No .next/static directory yet; skipping bundle leak scan. Run next build for the full check.");
    process.exit(0);
  }
  if (!result.files) {
    console.error("No client files found for leak scan.");
    process.exit(1);
  }
  if (result.hits.length) {
    console.error("Potential hidden-content leak detected:");
    console.error(result.hits.join("\n"));
    process.exit(1);
  }
  console.log(`No forbidden hidden-content markers found in ${staticDir} (${result.files} files).`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
