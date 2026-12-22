import type { ZodTypeAny } from "zod";

export const GRADER_DIAGNOSTIC_CODES = [
  "provider_http_error",
  "empty_response",
  "invalid_json",
  "schema_validation_failed",
  "missing_required_field",
  "invalid_score_evidence",
  "repeated_score_evidence",
  "missing_employee_evidence",
  "grade_persistence_failed"
] as const;

export type GraderDiagnosticCode = (typeof GRADER_DIAGNOSTIC_CODES)[number];

export type GraderDiagnosticIssue = {
  path: string;
  code: string;
  message: string;
};

export type GraderParseResult<T> =
  | { ok: true; parsed: T }
  | {
      ok: false;
      code: GraderDiagnosticCode;
      safeReason: string;
      jsonError?: string;
      issues?: GraderDiagnosticIssue[];
    };

function safeText(value: string, limit = 300) {
  return value.replace(/[\r\n]+/g, " ").slice(0, limit);
}

/**
 * Diagnostics are deliberately local and opt-in. Never expose a captured
 * response through the public grade DTO.
 */
export function graderDiagnosticsEnabled() {
  return process.env.GRADER_DIAGNOSTICS === "1" && process.env.NODE_ENV !== "production";
}

/**
 * The model sometimes echoes the three reserved transport metadata fields.
 * Ignore exactly those top-level fields; all other unknown fields remain
 * subject to the strict Zod contract. Metadata is never trusted from the model
 * and is sourced from the provider response/server configuration instead.
 */
export function stripReservedGraderMetadata(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const { provider: _provider, model: _model, usage: _usage, ...content } = value as Record<string, unknown>;
  return content;
}

export function parseGraderResponse<T>(outputText: string, schema: ZodTypeAny): GraderParseResult<T> {
  const trimmed = outputText.trim();
  if (!trimmed) {
    return { ok: false, code: "empty_response", safeReason: "Provider returned empty content." };
  }
  let value: unknown;
  try {
    value = JSON.parse(trimmed);
  } catch (error) {
    const jsonError = safeText(error instanceof Error ? error.message : "JSON.parse failed");
    return { ok: false, code: "invalid_json", safeReason: "Model content is not valid JSON.", jsonError };
  }
  const result = schema.safeParse(stripReservedGraderMetadata(value));
  if (result.success) {
    return { ok: true, parsed: result.data as T };
  }
  const issues = result.error.issues.map((issue) => ({
    path: issue.path.join(".") || "(root)",
    code: issue.code,
    message: safeText(issue.message)
  }));
  const missing = result.error.issues.some((issue) => {
    const item = issue as { code?: string; received?: string };
    return item.code === "invalid_type" && item.received === "undefined";
  });
  return {
    ok: false,
    code: missing ? "missing_required_field" : "schema_validation_failed",
    safeReason: missing ? "Required JSON field is missing." : "JSON does not match the grader schema.",
    issues
  };
}

export function classifyProviderError(error: unknown): GraderDiagnosticCode {
  const details = error as { status?: number; code?: string; type?: string } | null;
  if (details?.status || details?.code || details?.type) return "provider_http_error";
  return "provider_http_error";
}

export function classifyEvidenceError(error: unknown): GraderDiagnosticCode {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (message.includes("invalid_score_evidence")) return "invalid_score_evidence";
  if (message.includes("repeated_score_evidence")) return "repeated_score_evidence";
  if (message.includes("missing_employee_evidence")) return "missing_employee_evidence";
  return "invalid_score_evidence";
}

export function redactDiagnosticText(text: string) {
  return text
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, "[redacted-key]")
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]")
    .replace(/(?:authorization|cookie|set-cookie)\s*[:=]\s*[^\r\n]+/gi, "$&".replace(/.*/, "authorization/cookie: [redacted]"))
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]");
}

/** Median uses the arithmetic mean of the two middle values for even counts. */
export function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

export function percentile(values: number[], fraction: number) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(fraction * sorted.length) - 1));
  return sorted[index];
}
