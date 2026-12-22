import type { C51Response } from "@/lib/grading/c51-schema";

export type C51NameChange = {
  path: string;
  original: string;
  canonical: string;
};

export type C51NameIssueCode = "unknown_employee_name" | "ambiguous_short_name";

export type C51NameIssue = {
  path: string;
  code: C51NameIssueCode;
  value: string;
  candidates: string[];
};

export class C51NameError extends Error {
  code = "invalid_score_evidence" as const;
  issue: C51NameIssue;

  constructor(issue: C51NameIssue) {
    super(`${issue.path}: ${issue.code} (value=${JSON.stringify(issue.value)}; candidates=${JSON.stringify(issue.candidates)})`);
    this.name = "C51NameError";
    this.issue = issue;
  }
}

export function c51SpeakerRegistry(speakers: string[]) {
  return [...new Set(speakers.map((speaker) => speaker.trim()).filter(Boolean))];
}

function firstName(speaker: string) {
  return speaker.trim().split(/\s+/)[0] ?? "";
}

export type C51NameResolution =
  | { ok: true; canonical: string; changed: boolean }
  | { ok: false; code: C51NameIssueCode; candidates: string[] };

export function resolveC51Name(value: string, speakers: string[]): C51NameResolution {
  const registry = c51SpeakerRegistry(speakers);
  const candidate = value.trim();
  if (registry.includes(candidate)) {
    return { ok: true, canonical: candidate, changed: candidate !== value };
  }
  const shortMatches = registry.filter((speaker) => firstName(speaker) === candidate);
  if (shortMatches.length === 1) {
    return { ok: true, canonical: shortMatches[0], changed: true };
  }
  if (shortMatches.length > 1) {
    return { ok: false, code: "ambiguous_short_name", candidates: shortMatches };
  }
  return { ok: false, code: "unknown_employee_name", candidates: [] };
}

export function canonicalizeC51Names(
  response: C51Response,
  speakers: string[],
  options: { collect?: boolean } = {}
): { response: C51Response; changes: C51NameChange[]; issues: C51NameIssue[] } {
  const clone = structuredClone(response);
  const changes: C51NameChange[] = [];
  const issues: C51NameIssue[] = [];

  const apply = (path: string, value: string) => {
    const resolved = resolveC51Name(value, speakers);
    if (!resolved.ok) {
      const issue: C51NameIssue = { path, code: resolved.code, value, candidates: resolved.candidates };
      if (!options.collect) throw new C51NameError(issue);
      issues.push(issue);
      return value;
    }
    if (resolved.changed) changes.push({ path, original: value, canonical: resolved.canonical });
    return resolved.canonical;
  };

  for (const [id, action] of Object.entries(clone.actions) as Array<[string, C51Response["actions"][keyof C51Response["actions"]]]>) {
    if (action.employee !== null) {
      action.employee = apply(`actions.${id}.employee`, action.employee);
    }
    if (action.employeeReply) {
      action.employeeReply.speaker = apply(`actions.${id}.employeeReply.speaker`, action.employeeReply.speaker);
    }
  }
  if (clone.criticalViolation.target.trim()) {
    clone.criticalViolation.target = apply("criticalViolation.target", clone.criticalViolation.target);
  }
  return { response: clone, changes, issues };
}
