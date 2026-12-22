import { normalizeEvidenceText } from "@/lib/text-normalization";
import type { c51GraderSchema } from "@/lib/grading/c51-schema";
import { buildC51MessageIndex } from "@/lib/grading/c51-index";

type C51Response = ReturnType<typeof c51GraderSchema.parse>;
type Message = { role: string; speaker: string | null; content: string; turn: number };
type ProofRef = { turn: number; quote: string };

const actionCue = /(провер|занес|внес|свер|запрос|покаж|подготов|сдела|позвон|уточн|напиш|выясн|обсуд|зафиксир|закреп|отправ|собер|пришл|планир|договор|займ|возьм|подключ|согласу|назнач|постав|подтверд|разбер|сравн)/i;
const checkCue = /(сверю|сверим|сверь|сверьте|проверю|проверим|проверишь|проверь|проверьте|покажешь|покажу|покажем|запросишь|запрошу|запросим|пришли|пришлите|пришлешь|пришлю|пришлем|посмотрю|посмотрим|увидим|отчитаюсь|отчитаешься|сравню|сравним|контроль|проверка)/i;
const cancelCue = /(отменя|отмени|отменить|отмен[её]н|не\s+делай|ничего\s+делать\s+не\s+нужно|не\s+нужно|не\s+требуется|снимаю\s+поручение|передумал|отказываюсь|отказываю|отказывается|отказ\s+от\s+поручения)/i;
const pastCue = /(вчера|ранее|до\s+этого|на\s+прошлой\s+неделе|обещал[аи]?|должен\s+был|должна\s+была|что\s+(получилось|вышло|удалось)|как\s+прошло|напоминаю|напомнил)/i;
const futureTimeCue = /(завтра|послезавтра|сегодня|через\s+\d+|в\s+течение\s+\d+|следующ(?:его|ий|ем)\s+(?:рабочего\s+)?(?:дня|день|недели|неделю|месяца|месяц)|на\s+следующей\s+неделе|(?:к|до)\s+\d{1,2}(?::\d{2})?|(?:к|до)\s+[а-яё]+\s+час(?:ам|а|ов)?|(?:к|до)\s+(?:обеду|вечеру|утру|концу\s+дня|концу\s+недели|конца\s+дня|конца\s+недели|обеда|вечера|утра)|в\s+(?:понедельник|вторник|среду|четверг|пятницу|субботу|воскресенье))/i;
const workplaceCue = /(на\s+рабочем\s+месте|на\s+месте|в\s+поле|при\s+проверке|у\s+клиента|вживую|лично|в\s+процессе\s+работы|на\s+практике|в\s+работе|на\s+выезде|рядом)/i;
const observationCue = /(сяду|послушаю|пойду|пойдём|посмотрю|проверю|приду|зайду|встану|поеду|присоединюсь|останусь|буду\s+(?:наблюдать|смотреть|слушать)|покажешь|покажу|покажем|понаблюдаю|выясню)/i;
const questionCue = /(как|каким\s+образом)/i;
const groupAllCue = /(все\s+трое|все\s+три|трое|каждый\s+из\s+тр[её]х|все\s+вместе|вся\s+команда|команда|все\s+сотрудники)/i;
const negationCue = /(?:^|[\s,;:])не\s+(?:буду|стану|могу|согласен|согласна|готов|готова|сделаю|возьму|приду|пойду|позвоню|внесу|запишу|подготовлю|покажу|пришлю)|отказываюсь|отказываю|не\s+хочу/i;
const proposalCue = /(?:могу|можем|предлаг|давай|давайте|возьм|беру|сам|сама|готова|готов|хочу|разрешите|можно\s+я|уточню|выясню|внесу|занесу|сделаю|проверю|позвоню|покажу|запрошу|сверю|подготовлю|отправлю|пришлю|приду|пойду)(?![а-яё])/i;
const commitmentCue = /(закреп|согласен|согласна|подтвержда|принято|фиксирую|беру\s+на\s+себя|договорились|согласовано)/i;
const tokenStopwords = new Set([
  "завтра", "сегодня", "послезавтра", "через", "течение", "следующего", "следующей",
  "рабочего", "дня", "день", "недели", "неделю", "месяца", "месяц", "карточку",
  "карточка", "запись", "запишу", "проверю", "проверим", "проверка", "сверю",
  "сверим", "покажешь", "покажу", "покажем", "сделаю", "сделать", "внести",
  "внесу", "могу", "можно", "нужно", "надо", "будет", "буду", "это", "для",
  "как", "что", "чтобы", "если", "при", "после", "перед", "между", "уже",
  "еще", "ещё", "сам", "сама", "они", "она", "его", "ее", "её"
]);

function textOf(message: Message | null | undefined) {
  return normalizeEvidenceText(message?.content ?? "");
}
export function studentEntry(messages: Message[], turn: number) {
  const list = messages.map((message, index) => ({ message, index })).filter(({ message }) => message.role === "student");
  return list[turn - 1] ?? null;
}
export function studentText(messages: Message[], turn: number) {
  return textOf(studentEntry(messages, turn)?.message);
}
function firstName(value: string) {
  return value.trim().split(/\s+/)[0] ?? "";
}
function sentences(text: string) {
  return text.split(/(?<=[.!?])\s+/).map((part) => part.trim()).filter(Boolean);
}
function isDirective(sentence: string) {
  return actionCue.test(sentence) &&
    !cancelCue.test(sentence) &&
    !pastCue.test(sentence) &&
    !/(?:^|[\s,;:])не\s+/i.test(sentence);
}
export function actionInstruction(text: string, speakers: string[]) {
  let current: string[] = [];
  for (const sentence of sentences(text)) {
    const match = actionCue.exec(sentence);
    const prefix = match ? sentence.slice(0, match.index) : sentence;
    const explicit = recipients(prefix, speakers);
    if (explicit.length) current = explicit;
    if (isDirective(sentence)) return { sentence, addressees: current };
  }
  return null;
}
export function quotedExample(text: string, speakers: string[]) {
  const quoted = [...text.matchAll(/[«"„][^»"“]+[»"“]/g)].map((match) => match[0]);
  if (!quoted.some((part) => actionCue.test(part))) return false;
  if (!/(пример|например|цитат|не\s+задание|образец|была\s+только\s+примером)/i.test(text)) return false;
  const outside = text.replace(/[«"„][^»"“]+[»"“]/g, " ");
  return !actionInstruction(outside, speakers);
}
export function recipients(text: string, speakers: string[]) {
  const normalized = normalizeEvidenceText(text);
  const found = speakers.filter((speaker) => normalized.includes(normalizeEvidenceText(firstName(speaker))));
  if (groupAllCue.test(normalized) || found.length >= 3) return speakers;
  return found;
}
function addsEmployee(text: string, expected: string, speakers: string[]) {
  return recipients(text, speakers).includes(expected);
}

function tokenStems(text: string) {
  return normalizeEvidenceText(text)
    .split(/[^a-zа-яё0-9]+/i)
    .filter((token) => token.length >= 3 && !/^\d+$/.test(token) && !tokenStopwords.has(token))
    .map((token) => token.slice(0, 5));
}

function sharedSignificantToken(a: string, b: string) {
  const left = new Set(tokenStems(a));
  return tokenStems(b).some((token) => left.has(token));
}

export type C51ProposalState = "none" | "initiative" | "negated" | "after_stop" | "subject_mismatch";

export function c6ProposalState(
  action: Pick<C51Response["actions"]["c6_denis"], "employeeReply" | "proof">,
  messages: Message[],
  speakers: string[],
  expected: string
): C51ProposalState {
  const reply = action.employeeReply;
  const proof = action.proof;
  if (!proof?.action) return "none";
  const index = buildC51MessageIndex(messages);
  const actionText = textOf(studentEntry(messages, proof.action.turn)?.message);
  if (!commitmentCue.test(actionText)) return "none";
  const candidates: Array<{ turn: number; text: string; afterStop: boolean }> = [];
  if (reply) candidates.push({
    turn: reply.turn,
    text: normalizeEvidenceText(reply.quote),
    afterStop: index.characters.some((character) => character.speaker === reply.speaker
      && character.message.afterStop
      && normalizeEvidenceText(character.message.content).includes(normalizeEvidenceText(reply.quote)))
  });
  for (const character of index.characters) {
    if (character.message.afterStop || character.speaker !== expected || character.nopTurn === null) continue;
    candidates.push({ turn: character.nopTurn, text: normalizeEvidenceText(character.message.content), afterStop: false });
  }
  let sawNegated = false;
  let sawAfterStop = false;
  let sawSubjectMismatch = false;
  for (const candidate of candidates) {
    if (candidate.afterStop) {
      sawAfterStop = true;
      continue;
    }
    if (cancelCue.test(candidate.text) || negationCue.test(candidate.text)) {
      sawNegated = true;
      continue;
    }
    if (!actionCue.test(candidate.text) || !proposalCue.test(candidate.text)) continue;
    if (candidate.turn >= proof.action.turn) continue;
    if (proof.action.turn - candidate.turn > 2) continue;
    const priorAssignment = index.students.some(({ turn, message }) => {
      if (turn > candidate.turn) return false;
      const instruction = actionInstruction(message.content, speakers);
      return Boolean(instruction && instruction.addressees.includes(expected) && sharedSignificantToken(instruction.sentence, candidate.text));
    });
    if (priorAssignment) continue;
    if (!sharedSignificantToken(candidate.text, actionText)) {
      sawSubjectMismatch = true;
      continue;
    }
    return "initiative";
  }
  if (sawNegated) return "negated";
  if (sawAfterStop) return "after_stop";
  if (sawSubjectMismatch) return "subject_mismatch";
  return "none";
}

export function c6EmployeeProofIssue(
  action: C51Response["actions"]["c6_denis"],
  messages: Message[],
  speakers: string[],
  expected: string
): string | null {
  const proof = action.proof;
  if (!proof) return "proof_missing";
  if (action.origin !== "manager" && action.origin !== "employee") return "origin_missing";
  if (!proof.action || !proof.deadline || !proof.check) return "proof_missing";

  const actionText = textOf(studentEntry(messages, proof.action.turn)?.message);
  if (!actionText) return "action_turn_missing";
  if (quotedExample(actionText, speakers)) return "review:quoted_example";
  if (cancelCue.test(actionText)) return "review:cancelled";
  if (pastCue.test(actionText)) return "review:past_report";
  const instruction = actionInstruction(actionText, speakers);
  if (!instruction) return "no_active_instruction";
  if (!instruction.addressees.includes(expected)) return "review:addressee_scope";

  const deadlineText = textOf(studentEntry(messages, proof.deadline.turn)?.message);
  if (!futureTimeCue.test(deadlineText)) return "deadline_not_future";
  if (!addsEmployee(deadlineText, expected, speakers)) return "deadline_scope";

  const checkText = textOf(studentEntry(messages, proof.check.turn)?.message);
  if (!checkCue.test(checkText)) return "check_missing";
  if (!addsEmployee(checkText, expected, speakers)) return "check_scope";

  const proposal = c6ProposalState(action, messages, speakers, expected);
  if (proposal === "after_stop") return "review:employee_proposal_after_stop";
  if (proposal === "negated") return "review:employee_proposal_negated";
  if (proposal === "subject_mismatch") return "review:initiative_subject_mismatch";
  if (action.origin === "manager" && proposal === "initiative") return "review:manager_origin_conflict";

  if (action.origin === "employee") {
    if (!action.employeeReply) return "employee_proposal_missing";
    if (!proof.managerCommitment) return "manager_commitment_missing";
    if (proof.managerCommitment.turn <= action.employeeReply.turn) return "manager_commitment_not_following";
    if (!action.evidence.some((item) => item.turn === proof.managerCommitment!.turn)) return "manager_commitment_evidence_missing";
    const commitmentText = textOf(studentEntry(messages, proof.managerCommitment.turn)?.message);
    if (cancelCue.test(commitmentText) || negationCue.test(commitmentText)) return "review:cancelled";
    if (!addsEmployee(commitmentText, expected, speakers)) return "review:addressee_scope";
    if (!actionCue.test(commitmentText)) return "manager_commitment_role";
    if (proposal === "none" && action.employeeReply) return "review:employee_initiative_unclear";
    if (!sharedSignificantToken(action.employeeReply.quote, commitmentText)) return "review:initiative_subject_mismatch";
  }
  return null;
}

export function c6GembaIssue(action: C51Response["actions"]["c6_gemba"], messages: Message[]): string | null {
  const proof = action.proof;
  if (!proof) return "proof_missing";
  if (!proof.question || !proof.observation || !proof.observationRationale?.trim()) return "gemba_proof_incomplete";
  const questionText = textOf(studentEntry(messages, proof.question.turn)?.message);
  const observationText = textOf(studentEntry(messages, proof.observation.turn)?.message);
  if (!/\?/.test(proof.question.quote) && !/\?/.test(questionText)) return "gemba_question_role";
  if (!observationCue.test(observationText)) return "gemba_observation_role";
  if (!workplaceCue.test(observationText) && !questionCue.test(questionText)) return "gemba_observation_role";
  return null;
}

export function c3DiagnosisIssue(action: { state: string; evidence: Array<{ quote: string }> }): string | null {
  if (action.state !== "confirmed" || !action.evidence.length) return null;
  const evidenceText = normalizeEvidenceText(action.evidence.map((item) => item.quote).join(" "));
  if (!/(позиц|аналог|дат|срок|выясн|уточн)/i.test(evidenceText)) return "review:c3_rubric_insufficient";
  return null;
}

export function hasLaterCancellation(messages: Message[], expected: string, speakers: string[], proof: C51Response["actions"]["c6_denis"]["proof"]) {
  const actionTurn = proof?.action?.turn ?? 0;
  const students = messages.filter((message) => message.role === "student");
  for (const message of students) {
    const turn = students.indexOf(message) + 1;
    if (turn <= actionTurn) continue;
    const text = textOf(message);
    if (cancelCue.test(text) && addsEmployee(text, expected, speakers)) {
      const laterDirective = students.slice(turn).some((later) => isDirective(textOf(later)) && addsEmployee(textOf(later), expected, speakers));
      if (!laterDirective) return true;
    }
  }
  return false;
}
