import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const defaultTestUrl = "postgresql://postgres:postgres@localhost:5434/nop_trainer_test?schema=public";
const testUrl = process.env.TEST_DATABASE_URL || defaultTestUrl;
let parsed;
try {
  parsed = new URL(testUrl);
} catch {
  console.error("TEST_DATABASE_URL is not a valid PostgreSQL URL.");
  process.exit(1);
}
const database = parsed.pathname.replace(/^\//, "");
if (!/(?:^|_)test(?:$|_)/i.test(database) || !["localhost", "127.0.0.1"].includes(parsed.hostname)) {
  console.error(`Refusing to run integration tests against non-test database: ${database}@${parsed.hostname}`);
  process.exit(1);
}
if (parsed.port && parsed.port === "5433") {
  console.error("Refusing to use the application database port 5433.");
  process.exit(1);
}

const env = {
  ...process.env,
  NODE_ENV: "test",
  DATABASE_URL: testUrl,
  DIRECT_URL: testUrl,
  TEST_DATABASE_URL: testUrl,
  LLM_PROVIDER: "chat",
  CHAT_API_KEY: "integration-test-key"
};
const prismaCli = join(process.cwd(), "node_modules", "prisma", "build", "index.js");
const vitestCli = join(process.cwd(), "node_modules", "vitest", "vitest.mjs");
const tmp = mkdtempSync(join(tmpdir(), "nop-integration-"));
try {
  const migrate = spawnSync(
    process.execPath,
    [prismaCli, "migrate", "reset", "--force", "--skip-seed", "--skip-generate", "--schema", join(process.cwd(), "prisma", "schema.prisma")],
    { cwd: tmp, env, stdio: "inherit" }
  );
  if (migrate.status !== 0) {
    process.exit(migrate.status ?? 1);
  }
  const suite = process.argv[2];
  const test = spawnSync(process.execPath, [vitestCli, "run", "--config", "vitest.integration.config.ts", ...(suite ? [suite] : [])], {
    cwd: process.cwd(),
    env,
    stdio: "inherit"
  });
  process.exit(test.status ?? 1);
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
