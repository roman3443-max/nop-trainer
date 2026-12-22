import type { C51ActionId, C51Response } from "@/lib/grading/c51-schema";
import { recipients } from "@/lib/grading/c51-semantics";

const expectedEmployee: Partial<Record<C51ActionId, string>> = {
  c1_denis: "Денис Орлов",
  c1_artem: "Артём Гусев",
  c1_irina: "Ирина Соколова",
  c4_denis: "Денис Орлов",
  c4_artem: "Артём Гусев",
  c4_irina: "Ирина Соколова"
};

export type C51AnnotationIssue = {
  actionId: C51ActionId;
  employee: string;
  field: string;
  issue: "wrong_addressee";
  turn: number;
  quote: string;
};

/**
 * Diagnostic for methodologist review, not a scoring gate. It catches the
 * case where a score and evidence reference are both present but the quote
 * belongs to another employee. Legacy annotations stay usable as regression
 * data; the alternative annotation should produce no issues.
 */
export function c51AnnotationSubjectIssues(
  response: C51Response,
  speakers: string[]
): C51AnnotationIssue[] {
  const issues: C51AnnotationIssue[] = [];
  for (const [actionId, expected] of Object.entries(expectedEmployee) as Array<[C51ActionId, string]>) {
    const action = response.actions[actionId];
    action.evidence.forEach((evidence, index) => {
      const named = recipients(evidence.quote, speakers);
      if (named.length > 0 && !named.includes(expected)) {
        issues.push({
          actionId,
          employee: expected,
          field: `actions.${actionId}.evidence[${index}].quote`,
          issue: "wrong_addressee",
          turn: evidence.turn,
          quote: evidence.quote
        });
      }
    });
  }
  return issues;
}
