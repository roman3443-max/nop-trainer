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
  if (normalizedQuote.length < 12) {
    return false;
  }
  return studentMessages.some((message) => normalizeEvidenceText(message).includes(normalizedQuote));
}
