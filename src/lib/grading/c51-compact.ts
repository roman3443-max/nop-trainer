import { z } from "zod";
import { parseGraderResponse, type GraderDiagnosticCode, type GraderParseResult } from "@/lib/grader-diagnostics";
import { sanitizeForTranscript } from "@/lib/prompt-safety";
import { normalizeEvidenceText } from "@/lib/text-normalization";
import { C51_ACTION_IDS, C51_CONTRACT_VERSION, c51GraderSchema, type C51Response } from "@/lib/grading/c51-schema";
import { C51_PROOF_FIELDS } from "@/lib/grading/c51-contract";

/**
 * Isolated prototype of the compact citation format. It is intentionally
 * separate from the default C5.1 contract and is activated only by parsing a
 * payload that carries the `citations` field (or by an explicit prototype
 * prompt builder). The legacy format below remains byte-for-byte compatible.
 */
export type C51CitationMessage = {
  messageId: string;
  index: number;
  role: string;
  speaker: string | null;
  content: string;
  nopTurn: number | null;
  afterStop: boolean;
};

export type C51CitationIndex = {
  attemptId: string | null;
  messages: C51CitationMessage[];
  byMessageId: Map<string, C51CitationMessage>;
  stopIndex: number;
};

export function buildC51CitationIndex(
  messages: Array<{ role: string; speaker: string | null; content: string }>,
  attemptId: string | null = null
): C51CitationIndex {
  const stopIndex = messages.findIndex((message) => message.role === "system" && message.content.trim().toUpperCase() === "СТОП");
  let nopTurn = 0;
  let stopped = false;
  const indexed = messages.map((message, index) => {
    let assignedNopTurn: number | null = null;
    if (message.role === "student" && !stopped) {
      nopTurn += 1;
      assignedNopTurn = nopTurn;
    } else if (message.role === "character" && !stopped && nopTurn > 0) {
      assignedNopTurn = nopTurn;
    }
    const entry: C51CitationMessage = {
      messageId: `M${String(index + 1).padStart(3, "0")}`,
      index,
      role: message.role,
      speaker: message.speaker,
      content: message.content,
      nopTurn: assignedNopTurn,
      afterStop: stopped
    };
    if (message.role === "system" && message.content.trim().toUpperCase() === "СТОП") stopped = true;
    return entry;
  });
  return {
    attemptId,
    messages: indexed,
    byMessageId: new Map(indexed.map((message) => [message.messageId, message])),
    stopIndex
  };
}

export function buildC51CitationTranscript(index: C51CitationIndex, speakers: string[] = []) {
  return index.messages.map((message) => {
    const content = sanitizeForTranscript(message.content, speakers);
    const id = `[${message.messageId}]`;
    if (message.role === "student") {
      return message.afterStop
        ? `${id} [ПОСЛЕ STOP] [TURN —] НОП: ${content}`
        : `${id} [TURN ${message.nopTurn}] НОП: ${content}`;
    }
    if (message.role === "system") {
      return `${id} [${message.afterStop ? "ПОСЛЕ STOP] " : ""}TURN —] СИСТЕМА: ${content}`;
    }
    return `${id} [${message.afterStop ? "ПОСЛЕ STOP] " : ""}TURN ${message.nopTurn ?? "—"}] ${message.speaker ?? "Персонаж"}: ${content}`;
  }).join("\n");
}

const citationRefSchema = z.object({ citationId: z.string().min(1) }).strict();
const employeeReplyRefSchema = z.object({ citationId: z.string().min(1), speaker: z.string().min(1) }).strict();
const proofRefShape = Object.fromEntries(C51_PROOF_FIELDS.map((field) => [
  field.name,
  field.kind === "text" ? z.string().optional() : citationRefSchema.optional()
])) as { [K in typeof C51_PROOF_FIELDS[number]["name"]]: K extends "observationRationale" ? z.ZodOptional<z.ZodString> : z.ZodOptional<typeof citationRefSchema> };
const proofSchema = z.object(proofRefShape).strict();
const compactActionSchema = z.object({
  state: z.enum(["confirmed", "partial", "absent", "uncertain"]),
  employee: z.string().nullable(),
  evidence: z.array(citationRefSchema).max(5),
  employeeReply: employeeReplyRefSchema.nullable(),
  rationale: z.string(),
  missingReason: z.string(),
  origin: z.enum(["manager", "employee"]).nullable().optional(),
  proof: proofSchema.nullable().optional()
}).strict();
const actionsShape = Object.fromEntries(C51_ACTION_IDS.map((id) => [id, compactActionSchema])) as Record<typeof C51_ACTION_IDS[number], typeof compactActionSchema>;

export const c51CompactCitationSchema = z.object({
  id: z.string().min(1),
  messageId: z.string().min(1),
  quote: z.string().min(1)
}).strict();

export const c51CompactGraderSchema = z.object({
  keyPrompt: z.string(),
  keyReply: z.string(),
  citations: z.array(c51CompactCitationSchema),
  actions: z.object(actionsShape).strict(),
  criticalViolation: z.object({
    confirmed: z.boolean(),
    citationId: z.string().min(1).nullable(),
    target: z.string(),
    publicContext: z.boolean(),
    rationale: z.string()
  }).strict(),
  redFlags: z.array(z.object({
    flagId: z.enum(["f1", "f2", "f3", "f4"]),
    citationId: z.string().min(1),
    why: z.string(),
    lesson: z.string()
  }).strict()),
  strengths: z.array(z.object({ text: z.string(), citationId: z.string().min(1) }).strict()).max(3),
  growth: z.array(z.object({ text: z.string(), lesson: z.string() }).strict()).max(3),
  rewrittenLine: z.object({ original: z.string(), improved: z.string() }).strict(),
  hiddenFactors: z.object({
    revealed: z.array(z.string()),
    missed: z.array(z.object({ factor: z.string(), question: z.string() }).strict())
  }).strict(),
  recommendationNote: z.string()
}).strict();

export type C51CompactResponse = z.infer<typeof c51CompactGraderSchema>;

function issue(path: string, code: string, message: string): { path: string; code: string; message: string } {
  return { path, code, message };
}

function normalizedFound(content: string, quote: string) {
  return normalizeEvidenceText(content).includes(normalizeEvidenceText(quote));
}

function expandCitations(
  response: C51CompactResponse,
  index: C51CitationIndex
): { ok: true; parsed: C51Response } | { ok: false; issues: Array<{ path: string; code: string; message: string }> } {
  const issues: Array<{ path: string; code: string; message: string }> = [];
  const citations = new Map<string, C51CompactResponse["citations"][number]>();
  for (const [i, citation] of response.citations.entries()) {
    if (citations.has(citation.id)) {
      issues.push(issue(`citations[${i}].id`, "duplicate_citation_id", `Duplicate citation id ${citation.id}`));
      continue;
    }
    const message = index.byMessageId.get(citation.messageId);
    if (!message) {
      issues.push(issue(`citations[${i}].messageId`, "unknown_message_id", `Unknown server message id ${citation.messageId}`));
      continue;
    }
    if (message.afterStop || (index.stopIndex >= 0 && message.index > index.stopIndex)) {
      issues.push(issue(`citations[${i}].messageId`, "citation_after_stop", `Message ${citation.messageId} is after STOP`));
    }
    if (!normalizedFound(message.content, citation.quote)) {
      issues.push(issue(`citations[${i}].quote`, "quotation_not_found", `Quote is not in message ${citation.messageId}`));
    }
    citations.set(citation.id, { ...citation, quote: citation.quote });
  }
  const ref = (value: { citationId: string } | null | undefined, path: string, role: "student" | "character", speaker?: string) => {
    if (!value) return null;
    const citation = citations.get(value.citationId);
    if (!citation) {
      issues.push(issue(path, "unknown_citation_id", `Unknown citation id ${value.citationId}`));
      return null;
    }
    const message = index.byMessageId.get(citation.messageId);
    if (!message) return null;
    if (message.role !== role) {
      issues.push(issue(path, "citation_role_mismatch", `${value.citationId} must reference a ${role} message`));
      return null;
    }
    if (speaker && message.speaker !== speaker) {
      issues.push(issue(path, "citation_speaker_mismatch", `${value.citationId} speaker does not match`));
      return null;
    }
    if (message.nopTurn === null) {
      issues.push(issue(path, "citation_turn_missing", `${value.citationId} has no NOP turn`));
      return null;
    }
    return { turn: message.nopTurn, quote: citation.quote };
  };
  const actions = Object.fromEntries(C51_ACTION_IDS.map((id) => {
    const action = response.actions[id];
    const proof = action.proof ? Object.fromEntries(C51_PROOF_FIELDS.flatMap((field) => {
      const value = action.proof?.[field.name];
      if (value === undefined) return [];
      const expanded = field.kind === "text"
        ? value as string
        : ref(value as { citationId: string }, `actions.${id}.proof.${field.name}`, "student");
      return [[field.name, expanded]];
    })) : action.proof;
    const employeeReply = action.employeeReply
      ? (() => {
          const reply = ref(action.employeeReply, `actions.${id}.employeeReply`, "character", action.employeeReply.speaker);
          return reply ? { ...reply, speaker: action.employeeReply.speaker } : null;
        })()
      : null;
    return [id, {
      ...action,
      evidence: action.evidence.map((item, i) => ref(item, `actions.${id}.evidence[${i}]`, "student")!),
      employeeReply,
      proof
    }];
  })) as C51Response["actions"];
  const redFlagQuotes = response.redFlags.map((flag, i) => ref({ citationId: flag.citationId }, `redFlags[${i}].citationId`, "student")?.quote ?? "");
  const strengthQuotes = response.strengths.map((strength, i) => ref({ citationId: strength.citationId }, `strengths[${i}].citationId`, "student")?.quote ?? "");
  const criticalCitation = response.criticalViolation.citationId
    ? ref({ citationId: response.criticalViolation.citationId }, "criticalViolation.citationId", "student")
    : null;
  const critical = {
    confirmed: response.criticalViolation.confirmed,
    quote: criticalCitation?.quote ?? "",
    target: response.criticalViolation.target,
    publicContext: response.criticalViolation.publicContext,
    turn: criticalCitation?.turn ?? null,
    rationale: response.criticalViolation.rationale
  };
  if (issues.length) return { ok: false, issues };
  const expanded = {
    keyPrompt: response.keyPrompt,
    keyReply: response.keyReply,
    actions,
    criticalViolation: critical,
    redFlags: response.redFlags.map(({ flagId, why, lesson }, i) => ({ flagId, quote: redFlagQuotes[i] ?? "", why, lesson })),
    strengths: response.strengths.map(({ text }, i) => ({ text, quote: strengthQuotes[i] ?? "" })),
    growth: response.growth,
    rewrittenLine: response.rewrittenLine,
    hiddenFactors: response.hiddenFactors,
    recommendationNote: response.recommendationNote
  };
  return { ok: true, parsed: expanded as C51Response };
}

export type C51CompactParseResult = GraderParseResult<C51Response> & { format?: "legacy" | "compact" };

export function parseC51CompactGraderOutput(outputText: string, messages: Array<{ role: string; speaker: string | null; content: string }>, attemptId: string | null = null): C51CompactParseResult {
  const trimmed = outputText.trim();
  if (!trimmed) return { ok: false, code: "empty_response", safeReason: "Provider returned empty content." };
  let value: unknown;
  try {
    value = JSON.parse(trimmed);
  } catch (error) {
    return { ok: false, code: "invalid_json", safeReason: "Model content is not valid JSON.", jsonError: error instanceof Error ? error.message : "JSON.parse failed" };
  }
  const parsed = c51CompactGraderSchema.safeParse(value);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((item) => ({ path: item.path.join(".") || "(root)", code: item.code, message: item.message }));
    return { ok: false, code: "schema_validation_failed", safeReason: "JSON does not match the compact C51 schema.", issues, format: "compact" };
  }
  const index = buildC51CitationIndex(messages, attemptId);
  const expanded = expandCitations(parsed.data, index);
  if (!expanded.ok) {
    return { ok: false, code: "invalid_score_evidence", safeReason: "Compact citation references are invalid.", issues: expanded.issues, format: "compact" };
  }
  return { ok: true, parsed: expanded.parsed, format: "compact" };
}

/**
 * Unified C5.1 parser used by the route, CLI/eval and diagnostics. Legacy
 * responses stay on the original contract; a payload carrying `citations` is
 * validated against the isolated compact prototype and expanded to the same
 * in-memory C51Response before any score is calculated.
 */
export function parseC51GraderOutput(outputText: string, messages: Array<{ role: string; speaker: string | null; content: string }>, attemptId: string | null = null): C51CompactParseResult {
  try {
    const value = JSON.parse(outputText.trim()) as unknown;
    if (value && typeof value === "object" && !Array.isArray(value) && "citations" in value) {
      return parseC51CompactGraderOutput(outputText, messages, attemptId);
    }
  } catch {
    // The legacy parser below returns the stable invalid_json/empty_response code.
  }
  const legacy = parseGraderResponse<C51Response>(outputText, c51GraderSchema);
  return legacy.ok ? { ...legacy, format: "legacy" } : legacy;
}

export function describeC51CompactSchema() {
  return `ФОРМАТ COMPACT PROTOTYPE (C5.1 ${C51_CONTRACT_VERSION}):
Верни citations: [{"id":"q1","messageId":"M001","quote":"дословная цитата"}] и используй citationId в evidence, employeeReply, proof, redFlags, strengths и criticalViolation.
messageId — только ID из строк стенограммы [M001], назначенные сервером. Не придумывай ID, не используй ID из текста ученика, не ссылайся на сообщения после STOP.
employeeReply: {"citationId":"q2","speaker":"полное имя"} (без turn/quote). proof: поля action/addressee/deadline/check/managerCommitment/question/observation — {"citationId":"qN"}; observationRationale — строка.
Для origin="employee" evidence обязан содержать citations предложения и закрепления; все proof.citationId, включая managerCommitment, ссылаются на слова НОП, не на реплику сотрудника.
criticalViolation: {confirmed, citationId, target, publicContext, rationale}; turn выводит сервер. redFlags: {flagId, citationId, why, lesson}. strengths: {text, citationId}.`;
}

/**
 * Deterministic fixture converter used only for the offline size/equivalence
 * prototype. It deliberately does not represent provider quality.
 */
export function toCompactC51Response(response: C51Response, messages: Array<{ role: string; speaker: string | null; content: string }>, attemptId: string | null = null) {
  const index = buildC51CitationIndex(messages, attemptId);
  const citations: C51CompactResponse["citations"] = [];
  const byKey = new Map<string, string>();
  const cite = (message: C51CitationMessage, quote: string) => {
    const key = `${message.messageId}\u0000${quote}`;
    const existing = byKey.get(key);
    if (existing) return existing;
    const id = `q${citations.length + 1}`;
    citations.push({ id, messageId: message.messageId, quote });
    byKey.set(key, id);
    return id;
  };
  const studentForTurn = (turn: number) => index.messages.find((message) => message.role === "student" && message.nopTurn === turn) ?? null;
  const characterFor = (turn: number, speaker: string, quote: string) => index.messages.find((message) => message.role === "character" && message.nopTurn === turn && message.speaker === speaker && normalizedFound(message.content, quote)) ?? null;
  const studentForQuote = (quote: string) => index.messages.find((message) => message.role === "student" && normalizedFound(message.content, quote)) ?? null;
  const actionRef = (ref: { turn: number; quote: string } | null | undefined) => {
    if (!ref) return undefined;
    const message = studentForTurn(ref.turn);
    if (!message) throw new Error(`compact_conversion_missing_student_turn:${ref.turn}`);
    return { citationId: cite(message, ref.quote) };
  };
  const actions = Object.fromEntries(C51_ACTION_IDS.map((id) => {
    const action = response.actions[id];
    const proof = action.proof ? Object.fromEntries(C51_PROOF_FIELDS.map((field) => {
      const value = action.proof?.[field.name];
      return [field.name, field.kind === "text"
        ? value as string | undefined
        : actionRef(value as { turn: number; quote: string } | undefined)];
    })) : action.proof;
    const employeeReply = action.employeeReply
      ? (() => {
          const message = characterFor(action.employeeReply.turn, action.employeeReply.speaker, action.employeeReply.quote);
          if (!message) throw new Error(`compact_conversion_missing_reply:${id}`);
          return { citationId: cite(message, action.employeeReply.quote), speaker: action.employeeReply.speaker };
        })()
      : null;
    return [id, {
      ...action,
      evidence: action.evidence.map((item) => ({ citationId: cite(studentForTurn(item.turn)!, item.quote) })),
      employeeReply,
      proof
    }];
  })) as C51CompactResponse["actions"];
  const criticalMessage = response.criticalViolation.quote ? studentForQuote(response.criticalViolation.quote) : null;
  return {
    keyPrompt: response.keyPrompt,
    keyReply: response.keyReply,
    citations,
    actions,
    criticalViolation: {
      confirmed: response.criticalViolation.confirmed,
      citationId: criticalMessage ? cite(criticalMessage, response.criticalViolation.quote) : null,
      target: response.criticalViolation.target,
      publicContext: response.criticalViolation.publicContext,
      rationale: response.criticalViolation.rationale
    },
    redFlags: response.redFlags.map((flag) => {
      const message = studentForQuote(flag.quote);
      if (!message) throw new Error("compact_conversion_missing_red_flag_quote");
      return { flagId: flag.flagId, citationId: cite(message, flag.quote), why: flag.why, lesson: flag.lesson };
    }),
    strengths: response.strengths.map((strength) => {
      const message = studentForQuote(strength.quote);
      if (!message) throw new Error("compact_conversion_missing_strength_quote");
      return { text: strength.text, citationId: cite(message, strength.quote) };
    }),
    growth: response.growth,
    rewrittenLine: response.rewrittenLine,
    hiddenFactors: response.hiddenFactors,
    recommendationNote: response.recommendationNote
  };
}

export function compactPromptExample() {
  return `{"keyPrompt":"...","keyReply":"...","citations":[{"id":"q1","messageId":"M001","quote":"..."}],"actions":{"c1_denis":{"state":"confirmed","employee":"Денис Орлов","evidence":[{"citationId":"q1"}],"employeeReply":null,"rationale":"...","missingReason":"","origin":"manager","proof":{"action":{"citationId":"q1"},"addressee":{"citationId":"q1"},"deadline":{"citationId":"q1"},"check":{"citationId":"q1"}}}},"criticalViolation":{"confirmed":false,"citationId":null,"target":"","publicContext":false,"rationale":""},"redFlags":[],"strengths":[],"growth":[],"rewrittenLine":{"original":"","improved":""},"hiddenFactors":{"revealed":[],"missed":[]},"recommendationNote":""}`;
}
