import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PHASE45_MAX_REQUESTS, PHASE45_QUEUE_LIMITS, Phase45Ledger } from "../src/lib/phase45-ledger";

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});
function ledgerPath() {
  const dir = mkdtempSync(join(tmpdir(), "phase45-ledger-"));
  dirs.push(dir);
  return join(dir, "ledger.json");
}

describe("Phase 4.5 — global ledger", () => {
  it("uses the approved 1000-request ceiling while preserving A/C/D and B=961", () => {
    expect(PHASE45_MAX_REQUESTS).toBe(1000);
    expect(PHASE45_QUEUE_LIMITS).toEqual({
      A: { maxRequests: 8, maxRub: 50 },
      B: { maxRequests: 961, maxRub: 300 },
      C: { maxRequests: 16, maxRub: 90 },
      D: { maxRequests: 15, maxRub: 60 }
    });
  });

  it("reserves and confirms one request atomically", () => {
    const ledger = Phase45Ledger.open(ledgerPath());
    const entry = ledger.reserve({ runId: "r1", queue: "A", kind: "grader", inputId: "S1", reservedMicroRub: 5_000_000n });
    expect(ledger.snapshot()).toMatchObject({ requests: 1, inFlight: true, queues: { A: { requests: 1 } } });
    const done = ledger.confirm(entry.id, {
      actualMicroRub: 3_000_000n,
      usage: { input_tokens: 1000, output_tokens: 2000, total_tokens: 3000 },
      usageSource: "provider"
    });
    expect(done.status).toBe("completed");
    expect(ledger.snapshot()).toMatchObject({ requests: 1, inFlight: false, spentMicroRub: "3000000", unresolvedMicroRub: "0" });
    ledger.close();
  });

  it("enforces the queue money ceiling before sending", () => {
    const ledger = Phase45Ledger.open(ledgerPath());
    const entry = ledger.reserve({ runId: "r1", queue: "A", kind: "grader", inputId: "S1", reservedMicroRub: 40_000_000n });
    ledger.confirm(entry.id, { actualMicroRub: 40_000_000n, usage: { input_tokens: 1, output_tokens: 1 }, usageSource: "provider" });
    expect(() => ledger.reserve({ runId: "r2", queue: "A", kind: "grader", inputId: "M3", reservedMicroRub: 11_000_000n })).toThrow(/Queue A RUB ceiling/);
    expect(ledger.snapshot().queues.A.requests).toBe(1);
    ledger.close();
  });

  it("enforces the queue request ceiling", () => {
    const ledger = Phase45Ledger.open(ledgerPath());
    for (let i = 0; i < 8; i += 1) {
      const entry = ledger.reserve({ runId: "r", queue: "A", kind: "grader", inputId: `I${i}`, reservedMicroRub: 100n });
      ledger.confirm(entry.id, { actualMicroRub: 100n, usage: { input_tokens: 1, output_tokens: 0 }, usageSource: "provider" });
    }
    expect(() => ledger.reserve({ runId: "r", queue: "A", kind: "grader", inputId: "ninth", reservedMicroRub: 100n })).toThrow(/Queue A request ceiling/);
    ledger.close();
  });

  it("refuses a parallel paid process through the global lock", () => {
    const path = ledgerPath();
    const first = Phase45Ledger.open(path);
    expect(() => Phase45Ledger.open(path)).toThrow(/global ledger lock/);
    first.close();
    const second = Phase45Ledger.open(path);
    second.close();
  });

  it("treats missing usage as an unconfirmed reserve and stops the ledger", () => {
    const path = ledgerPath();
    const ledger = Phase45Ledger.open(path);
    const entry = ledger.reserve({ runId: "r", queue: "B", kind: "role", inputId: "c0", reservedMicroRub: 4_000_000n });
    const failed = ledger.confirm(entry.id, { actualMicroRub: null, usage: null, usageSource: null, error: "usage_missing" });
    expect(failed.status).toBe("unconfirmed");
    expect(ledger.snapshot()).toMatchObject({ unresolvedMicroRub: "4000000", stoppedReason: "usage_missing", inFlight: false });
    ledger.close();
    expect(() => Phase45Ledger.open(path)).toThrow(/ledger is stopped/);
  });

  it("stops restart after an interrupted request", () => {
    const path = ledgerPath();
    const ledger = Phase45Ledger.open(path);
    ledger.reserve({ runId: "r", queue: "A", kind: "grader", inputId: "S1", reservedMicroRub: 1_000_000n });
    ledger.close();
    expect(() => Phase45Ledger.open(path)).toThrow(/interrupted request/);
    expect(() => Phase45Ledger.open(path)).toThrow(/ledger is stopped/);
  });

  it("refuses reuse of a stopped ledger even under a new runId", () => {
    const path = ledgerPath();
    const ledger = Phase45Ledger.open(path);
    ledger.stop("manual_operator_stop");
    ledger.close();
    expect(() => Phase45Ledger.open(path)).toThrow(/ledger is stopped/);
  });
});
