export function parseCharacterReply(content: string, speakers: string[]) {
  const match = content.match(/^\s*(?:\[([^\]\n]+)\]|([^:\n]{2,80}):)\s*/);
  const namedSpeaker = match?.[1]?.trim() || match?.[2]?.trim();
  const speaker = namedSpeaker && speakers.includes(namedSpeaker) ? namedSpeaker : speakers[0] || null;

  return {
    speaker,
    content: namedSpeaker && speakers.includes(namedSpeaker) ? content.slice(match![0].length).trim() : content.trim()
  };
}
