export type ParsedCharacterReply = {
  speaker: string | null;
  content: string;
};

function normalizeSpeakerName(value: string) {
  return value
    .toLocaleLowerCase("ru-RU")
    .replace(/ё/g, "е")
    .replace(/\s+/g, " ")
    .trim();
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
  const lookup = buildSpeakerLookup(speakers);
  const marker = /\[([^\]\n]{1,60})\]/g;
  const segments: ParsedCharacterReply[] = [];
  let currentSpeaker: string | null = fallback;
  let cursor = 0;
  let foundSpeaker = false;

  for (const match of trimmed.matchAll(marker)) {
    const candidate = match[1]?.trim();
    if (!candidate) {
      continue;
    }
    const resolved = lookup.get(normalizeSpeakerName(candidate));
    if (!resolved) {
      continue;
    }

    foundSpeaker = true;
    const index = match.index ?? 0;
    const before = trimmed.slice(cursor, index).trim();
    if (before) {
      segments.push({ speaker: currentSpeaker, content: before });
    }
    currentSpeaker = resolved;
    cursor = index + match[0].length;
  }

  if (!foundSpeaker) {
    return [{ speaker: fallback, content: trimmed }];
  }

  const tail = trimmed.slice(cursor).trim();
  if (tail) {
    segments.push({ speaker: currentSpeaker, content: tail });
  }

  return segments.length ? segments : [{ speaker: currentSpeaker, content: "" }];
}

export function parseCharacterReply(content: string, speakers: string[]): ParsedCharacterReply {
  const [first] = parseCharacterReplies(content, speakers);
  return first ?? { speaker: speakers[0] ?? null, content: content.trim() };
}
