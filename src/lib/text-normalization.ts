const quoteMarks = /[«»„“”"']/g;
const dashMarks = /[‐‑‒–—―]/g;
const ellipsis = /…/g;

export function normalizeEvidenceText(value: string) {
  return value
    .toLocaleLowerCase("ru-RU")
    .replace(/ё/g, "е")
    .replace(quoteMarks, "")
    .replace(dashMarks, "-")
    .replace(ellipsis, "...")
    .replace(/\s+/g, " ")
    .trim();
}

export function quoteAppearsInStudentMessages(quote: string, studentMessages: string[]) {
  const normalizedQuote = normalizeEvidenceText(quote);
  const messages = studentMessages.map(normalizeEvidenceText);
  if (normalizedQuote.length < 12) {
    return false;
  }
  if (messages.some((message) => message.includes(normalizedQuote))) {
    return true;
  }

  if (!/(?:\.\.\.|…)+/.test(quote)) {
    return false;
  }

  const parts = quote
    .split(/(?:\.\.\.|…)+/)
    .map(normalizeEvidenceText)
    .filter(Boolean);
  const hasEnoughParts = parts.length >= 2 || (parts.length === 1 && parts[0].length >= 12);
  if (!hasEnoughParts || parts.some((part) => part.length < 8)) {
    return false;
  }
  return parts.every((part) => messages.some((message) => message.includes(part)));
}
