import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync, writeSync } from "node:fs";
import { dirname } from "node:path";

export const PHASE45_MAX_REQUESTS = 1000;
export const PHASE45_MAX_RUB = 500;
export const PHASE45_QUEUE_LIMITS = {
  A: { maxRequests: 8, maxRub: 50 },
  B: { maxRequests: 961, maxRub: 300 },
  C: { maxRequests: 16, maxRub: 90 },
  D: { maxRequests: 15, maxRub: 60 }
} as const;
export type Phase45Queue = keyof typeof PHASE45_QUEUE_LIMITS;
export type Phase45Kind = "role" | "stop" | "grader";

export type Phase45Usage = { input_tokens?: number; output_tokens?: number; total_tokens?: number } | null;
export type Phase45LedgerEntry = {
  id: string;
  runId: string;
  queue: Phase45Queue;
  kind: Phase45Kind;
  inputId: string;
  reservedMicroRub: string;
  actualMicroRub: string | null;
  usage: Phase45Usage;
  usageSource: "provider" | "estimated" | null;
  status: "reserved" | "completed" | "failed" | "unconfirmed";
  error: string | null;
  stopReason: string | null;
  model: string | null;
  provider: string | null;
  providerRequestId: string | null;
  startedAt: string;
  completedAt: string | null;
};

export type Phase45LedgerState = {
  version: 1;
  maxRequests: number;
  maxRubMicros: string;
  spentMicroRub: string;
  unresolvedMicroRub: string;
  requests: number;
  inFlight: boolean;
  inFlightEntryId: string | null;
  stoppedReason: string | null;
  stoppedAt: string | null;
  startedAt: string;
  updatedAt: string;
  queues: Record<Phase45Queue, { requests: number; spentMicroRub: string; unresolvedMicroRub: string }>;
  entries: Phase45LedgerEntry[];
};

export class Phase45LedgerError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "Phase45LedgerError";
    this.code = code;
  }
}

function writeJsonAtomic(file: string, value: unknown) {
  mkdirSync(dirname(file), { recursive: true });
  const temp = `${file}.tmp`;
  writeFileSync(temp, JSON.stringify(value, null, 2) + "\n", "utf8");
  renameSync(temp, file);
}

function emptyState(now: string): Phase45LedgerState {
  return {
    version: 1,
    maxRequests: PHASE45_MAX_REQUESTS,
    maxRubMicros: String(BigInt(PHASE45_MAX_RUB) * 1_000_000n),
    spentMicroRub: "0",
    unresolvedMicroRub: "0",
    requests: 0,
    inFlight: false,
    inFlightEntryId: null,
    stoppedReason: null,
    stoppedAt: null,
    startedAt: now,
    updatedAt: now,
    queues: {
      A: { requests: 0, spentMicroRub: "0", unresolvedMicroRub: "0" },
      B: { requests: 0, spentMicroRub: "0", unresolvedMicroRub: "0" },
      C: { requests: 0, spentMicroRub: "0", unresolvedMicroRub: "0" },
      D: { requests: 0, spentMicroRub: "0", unresolvedMicroRub: "0" }
    },
    entries: []
  };
}

function pidAlive(pid: number) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

export class Phase45Ledger {
  readonly file: string;
  readonly lockFile: string;
  private lockFd: number | null = null;
  private state: Phase45LedgerState;
  private now: () => string;
  private lockHeld = false;

  private constructor(file: string, state: Phase45LedgerState, now: () => string) {
    this.file = file;
    this.lockFile = `${file}.lock`;
    this.state = state;
    this.now = now;
  }

  static open(file: string, options: { now?: () => string; create?: boolean } = {}): Phase45Ledger {
    const now = options.now ?? (() => new Date().toISOString());
    const lockFile = `${file}.lock`;
    mkdirSync(dirname(file), { recursive: true });
    let fd: number | null = null;
    try {
      fd = openSync(lockFile, "wx");
      writeSync(fd, JSON.stringify({ pid: process.pid, startedAt: now() }));
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") throw new Phase45LedgerError("ledger_unavailable", `Cannot acquire ledger lock: ${code ?? "unknown"}`);
      let ownerPid: number | null = null;
      try {
        ownerPid = (JSON.parse(readFileSync(lockFile, "utf8")) as { pid?: number }).pid ?? null;
      } catch {
        ownerPid = null;
      }
      if (ownerPid !== null && ownerPid !== process.pid && !pidAlive(ownerPid)) {
        try { unlinkSync(lockFile); } catch { /* another starter may own the new lock */ }
        return Phase45Ledger.open(file, { ...options, now });
      }
      throw new Phase45LedgerError("ledger_locked", "Another Phase 4.5 paid process holds the global ledger lock");
    }
    const state = existsSync(file)
      ? JSON.parse(readFileSync(file, "utf8")) as Phase45LedgerState
      : emptyState(now());
    if (!existsSync(file)) writeJsonAtomic(file, state);
    const ledger = new Phase45Ledger(file, state, now);
    ledger.lockFd = fd;
    ledger.lockHeld = true;
    if (state.inFlight) {
      const interrupted = state.entries.find((entry) => entry.id === state.inFlightEntryId);
      if (interrupted && interrupted.status === "reserved") {
        interrupted.status = "unconfirmed";
        interrupted.stopReason = "restart_during_inflight";
        interrupted.completedAt = now();
        state.unresolvedMicroRub = (BigInt(state.unresolvedMicroRub) + BigInt(interrupted.reservedMicroRub)).toString();
        const queue = state.queues[interrupted.queue];
        queue.unresolvedMicroRub = (BigInt(queue.unresolvedMicroRub) + BigInt(interrupted.reservedMicroRub)).toString();
      }
      state.inFlight = false;
      state.inFlightEntryId = null;
      state.stoppedReason = "restart_during_inflight";
      state.stoppedAt = now();
      state.updatedAt = now();
      writeJsonAtomic(file, state);
      ledger.releaseLock();
      throw new Phase45LedgerError("restart_during_inflight", "An interrupted request is present; automatic retry is refused");
    }
    if (state.stoppedReason) {
      ledger.releaseLock();
      throw new Phase45LedgerError("ledger_stopped", `The global ledger is stopped: ${state.stoppedReason}`);
    }
    return ledger;
  }

  private releaseLock() {
    if (this.lockFd !== null) {
      try { closeSync(this.lockFd); } catch { /* ignore */ }
      this.lockFd = null;
    }
    if (this.lockHeld) {
      try { unlinkSync(this.lockFile); } catch { /* ignore */ }
      this.lockHeld = false;
    }
  }

  close() {
    this.releaseLock();
  }

  snapshot() {
    return structuredClone(this.state);
  }

  private persist() {
    this.state.updatedAt = this.now();
    writeJsonAtomic(this.file, this.state);
  }

  reserve(input: {
    runId: string;
    queue: Phase45Queue;
    kind: Phase45Kind;
    inputId: string;
    reservedMicroRub: bigint | string;
    model?: string | null;
    provider?: string | null;
  }) {
    if (!this.lockHeld) throw new Phase45LedgerError("ledger_unavailable", "Ledger lock is not held");
    if (this.state.inFlight) throw new Phase45LedgerError("restart_during_inflight", "The previous request is still in flight");
    if (this.state.stoppedReason) throw new Phase45LedgerError("ledger_stopped", `The global ledger is stopped: ${this.state.stoppedReason}`);
    const reserve = BigInt(input.reservedMicroRub);
    if (reserve <= 0n) throw new Phase45LedgerError("invalid_reserve", "A positive upper-bound reserve is required");
    const queueLimit = PHASE45_QUEUE_LIMITS[input.queue];
    const queue = this.state.queues[input.queue];
    const globalProjected = BigInt(this.state.spentMicroRub) + BigInt(this.state.unresolvedMicroRub) + reserve;
    const queueProjected = BigInt(queue.spentMicroRub) + BigInt(queue.unresolvedMicroRub) + reserve;
    if (this.state.requests >= PHASE45_MAX_REQUESTS) {
      this.stop("request_limit_exhausted");
      throw new Phase45LedgerError("request_limit_exhausted", "The 120-request Phase 4.5 ceiling is exhausted");
    }
    if (queue.requests >= queueLimit.maxRequests) {
      this.stop("queue_request_limit_exhausted");
      throw new Phase45LedgerError("queue_request_limit_exhausted", `Queue ${input.queue} request ceiling is exhausted`);
    }
    if (globalProjected > BigInt(this.state.maxRubMicros)) {
      this.stop("budget_exhausted");
      throw new Phase45LedgerError("budget_exhausted", "The 500 RUB Phase 4.5 ceiling would be exceeded");
    }
    if (queueProjected > BigInt(queueLimit.maxRub) * 1_000_000n) {
      this.stop("queue_budget_exhausted");
      throw new Phase45LedgerError("queue_budget_exhausted", `Queue ${input.queue} RUB ceiling would be exceeded`);
    }
    const startedAt = this.now();
    const entry: Phase45LedgerEntry = {
      id: `${input.runId}:${input.queue}:${this.state.requests + 1}`,
      runId: input.runId,
      queue: input.queue,
      kind: input.kind,
      inputId: input.inputId,
      reservedMicroRub: reserve.toString(),
      actualMicroRub: null,
      usage: null,
      usageSource: null,
      status: "reserved",
      error: null,
      stopReason: null,
      model: input.model ?? null,
      provider: input.provider ?? null,
      providerRequestId: null,
      startedAt,
      completedAt: null
    };
    this.state.entries.push(entry);
    this.state.requests += 1;
    queue.requests += 1;
    this.state.inFlight = true;
    this.state.inFlightEntryId = entry.id;
    this.persist();
    return structuredClone(entry);
  }

  confirm(
    entryId: string,
    result: {
      actualMicroRub: bigint | string | null;
      usage: Phase45Usage;
      usageSource: "provider" | "estimated" | null;
      providerRequestId?: string | null;
      model?: string | null;
      provider?: string | null;
      error?: string | null;
    }
  ) {
    if (!this.lockHeld) throw new Phase45LedgerError("ledger_unavailable", "Ledger lock is not held");
    const entry = this.state.entries.find((item) => item.id === entryId);
    if (!entry || entry.status !== "reserved") throw new Phase45LedgerError("entry_not_found", "Reserved ledger entry not found");
    const queue = this.state.queues[entry.queue];
    const confirmed = result.actualMicroRub !== null && result.actualMicroRub !== undefined;
    if (confirmed) {
      const actual = BigInt(result.actualMicroRub!);
      entry.actualMicroRub = actual.toString();
      this.state.spentMicroRub = (BigInt(this.state.spentMicroRub) + actual).toString();
      queue.spentMicroRub = (BigInt(queue.spentMicroRub) + actual).toString();
      entry.status = result.error ? "failed" : "completed";
    } else {
      this.state.unresolvedMicroRub = (BigInt(this.state.unresolvedMicroRub) + BigInt(entry.reservedMicroRub)).toString();
      queue.unresolvedMicroRub = (BigInt(queue.unresolvedMicroRub) + BigInt(entry.reservedMicroRub)).toString();
      entry.status = "unconfirmed";
      entry.stopReason = result.error ?? "usage_missing";
      this.state.stoppedReason = entry.stopReason;
      this.state.stoppedAt = this.now();
    }
    entry.usage = result.usage;
    entry.usageSource = result.usageSource;
    entry.providerRequestId = result.providerRequestId ?? null;
    entry.model = result.model ?? entry.model;
    entry.provider = result.provider ?? entry.provider;
    entry.error = result.error ?? entry.error;
    entry.completedAt = this.now();
    this.state.inFlight = false;
    this.state.inFlightEntryId = null;
    this.persist();
    return structuredClone(entry);
  }

  fail(entryId: string, input: { error: string; stopReason?: string | null }) {
    return this.confirm(entryId, { actualMicroRub: null, usage: null, usageSource: null, error: input.error });
  }

  stop(reason: string) {
    if (!this.state.stoppedReason) {
      this.state.stoppedReason = reason;
      this.state.stoppedAt = this.now();
    }
    this.persist();
  }
}
