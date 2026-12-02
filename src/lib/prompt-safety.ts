function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function sanitizeForTranscript(value: string, speakers: string[] = []) {
  const withoutTags = value.replace(/<\s*\/?\s*transcript\s*>/gi, "[transcript]");
  const labels = ["НОП", "СИСТЕМА", ...speakers].filter(Boolean);
  if (!labels.length) {
    return withoutTags;
  }
  const labelPattern = new RegExp(`^(\\s*)(${labels.map(escapeRegExp).join("|")})\\s*:`, "iu");
  return withoutTags
    .split(/\r?\n/)
    .map((line) => line.replace(labelPattern, "$1» $2:"))
    .join("\n");
}
