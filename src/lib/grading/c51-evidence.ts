import { normalizeEvidenceText } from "@/lib/text-normalization";
import type { c51GraderSchema, C51ActionId } from "@/lib/grading/c51-schema";
import { c3DiagnosisIssue, c6EmployeeProofIssue, c6GembaIssue, hasLaterCancellation } from "@/lib/grading/c51-semantics";
import { C51_CRITERION_ACTIONS, c51RuleScores } from "@/lib/grading/c51-rules";

type C51Response = ReturnType<typeof c51GraderSchema.parse>;
type Message = { role: string; speaker: string | null; content: string; turn: number };

export type C51EvidenceIssue = {
  path: string;
  code: string;
  message: string;
  actualTurn?: number;
  allowedTurns?: number[];
};

export class C51EvidenceError extends Error {
  code = "invalid_score_evidence" as const;
  issue?: C51EvidenceIssue;

  constructor(message: string, issue?: C51EvidenceIssue) {
    super(message);
    this.name = "C51EvidenceError";
    this.issue = issue;
  }
}

const expectedEmployee: Partial<Record<keyof C51Response["actions"], string>> = {
  c1_denis: "Денис Орлов", c1_artem: "Артём Гусев", c1_irina: "Ирина Соколова",
  c4_denis: "Денис Орлов", c4_artem: "Артём Гусев", c4_irina: "Ирина Соколова",
  c6_denis: "Денис Орлов", c6_artem: "Артём Гусев", c6_irina: "Ирина Соколова"
};

function found(text: string, fragment: string, minimum = 6) {
  const quote = normalizeEvidenceText(fragment);
  return quote.length >= minimum && normalizeEvidenceText(text).includes(quote);
}
function students(messages: Message[]) {
  return messages.map((message, index) => ({ message, index })).filter(({ message }) => message.role === "student");
}
function studentTurn(messages: Message[], turn: number) {
  return students(messages)[turn - 1] ?? null;
}
function employeeReply(messages: Message[], turn: number, speaker: string) {
  const list = students(messages);
  const target = list[turn - 1];
  if (!target) return null;
  const nextStudent = list[turn]?.index ?? messages.length;
  return messages.slice(target.index + 1, nextStudent).find((message) => message.role === "character" && message.speaker === speaker) ?? null;
}
function stopIndex(messages: Message[]) {
  return messages.findIndex((message) => message.role === "system" && message.content.trim().toUpperCase() === "СТОП");
}
function allowedTurns(response: C51Response, id: keyof C51Response["actions"]) {
  return [...new Set(response.actions[id].evidence.map((item) => item.turn))].sort((a, b) => a - b);
}
const issueLabels: Record<string, string> = {
  proof_missing: "не указаны обязательные доказательства",
  origin_missing: "не указано, кто автор поручения",
  action_turn_missing: "ход с действием не найден",
  no_active_instruction: "действующее поручение не найдено",
  deadline_not_future: "срок не относится к будущему поручению",
  deadline_scope: "срок относится к другому сотруднику",
  check_missing: "способ проверки не подтверждён",
  check_scope: "проверка относится к другому сотруднику",
  employee_proposal_missing: "не указано предложение сотрудника",
  manager_commitment_missing: "нет закрепления поручения руководителем",
  manager_commitment_not_following: "закрепление не следует за предложением сотрудника",
  manager_commitment_evidence_missing: "в evidence не указан ход закрепления руководителем",
  manager_commitment_role: "в закреплении не подтверждено действие",
  gemba_proof_incomplete: "неполные доказательства наблюдения на месте",
  gemba_question_role: "вопрос не относится к проверке работы",
  gemba_observation_role: "наблюдение за работой не подтверждено",
  "review:cancelled": "поручение отменено",
  "review:past_report": "реплика сообщает о прошлом, а не о новом поручении",
  "review:quoted_example": "цитата приведена как пример, а не как поручение",
  "review:addressee_scope": "действие адресовано другому сотруднику",
  "review:manager_origin_conflict": "инициатива сотрудника предшествует закреплению руководителем, но указан origin=manager",
  "review:employee_proposal_after_stop": "предложение сотрудника относится к периоду после STOP",
  "review:employee_proposal_negated": "предложение сотрудника содержит отмену или отрицание",
  "review:initiative_subject_mismatch": "подтверждение руководителя не связывается с предложением того же действия",
  "review:employee_initiative_unclear": "заявлена инициатива сотрудника, но предложение действия не распознано",
  "review:c3_rubric_insufficient": "цитата не подтверждает диагностику позиций, аналога или даты"
};
function downgrade(action: C51Response["actions"][keyof C51Response["actions"]], issue: string) {
  if (action.state !== "confirmed") return;
  action.state = "partial";
  const label = issueLabels[issue] ?? "доказательство не подтверждает полноту C6";
  const note = issue.startsWith("review:")
    ? `Сервер: требуется review — ${label}.`
    : `Сервер: доказательство не подтверждает полноту C6 — ${label}.`;
  action.missingReason = action.missingReason ? `${action.missingReason} ${note}` : note;
}

function runValidation(response: C51Response, messages: Message[], speakers: string[], collect: boolean): C51EvidenceIssue[] {
  const stop = stopIndex(messages);
  const issues: C51EvidenceIssue[] = [];
  const fail = (issue: C51EvidenceIssue) => {
    issues.push(issue);
    if (!collect) throw new C51EvidenceError(issue.message, issue);
  };
  const inNopEvidence = (item: { turn: number; quote: string }, label: string, path: string, minimum = 6) => {
    const entry = studentTurn(messages, item.turn);
    if (!entry || !found(entry.message.content, item.quote, minimum)) {
      fail({
        path,
        code: "quotation_not_found",
        message: `${label}: quotation_not_found (path=${path}; actualTurn=${item.turn})`,
        actualTurn: item.turn
      });
      return null;
    }
    if (stop >= 0 && entry.index >= stop) {
      fail({
        path,
        code: "decision_after_stop",
        message: `${label}: decision_after_stop (path=${path}; actualTurn=${item.turn})`,
        actualTurn: item.turn
      });
    }
    return entry;
  };
  for (const [id, action] of Object.entries(response.actions) as Array<[keyof C51Response["actions"], C51Response["actions"][keyof C51Response["actions"]]]>) {
    const expected = expectedEmployee[id];
    if (expected && (action.state === "confirmed" || action.state === "partial") && action.employee !== expected) {
      fail({
        path: `actions.${id}.employee`,
        code: "employee_mismatch",
        message: `${id}: employee_mismatch (path=actions.${id}.employee; actual=${JSON.stringify(action.employee)}; expected=${JSON.stringify(expected)})`
      });
    }
    if (action.state === "confirmed" || action.state === "partial") {
      if (!action.evidence.length) {
        fail({ path: `actions.${id}.evidence`, code: "evidence_required", message: `${id}: evidence_required` });
      }
    }
    for (const [index, item] of action.evidence.entries()) {
      inNopEvidence(item, id, `actions.${id}.evidence[${index}]`);
    }
    if (action.employeeReply) {
      const reply = employeeReply(messages, action.employeeReply.turn, action.employeeReply.speaker);
      const allowed = allowedTurns(response, id);
      const replyFound = Boolean(reply && reply.speaker === action.employeeReply.speaker && found(reply.content, action.employeeReply.quote));
      if (!replyFound) {
        fail({
          path: `actions.${id}.employeeReply`,
          code: "employee_reply_not_found",
          message: `${id}: employee_reply_not_found (path=actions.${id}.employeeReply; actualTurn=${action.employeeReply.turn}; allowedTurns=${JSON.stringify(allowed)})`,
          actualTurn: action.employeeReply.turn,
          allowedTurns: allowed
        });
      }
      if (reply && stop >= 0) {
        const replyIndex = messages.indexOf(reply);
        if (replyIndex > stop) {
          fail({
            path: `actions.${id}.employeeReply.turn`,
            code: "employee_reply_after_stop",
            message: `${id}: employee_reply_after_stop (path=actions.${id}.employeeReply.turn; actualTurn=${action.employeeReply.turn}; allowedTurns=${JSON.stringify(allowed)})`,
            actualTurn: action.employeeReply.turn,
            allowedTurns: allowed
          });
        }
      }
      if (!speakers.includes(action.employeeReply.speaker)) {
        fail({
          path: `actions.${id}.employeeReply.speaker`,
          code: "unknown_employee",
          message: `${id}: unknown_employee (path=actions.${id}.employeeReply.speaker; actual=${JSON.stringify(action.employeeReply.speaker)})`
        });
      }
      if (expected && action.employeeReply.speaker !== expected) {
        fail({
          path: `actions.${id}.employeeReply.speaker`,
          code: "foreign_employee_reply",
          message: `${id}: foreign_employee_reply (path=actions.${id}.employeeReply.speaker; actual=${JSON.stringify(action.employeeReply.speaker)}; expected=${JSON.stringify(expected)})`
        });
      }
      if (!action.evidence.some((item) => item.turn === action.employeeReply?.turn)) {
        fail({
          path: `actions.${id}.employeeReply.turn`,
          code: "employee_reply_turn_mismatch",
          message: `${id}: employee_reply_turn_mismatch (path=actions.${id}.employeeReply.turn; actualTurn=${action.employeeReply.turn}; allowedTurns=${JSON.stringify(allowed)})`,
          actualTurn: action.employeeReply.turn,
          allowedTurns: allowed
        });
      }
    }
    if (action.proof) {
      for (const [name, ref] of Object.entries(action.proof)) {
        if (name === "observationRationale" || !ref) continue;
        inNopEvidence(ref as { turn: number; quote: string }, `${id}.proof.${name}`, `actions.${id}.proof.${name}`, 2);
      }
    }
    if (id === "c6_gemba") {
      const issue = c6GembaIssue(action as C51Response["actions"]["c6_gemba"], messages);
      if (issue) downgrade(action as C51Response["actions"]["c6_denis"], issue);
    } else if (id.startsWith("c6_") && expected && action.state === "confirmed") {
      const issue = c6EmployeeProofIssue(action as C51Response["actions"]["c6_denis"], messages, speakers, expected)
        ?? (hasLaterCancellation(messages, expected, speakers, action.proof) ? "review:cancelled" : null);
      if (issue) downgrade(action as C51Response["actions"]["c6_denis"], issue);
    }
  }
  const c3Issue = c3DiagnosisIssue(response.actions.c3_diagnosis);
  if (c3Issue) downgrade(response.actions.c3_diagnosis, c3Issue);
  const ruleScores = c51RuleScores(response);
  for (const [criterionId, actionIds] of Object.entries(C51_CRITERION_ACTIONS) as Array<[keyof typeof ruleScores, C51ActionId[]]>) {
    if (ruleScores[criterionId] === 0) continue;
    const actionId = actionIds.find((id) => {
      const action = response.actions[id];
      return (action.state === "confirmed" || action.state === "partial") && Boolean(action.evidence[0]);
    });
    if (!actionId) {
      fail({
        path: `actions.${criterionId}.evidence[0].quote`,
        code: "score_quote_missing",
        message: `${criterionId}: score_quote_missing (evidence[0].quote)`
      });
      continue;
    }
    const quote = response.actions[actionId].evidence[0]?.quote ?? "";
    const length = normalizeEvidenceText(quote).length;
    if (length < 12 || length > 200) {
      fail({
        path: `actions.${actionId}.evidence[0].quote`,
        code: "score_quote_out_of_range",
        message: `${criterionId}: score_quote_out_of_range (${actionId}.evidence[0].quote: length ${length})`
      });
    }
  }
  const critical = response.criticalViolation;
  if (critical.confirmed) {
    const incomplete = !critical.quote || !critical.rationale || !critical.target || !critical.publicContext || critical.turn == null;
    if (incomplete) {
      fail({ path: "criticalViolation", code: "critical_violation_incomplete", message: "critical_violation_incomplete" });
    }
    if (critical.target && !speakers.includes(critical.target)) {
      fail({
        path: "criticalViolation.target",
        code: "critical_violation_unknown_target",
        message: `critical_violation_unknown_target (path=criticalViolation.target; actual=${JSON.stringify(critical.target)})`
      });
    }
    const entry = critical.turn != null ? studentTurn(messages, critical.turn) : null;
    if (critical.turn != null && critical.quote) {
      if (!entry || !found(entry.message.content, critical.quote)) {
        fail({
          path: "criticalViolation.quote",
          code: "critical_violation_quotation_not_found",
          message: `critical_violation_quotation_not_found (path=criticalViolation.quote; actualTurn=${critical.turn})`,
          actualTurn: critical.turn
        });
      } else if (stop >= 0 && entry.index >= stop) {
        fail({
          path: "criticalViolation.turn",
          code: "critical_violation_after_stop",
          message: `critical_violation_after_stop (path=criticalViolation.turn; actualTurn=${critical.turn})`,
          actualTurn: critical.turn
        });
      }
    }
  }
  return issues;
}

export function validateC51Evidence(response: C51Response, messages: Message[], speakers: string[]) {
  runValidation(response, messages, speakers, false);
}

export function diagnoseC51Evidence(response: C51Response, messages: Message[], speakers: string[]) {
  const corrected = structuredClone(response);
  const issues = runValidation(corrected, messages, speakers, true);
  return { issues, corrected };
}

export function c51CriticalConfirmed(response: C51Response) {
  return response.criticalViolation.confirmed === true;
}
