const MAX_LINES = 20;
const MAX_LINE_LENGTH = 300;

/** Splits page text into lines, and long paragraphs into sentences. */
function pieces(text: string): string[] {
  return text
    .split(/\n+/)
    .flatMap((line) => (line.length > MAX_LINE_LENGTH ? line.split(/(?<=[.!?])\s+/) : [line]))
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
}

function missingFrom(lines: string[], other: string[]): string[] {
  const known = new Set(other);
  return [...new Set(lines.filter((line) => !known.has(line)))];
}

const cut = (lines: string[]) =>
  lines.slice(0, MAX_LINES).map((l) => (l.length > MAX_LINE_LENGTH ? `${l.slice(0, MAX_LINE_LENGTH)}…` : l));

const count = (n: number, what: string) => `${n} ${n === 1 ? "line" : "lines"} ${what}`;

/** Lines that are only in the new text, and lines that are only in the old one. */
export function diffText(before: string, after: string): { added: string[]; removed: string[]; summary: string } {
  const a = pieces(before);
  const b = pieces(after);
  const added = missingFrom(b, a);
  const removed = missingFrom(a, b);
  const parts = [added.length && count(added.length, "added"), removed.length && count(removed.length, "removed")].filter(Boolean);
  return { added: cut(added), removed: cut(removed), summary: parts.length ? `${parts.join(", ")}.` : "The order of the text changed." };
}
