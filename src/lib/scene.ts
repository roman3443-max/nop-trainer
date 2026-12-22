import type { Character } from "@/lib/types";

export type SceneParticipant = {
  name: string;
  role: string;
  speaksFirst: boolean;
};

function normalize(value: string) {
  return value.toLocaleLowerCase("ru-RU").replace(/ё/g, "е").trim();
}

function matchSpeaker(tag: string, speakers: string[]) {
  const normalizedTag = normalize(tag);
  return speakers.find((speaker) => normalize(speaker).startsWith(normalizedTag));
}

export function getSceneParticipants(speakers: string[], firstLine: string, characters: Character[]) {
  const roleByName = new Map(characters.map((character) => [character.name, character.role]));
  const tags = [...firstLine.matchAll(/\[([^\]]+)\]/g)]
    .map((match) => match[1].trim())
    .filter(Boolean);
  const turnOrder = tags
    .map((tag) => matchSpeaker(tag, speakers))
    .filter((speaker): speaker is string => Boolean(speaker))
    .filter((speaker, index, list) => list.indexOf(speaker) === index);

  if (!turnOrder.length && firstLine.trim() && speakers[0]) {
    turnOrder.push(speakers[0]);
  }

  const participants: SceneParticipant[] = speakers.map((name) => ({
    name,
    role: roleByName.get(name) ?? "Персонаж",
    speaksFirst: name === turnOrder[0]
  }));

  return { participants, turnOrder };
}
