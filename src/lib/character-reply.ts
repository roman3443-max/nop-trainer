export type ParsedCharacterReply = {
  speaker: string | null;
  content: string;
};

function normalizeSpeakerName(value: string) {
  return value
    .toLocaleLowerCase("ru-RU")
    .replace(/ё/g, "е")
    // Models sometimes write one Latin homoglyph inside a Russian name, for
    // example [Nаталья]. Normalize Latin lookalikes for speaker-tag matching.
    .replace(/[a-z]/g, (ch) => LATIN_TO_CYRILLIC[ch] ?? ch)
    .replace(/\s+/g, " ")
    .trim();
}

const LATIN_TO_CYRILLIC: Record<string, string> = {
  a: "а", b: "в", c: "с", d: "д", e: "е", f: "ф", g: "г", h: "н", i: "и", j: "й",
  k: "к", l: "л", m: "м", n: "н", o: "о", p: "р", q: "к", r: "р", s: "с", t: "т",
  u: "и", v: "в", w: "в", x: "х", y: "у", z: "з"
};

function cleanSegmentContent(value: string) {
  return value.replace(/^[\s:;,.\-–—]+/, "").trim();
}

function stripSpeakerPrefix(value: string, speaker: string | null, speakers: string[]) {
  if (!speaker) return value;
  const match = value.match(/^([^:\n]{1,60}):\s*(.+)$/s);
  if (!match) return value;
  const candidate = match[1]?.trim() ?? "";
  if (resolveSpeakerTag(candidate, speakers) !== speaker) return value;
  return match[2]!.trim();
}

export function resolveSpeakerTag(tag: string, speakers: string[]) {
  return buildSpeakerLookup(speakers).get(normalizeSpeakerName(tag)) ?? null;
}

/**
 * Finds the last speaker explicitly addressed in the dialogue. If the latest
 * student turn doesn't name anyone, the previous addressed person is kept.
 */
export type AddressedSpeakerOptions = {
  fallback?: string | null;
  resetToFallbackWhenUnnamed?: boolean;
  /** C3: only an explicit [Наталья] tag switches away from the primary speaker. */
  requireExplicitTag?: boolean;
};

function normalizeForMatch(value: string) {
  return value.toLocaleLowerCase("ru-RU").replace(/ё/g, "е").replace(/a/g, "а");
}

function findExplicitSpeaker(text: string, speakers: string[]) {
  let found: string | null = null;
  for (const match of text.matchAll(/\[([^\]\n]{1,60})\]/gu)) {
    const candidate = match[1]?.trim();
    const resolved = candidate ? resolveSpeakerTag(candidate, speakers) : null;
    if (resolved) found = resolved;
  }
  return found;
}

function maskQuotedText(text: string) {
  return text
    .replace(/«[^»]*»/gs, (value) => " ".repeat(value.length))
    .replace(/„[^“”]*[“”]/gs, (value) => " ".repeat(value.length))
    .replace(/"[^"]*"/gs, (value) => " ".repeat(value.length))
    .replace(/“[^”]*”/gs, (value) => " ".repeat(value.length))
    .replace(/`[^`]*`/gs, (value) => " ".repeat(value.length))
    .replace(/\([^)]*\)/gs, (value) => " ".repeat(value.length));
}

/**
 * A name without a comma can still be a direct address in live speech:
 * «Ирина продолжай», «денис стоп, ирина продолжай», «Теперь Артем расскажи».
 * These are imperative/address continuations, not subject-predicate mentions
 * such as «что Ирина сообщила» or «Ирина ответила?».
 */
const vocativeCue = /^(?:продолжай|продолжите|расскажи|расскажите|уточни|уточните|тебе\s+слово|вам\s+слово|слово|стоп|подожди|подождите|давай|давайте|начинай|начни|начинайте|говори|говорите|ответь|ответьте|объясни|объясните|покажи|покажите|скажи|скажите|подумай|подумайте|посмотри|посмотрите|проверь|проверьте|свяжись|свяжитесь|звони|звоните|иди|идите|работай|работайте|слушай|слушайте|внимание|пожалуйста|ты|тебе|вы|вам)(?=$|[\s,.;:!?…—–-])/u;

/**
 * A direct address names the addressee as a vocative, not every occurrence of
 * the name. Names inside quotes, parentheses and product labels such as
 * "Ирина-2" are ignored. The last unambiguous vocative wins.
 */
function findDirectSpeaker(text: string, speakers: string[], lookup: Map<string, string>) {
  const masked = normalizeForMatch(maskQuotedText(text));
  const aliases = [...lookup.keys()].sort((left, right) => right.length - left.length);
  let best: { speaker: string; index: number } | null = null;
  for (const alias of aliases) {
    const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "gu");
    for (const match of masked.matchAll(pattern)) {
      const end = (match.index ?? 0) + match[0].length;
      const after = masked.slice(end);
      // «Ирина-2» and similar product labels are not addresses.
      if (/^[-\u2011\u2013\u2014]/.test(after) && /^[-\u2011\u2013\u2014]\s*[\p{L}\p{N}]/u.test(after)) {
        continue;
      }
      // A vocative is separated by punctuation or ends the utterance, or is
      // followed by an imperative/address cue in natural live speech.
      const afterTrimmed = after.trimStart();
      const punctuationBoundary = !afterTrimmed || /^[.,;:!?…—–-]/.test(afterTrimmed);
      if (!punctuationBoundary && !vocativeCue.test(afterTrimmed)) {
        continue;
      }
      const speaker = lookup.get(alias);
      if (speaker && (!best || (match.index ?? 0) > best.index)) {
        best = { speaker, index: match.index ?? 0 };
      }
    }
  }
  return best?.speaker ?? null;
}

export function resolveAddressedSpeaker(
  studentMessages: string[],
  speakers: string[],
  options: AddressedSpeakerOptions = {}
) {
  const latest = studentMessages.at(-1) ?? "";
  if (options.requireExplicitTag) {
    // C3: plain mentions, including «Наталья в курсе...», never switch the
    // speaker. After a tagged answer the next untagged turn returns to Olga.
    return findExplicitSpeaker(latest, speakers) ?? options.fallback ?? null;
  }
  if (options.resetToFallbackWhenUnnamed) {
    return findExplicitSpeaker(latest, speakers)
      ?? findDirectSpeaker(latest, speakers, buildSpeakerLookup(speakers))
      ?? options.fallback
      ?? null;
  }
  let active: string | null = null;
  for (const message of studentMessages) {
    const explicit = findExplicitSpeaker(message, speakers);
    if (explicit) {
      active = explicit;
      continue;
    }
    const direct = findDirectSpeaker(message, speakers, buildSpeakerLookup(speakers));
    if (direct) active = direct;
  }
  return active ?? options.fallback ?? null;
}

/** Speaker named in the text itself: explicit [tag] or a direct address. */
export function detectDirectAddressee(text: string, speakers: string[]) {
  return findExplicitSpeaker(text, speakers)
    ?? findDirectSpeaker(text, speakers, buildSpeakerLookup(speakers));
}

function buildSpeakerLookup(speakers: string[]) {
  const lookup = new Map<string, string>();
  for (const speaker of speakers) {
    const full = normalizeSpeakerName(speaker);
    if (!full) {
      continue;
    }
    lookup.set(full, speaker);
    const parts = full.split(" ").filter(Boolean);
    if (parts[0]) {
      lookup.set(parts[0], speaker);
      const nickname = { ольга: "оля", наталья: "наташа" }[parts[0] as "ольга" | "наталья"];
      if (nickname) {
        lookup.set(nickname, speaker);
      }
    }
    if (parts.length > 1) {
      lookup.set(parts[parts.length - 1], speaker);
      lookup.set(parts.slice(0, 2).join(" "), speaker);
    }
  }
  return lookup;
}

/**
 * Splits a model response into one message per declared speaker.
 *
 * C5.1 can answer with several `[Имя]` blocks in one stream, and C3 uses the
 * short tag `[Наталья]` while the public speaker list contains the full name.
 */
export function parseCharacterReplies(content: string, speakers: string[]): ParsedCharacterReply[] {
  const trimmed = content.trim();
  if (!trimmed) {
    return [];
  }

  const fallback = speakers[0] ?? null;
  const marker = /\[([^\]\n]{1,60})\]/g;
  const segments: ParsedCharacterReply[] = [];
  let currentSpeaker: string | null = fallback;
  let cursor = 0;
  let foundSpeaker = false;
  let sawBracket = false;

  for (const match of trimmed.matchAll(marker)) {
    const candidate = match[1]?.trim();
    if (!candidate) {
      continue;
    }
    sawBracket = true;
    const resolved = resolveSpeakerTag(candidate, speakers);
    if (!resolved) {
      continue;
    }

    foundSpeaker = true;
    const index = match.index ?? 0;
    const before = cleanSegmentContent(trimmed.slice(cursor, index));
    if (before) {
      segments.push({ speaker: currentSpeaker, content: stripSpeakerPrefix(before, currentSpeaker, speakers) });
    }
    currentSpeaker = resolved;
    cursor = index + match[0].length;
  }

  if (!foundSpeaker) {
    // Неизвестный тег не должен приписывать реплику первому сотруднику.
    return [{ speaker: sawBracket ? null : fallback, content: stripSpeakerPrefix(trimmed, fallback, speakers) }];
  }

  const tail = cleanSegmentContent(trimmed.slice(cursor));
  if (tail) {
    segments.push({ speaker: currentSpeaker, content: stripSpeakerPrefix(tail, currentSpeaker, speakers) });
  }

  return segments.length ? segments : [{ speaker: currentSpeaker, content: "" }];
}

export function parseCharacterReply(content: string, speakers: string[]): ParsedCharacterReply {
  const [first] = parseCharacterReplies(content, speakers);
  return first ?? { speaker: speakers[0] ?? null, content: content.trim() };
}
