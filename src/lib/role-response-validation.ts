import { parseCharacterReplies, resolveSpeakerTag, type ParsedCharacterReply } from "@/lib/character-reply";

export const ROLE_RESPONSE_VALIDATION_VERSION = "4.3.5-acceptance";

export type RoleReplyContext = {
  simulationId: string;
  isStop: boolean;
  expectedSpeaker: string | null;
  speakers: string[];
};

export type RoleReplyValidation =
  | { ok: true; replies: ParsedCharacterReply[] }
  | { ok: false; code: "invalid_role_response"; userMessage: string };

export function roleResponseUserMessage(isStop: boolean) {
  return isStop
    ? "Не удалось завершить разговор. Повторите завершение"
    : "Не удалось получить корректный ответ сотрудника. Повторите отправку сообщения";
}

function fail(isStop: boolean): RoleReplyValidation {
  return { ok: false, code: "invalid_role_response", userMessage: roleResponseUserMessage(isStop) };
}

/**
 * Validates the raw model output before any tags, role markers or service
 * markers are stripped. This prevents an invalid stream from reaching the UI
 * or PostgreSQL.
 */
export function validateRoleReply(raw: string, context: RoleReplyContext): RoleReplyValidation {
  const labelNormalized = normalizeLeadingSpeakerLabel(raw, context.expectedSpeaker);
  // Models occasionally put brand/client names in square brackets as if they
  // were speaker tags. These are ordinary text, not extra characters, and must
  // not become a reason to discard an otherwise valid turn. Do not relax
  // unknown person tags (for example "[Сергей]").
  const normalized = labelNormalized.replace(
    /\[((?:Гараж|Деталь|Вектор|Восток|Автолиния|Мотор)[а-яё]*)\]/giu,
    "$1"
  );
  const trimmed = normalized.trim();
  if (!trimmed) return fail(context.isStop);

  const tags = [...trimmed.matchAll(/\[([^\]\n]{1,60})\]/gu)].map((match) => match[1]?.trim() ?? "");
  const knownTags = tags.map((tag) => resolveSpeakerTag(tag, context.speakers)).filter((speaker): speaker is string => Boolean(speaker));
  if (tags.some((tag) => !resolveSpeakerTag(tag, context.speakers))) return fail(context.isStop);

  // Role labels, turn markers and service headers are not allowed in a
  // character reply. Check the raw text before stripTurnMarkers().
  if (/(?:^|\n)\s*(?:НОП|СИСТЕМА|СЛУЖЕБНОЕ|УРОВЕНЬ СЛОЖНОСТИ)\s*:/iu.test(trimmed)) return fail(context.isStop);
  if (/\[\s*#\s*\d+\s*\]/u.test(trimmed)) return fail(context.isStop);

  const replies = parseCharacterReplies(trimmed, context.speakers).filter((reply) => reply.content.trim());
  if (!replies.length) return fail(context.isStop);

  if (context.simulationId === "c5-1") {
    if (context.isStop) {
      const unique = new Set(replies.map((reply) => reply.speaker));
      const required = new Set(context.speakers);
      if (
        replies.length !== 3 ||
        unique.size !== 3 ||
        knownTags.length !== 3 ||
        new Set(knownTags).size !== 3 ||
        replies.some((reply) => !reply.speaker || !required.has(reply.speaker)) ||
        [...required].some((speaker) => !unique.has(speaker))
      ) {
        return fail(true);
      }
      return { ok: true, replies };
    }

    if (replies.length !== 1) return fail(false);
    const reply = replies[0];
    if (!knownTags.length || reply.speaker !== context.expectedSpeaker) return fail(false);
    return { ok: true, replies };
  }

  // C3 and every single-speaker scenario: exactly one known speaker per turn.
  // An untagged reply is allowed only when the parsed fallback matches the
  // expected speaker (compatibility with the existing single-scene format).
  if (replies.length !== 1 || !replies[0].speaker) return fail(context.isStop);
  if (context.expectedSpeaker && replies[0].speaker !== context.expectedSpeaker) return fail(context.isStop);
  if (context.isStop && replies.length !== 1) return fail(true);
  return { ok: true, replies };
}

function normalizeLeadingSpeakerLabel(raw: string, expectedSpeaker: string | null) {
  if (!expectedSpeaker) return raw;
  const leading = raw.trimStart();
  if (leading.startsWith("[")) return raw;
  const full = expectedSpeaker.trim();
  const first = full.split(/\s+/)[0] ?? full;
  const escapedFull = full.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedFirst = first.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`^(?:${escapedFull}|${escapedFirst})\\s*(?::|—|–|-)\\s*`, "iu");
  if (!pattern.test(leading)) return raw;
  return leading.replace(pattern, `[${first}] `);
}
