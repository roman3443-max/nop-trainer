export type C51ProofFieldKind = "ref" | "text";

export type C51ProofFieldSpec = {
  name: "action" | "addressee" | "deadline" | "check" | "managerCommitment" | "question" | "observation" | "observationRationale";
  kind: C51ProofFieldKind;
  description: string;
};

/**
 * Single source of truth for C5.1 proof fields. The Zod schema, JSON Schema
 * and model-facing text are all generated from this registry.
 */
export const C51_PROOF_FIELDS: readonly C51ProofFieldSpec[] = [
  { name: "action", kind: "ref", description: "ссылка на слова НОП о действии" },
  { name: "addressee", kind: "ref", description: "ссылка на слова НОП об исполнителе" },
  { name: "deadline", kind: "ref", description: "ссылка на слова НОП о сроке" },
  { name: "check", kind: "ref", description: "ссылка на слова НОП о способе проверки" },
  { name: "managerCommitment", kind: "ref", description: "ссылка на закрепление руководителем" },
  { name: "question", kind: "ref", description: "ссылка на вопрос для наблюдения на рабочем месте" },
  { name: "observation", kind: "ref", description: "ссылка на слова НОП о наблюдении за работой" },
  { name: "observationRationale", kind: "text", description: "строка: причина/смысл наблюдения; не объект и не ссылка" }
] as const;

export const C51_PROOF_REQUIRED_FIELDS = {
  c6Employee: ["action", "addressee", "deadline", "check"],
  c6EmployeeInitiative: ["managerCommitment"],
  c6Gemba: ["question", "observation", "observationRationale"]
} as const;

export const C51_PROOF_REF_EXAMPLE = '{"turn": 5, "quote": "дословная цитата НОП"}';

export function describeC51ProofContract() {
  return [
    `proof: null | { ${C51_PROOF_FIELDS.map((field) => `"${field.name}": ${field.kind === "text" ? "string" : C51_PROOF_REF_EXAMPLE}`).join(", ")} }`,
    "Поля-ссылки должны иметь turn (целое положительное) и quote (непустая дословная цитата НОП); observationRationale — только строка, не объект и не JSON-строка с вложенным объектом.",
    `Для c6_denis/c6_artem/c6_irina при C6=2 обязательны: ${C51_PROOF_REQUIRED_FIELDS.c6Employee.join(", ")}.`,
    `Для инициативы сотрудника (origin="employee") дополнительно обязателен managerCommitment.`,
    `Для c6_gemba обязательны: ${C51_PROOF_REQUIRED_FIELDS.c6Gemba.join(", ")}.`
  ].join("\n");
}
