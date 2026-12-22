import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { scanDirectory } from "../scripts/check-leaks-lib.mjs";

const roots: string[] = [];

function fixture(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "nop-leak-"));
  roots.push(root);
  const dir = join(root, ".next", "static");
  mkdirSync(dir, { recursive: true });
  for (const [name, content] of Object.entries(files)) {
    writeFileSync(join(dir, name), content);
  }
  return dir;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe("client bundle leak scanner", () => {
  it("passes a clean bundle and reports scanned files", () => {
    const result = scanDirectory(fixture({ "app.js": "console.log('safe');" }), { strict: true });
    expect(result.hits).toEqual([]);
    expect(result.files).toBe(1);
  });

  it("detects forbidden markers in a synthetic bundle", () => {
    const result = scanDirectory(fixture({ "leak.js": "const rolePrompt = 'hidden';" }), { strict: true });
    expect(result.hits).toHaveLength(1);
    expect(result.hits[0]).toContain("rolePrompt");
  });

  it("fails strict scan when the build is missing", () => {
    const root = mkdtempSync(join(tmpdir(), "nop-leak-missing-"));
    roots.push(root);
    expect(() => scanDirectory(join(root, ".next", "static"), { strict: true })).toThrow(/missing/i);
  });

  it("fails strict scan when no client files exist", () => {
    const dir = fixture({});
    expect(() => scanDirectory(dir, { strict: true })).toThrow(/No client files/i);
  });
});
