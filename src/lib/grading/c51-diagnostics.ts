import { normalizeEvidenceText } from "@/lib/text-normalization";
import { canonicalizeC51Names, resolveC51Name } from "@/lib/grading/c51-names";
import { c3DiagnosisIssue, c6ProposalState } from "@/lib/grading/c51-semantics";
import { diagnoseC51Evidence } from "@/lib/grading/c51-evidence";
import { C51_ACTION_IDS, type C51Response } from "@/lib/grading/c51-schema";
import { parseC51GraderOutput } from "@/lib/grading/c51-compact";
import { buildC51ModelGrade } from "@/lib/grading/c51-rules";
import { gradeConversation } from "@/lib/evidence";
import { c51Decision } from "@/lib/grading/c51-decision";
import type { Simulation } from "@/lib/types";

type Message = { role: string; speaker: string | null; content: string; turn?: number };
export type C51DiagnosticFinding = {
  kind: "formal" | "semantic";
  path: string;
  code: string;
  message: string;
  actualTurn?: number;
  allowedTurns?: number[];
};

export type C51DiagnosticReport = {
  schemaValid: boolean;
  formal: C51DiagnosticFinding[];
  semantic: C51DiagnosticFinding[];
  scoring: {
    scores: number[];
    flags: string[];
    penalty: number;
    finalScore: number;
    critical: boolean;
    gradingStatus: string;
    decision: ReturnType<typeof c51Decision>;
  } | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function foundAtStudentTurn(messages: Message[], turn: unknown, quote: unknown, minimum = 6) {
  if (typeof turn !== "number" || !Number.isInteger(turn) || turn < 1 || typeof quote !== "string") return false;
  const students = messages.filter((message) => message.role === "student");
  const student = students[turn - 1];
  if (!student) return false;
  const normalized = normalizeEvidenceText(quote);
  return normalized.length >= minimum && normalizeEvidenceText(student.content).includes(normalized);
}

function rawEmployeeReply(messages: Message[], turn: unknown, speaker: unknown) {
  if (typeof turn !== "number" || !Number.isInteger(turn) || turn < 1 || typeof speaker !== "string") return null;
  const students = messages.filter((message) => message.role === "student");
  const targetIndex = messages.findIndex((message) => message === students[turn - 1]);
  if (targetIndex < 0) return null;
  const nextStudentIndex = students[turn]
    ? messages.findIndex((message) => message === students[turn])
    : messages.length;
  return messages.slice(targetIndex + 1, nextStudentIndex).find((message) => message.role === "character" && message.speaker === speaker) ?? null;
}

function scoringFor(response: C51Response, simulation: Simulation, messages: Message[]) {
  const model = buildC51ModelGrade(response);
  const { checked } = gradeConversation(simulation, model, messages as Array<{ role: string; speaker: string | null; content: string; turn: number }>, 2);
  const scores = checked.scores.map((score) => score.verifiedScore);
  const decision = c51Decision({
    level: 2,
    finalScore: checked.finalScore,
    keyActionScore: scores[5],
    criticalViolation: response.criticalViolation.confirmed,
    gradingStatus: model.c51.gradingStatus
  });
  return {
    scores,
    flags: checked.redFlags.map((flag) => flag.flagId),
    penalty: checked.penalty,
    finalScore: checked.finalScore,
    critical: response.criticalViolation.confirmed,
    gradingStatus: model.c51.gradingStatus,
    decision
  };
}

/**
 * Diagnostic pass that also works when the JSON is not schema-valid. It never
 * repairs the response and never scores an invalid response.
 */
export function diagnoseC51Output(outputText: string, messages: Message[], simulation: Simulation): C51DiagnosticReport {
  const parsed = parseC51GraderOutput(outputText, messages);
  const formal: C51DiagnosticFinding[] = [];
  const semantic: C51DiagnosticFinding[] = [];
  if (!parsed.ok) {
    formal.push(...(parsed.issues ?? []).map((issue) => ({
      kind: "formal" as const,
      path: issue.path,
      code: issue.code,
      message: issue.message
    })));
  }
  let raw: unknown;
  try {
    raw = JSON.parse(outputText.trim());
  } catch {
    return { schemaValid: false, formal, semantic, scoring: null };
  }
  if (parsed.ok) {
    const canonical = canonicalizeC51Names(parsed.parsed, simulation.speakers, { collect: true });
    let scoring: C51DiagnosticReport["scoring"] = null;
    formal.push(...canonical.issues.map((issue) => ({
      kind: "formal" as const,
      path: issue.path,
      code: issue.code,
      message: `${issue.path}: ${issue.code}`
    })));
    if (!canonical.issues.length) {
      const diagnosis = diagnoseC51Evidence(canonical.response, messages as Array<{ role: string; speaker: string | null; content: string; turn: number }>, simulation.speakers);
      formal.push(...diagnosis.issues.map((issue) => ({ kind: "formal" as const, ...issue })));
      for (const [id, action] of Object.entries(diagnosis.corrected.actions)) {
        if (action.missingReason.trim()) {
          semantic.push({
            kind: "semantic",
            path: `actions.${id}.missingReason`,
            code: "server_semantic_correction",
            message: action.missingReason
          });
        }
      }
      if (!formal.length) scoring = scoringFor(diagnosis.corrected, simulation, messages);
    }
    return {
      schemaValid: true,
      formal,
      semantic,
      scoring
    };
  }

  // Schema-invalid response: inspect all available fields for additional
  // formal references and semantic warnings, without coercing any field or
  // producing a score.
  if (!isRecord(raw) || !isRecord(raw.actions)) return { schemaValid: false, formal, semantic, scoring: null };
  for (const id of C51_ACTION_IDS) {
    const action = raw.actions[id];
    if (!isRecord(action)) continue;
    const name = action.employee;
    if (typeof name === "string") {
      const resolved = resolveC51Name(name, simulation.speakers);
      if (!resolved.ok) {
        formal.push({ kind: "formal", path: `actions.${id}.employee`, code: resolved.code, message: `actions.${id}.employee: ${resolved.code}` });
      }
    }
    const evidence = Array.isArray(action.evidence) ? action.evidence : [];
    for (const [i, item] of evidence.entries()) {
      if (!isRecord(item)) continue;
      if (item.turn !== undefined && item.quote !== undefined && !foundAtStudentTurn(messages, item.turn, item.quote)) {
        formal.push({
          kind: "formal", path: `actions.${id}.evidence[${i}].quote`, code: "quotation_not_found",
          message: `actions.${id}.evidence[${i}].quote: quotation_not_found`, actualTurn: typeof item.turn === "number" ? item.turn : undefined
        });
      }
    }
    if (isRecord(action.employeeReply)) {
      const reply = action.employeeReply;
      if (typeof reply.speaker === "string") {
        const resolved = resolveC51Name(reply.speaker, simulation.speakers);
        if (!resolved.ok) formal.push({ kind: "formal", path: `actions.${id}.employeeReply.speaker`, code: resolved.code, message: `actions.${id}.employeeReply.speaker: ${resolved.code}` });
      }
      if (typeof reply.turn === "number" && typeof reply.speaker === "string" && typeof reply.quote === "string") {
        const replyMessage = rawEmployeeReply(messages, reply.turn, reply.speaker);
        const allowed = evidence.filter(isRecord).map((item) => item.turn).filter((turn): turn is number => typeof turn === "number").sort((a, b) => a - b);
        if (!replyMessage || !normalizeEvidenceText(replyMessage.content).includes(normalizeEvidenceText(reply.quote))) {
          formal.push({ kind: "formal", path: `actions.${id}.employeeReply`, code: "employee_reply_not_found", message: `actions.${id}.employeeReply: employee_reply_not_found`, actualTurn: reply.turn, allowedTurns: allowed });
        } else if (!allowed.includes(reply.turn)) {
          formal.push({ kind: "formal", path: `actions.${id}.employeeReply.turn`, code: "employee_reply_turn_mismatch", message: `actions.${id}.employeeReply.turn: employee_reply_turn_mismatch`, actualTurn: reply.turn, allowedTurns: allowed });
        }
      }
    }
    if (isRecord(action.proof)) {
      for (const [name, ref] of Object.entries(action.proof)) {
        if (name === "observationRationale" || !isRecord(ref)) continue;
        if (ref.turn !== undefined && ref.quote !== undefined && !foundAtStudentTurn(messages, ref.turn, ref.quote, 2)) {
          formal.push({ kind: "formal", path: `actions.${id}.proof.${name}`, code: "quotation_not_found", message: `actions.${id}.proof.${name}: quotation_not_found`, actualTurn: typeof ref.turn === "number" ? ref.turn : undefined });
        }
      }
      if (id.startsWith("c6_") && typeof action.origin === "string") {
        const expected = id === "c6_denis" ? "Денис Орлов" : id === "c6_artem" ? "Артём Гусев" : id === "c6_irina" ? "Ирина Соколова" : null;
        if (expected && isRecord(action.employeeReply) && typeof action.employeeReply.turn === "number" && typeof action.employeeReply.quote === "string") {
          const proposal = c6ProposalState(action as never, messages as Array<{ role: string; speaker: string | null; content: string; turn: number }>, simulation.speakers, expected);
          if (action.origin === "manager" && proposal === "initiative") {
            semantic.push({ kind: "semantic", path: `actions.${id}.origin`, code: "manager_origin_conflict", message: "инициатива сотрудника предшествует закреплению руководителем, но указан origin=manager" });
          } else if (action.origin === "employee" && !isRecord(action.proof.managerCommitment)) {
            semantic.push({ kind: "semantic", path: `actions.${id}.proof.managerCommitment`, code: "manager_commitment_missing", message: "нет закрепления поручения руководителем" });
          } else if (proposal === "negated") {
            semantic.push({ kind: "semantic", path: `actions.${id}.origin`, code: "employee_proposal_negated", message: "предложение сотрудника содержит отмену или отрицание" });
          } else if (proposal === "after_stop") {
            semantic.push({ kind: "semantic", path: `actions.${id}.origin`, code: "employee_proposal_after_stop", message: "предложение сотрудника относится к периоду после STOP" });
          }
        }
      }
    }
    if (id === "c3_diagnosis" && action.state === "confirmed") {
      const issue = c3DiagnosisIssue({ state: "confirmed", evidence: evidence.filter(isRecord).map((item) => ({ quote: typeof item.quote === "string" ? item.quote : "" })) });
      if (issue) semantic.push({ kind: "semantic", path: "actions.c3_diagnosis.evidence", code: issue, message: "цитата не подтверждает диагностику позиций, аналога или даты" });
    }
  }
  return { schemaValid: false, formal, semantic, scoring: null };
}
