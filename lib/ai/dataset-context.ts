import { queryTerms, rankPassages } from "./text-search";

type Row = Record<string, unknown>;

const MAX_COLUMNS = 40;
const MAX_CELL = 160;

const isMissing = (v: unknown) => v === null || v === undefined || (typeof v === "string" && !v.trim());
const round = (n: number) => Number(n.toPrecision(6));

function cell(value: unknown): string {
  const text = typeof value === "string" ? value : JSON.stringify(value) ?? "";
  return text.length > MAX_CELL ? `${text.slice(0, MAX_CELL)}…` : text;
}

/** Saved rows of a dataset, or null when the stored data is not a list of objects. */
export function parseDatasetRows(dataJson: string): Row[] | null {
  try {
    const rows: unknown = JSON.parse(dataJson);
    if (!Array.isArray(rows)) return null;
    return rows.filter((r): r is Row => !!r && typeof r === "object" && !Array.isArray(r));
  } catch {
    return null;
  }
}

/** Column types, missing values, ranges and duplicates, computed from every row. */
export function describeDataset(rows: Row[]): string {
  const columns = Array.from(new Set(rows.flatMap((r) => Object.keys(r))));
  const duplicates = rows.length - new Set(rows.map((r) => JSON.stringify(r))).size;
  const lines = columns.slice(0, MAX_COLUMNS).map((name) => {
    const values = rows.map((r) => r[name]).filter((v) => !isMissing(v));
    const types = Array.from(new Set(values.map((v) => (Array.isArray(v) ? "array" : typeof v))));
    const parts = [
      types.join("/") || "always empty",
      `${rows.length - values.length} missing`,
      `${new Set(values.map((v) => JSON.stringify(v))).size} distinct`,
    ];
    const numbers = values.filter((v): v is number => typeof v === "number");
    if (numbers.length > 0 && numbers.length === values.length) {
      const min = numbers.reduce((a, b) => Math.min(a, b));
      const max = numbers.reduce((a, b) => Math.max(a, b));
      parts.push(`min ${min}`, `max ${max}`, `mean ${round(numbers.reduce((a, b) => a + b, 0) / numbers.length)}`);
    }
    return `- ${name}: ${parts.join(", ")}`;
  });
  if (columns.length > MAX_COLUMNS) lines.push(`- (${columns.length - MAX_COLUMNS} more columns not listed)`);
  return `Rows: ${rows.length}\nExact duplicate rows: ${duplicates}\nColumns:\n${lines.join("\n")}`;
}

/** The rows that best match the question, then the first rows, up to a size limit. Row numbers start at 1. */
export function selectRows(
  rows: Row[],
  question: string,
  maxChars: number
): { lines: { row: number; text: string }[]; matched: number } {
  const texts = rows.map((r) =>
    Object.entries(r)
      .filter(([, v]) => !isMissing(v))
      .slice(0, MAX_COLUMNS)
      .map(([k, v]) => `${k}: ${cell(v)}`)
      .join(" | ")
  );
  // Rank on values only: every row contains the column names.
  const values = rows.map((r) => Object.values(r).filter((v) => !isMissing(v)).map(cell).join(" "));
  const matches =
    queryTerms(question).length > 0
      ? rankPassages(question, values).filter((r) => r.keywordCoverage > 0).map((r) => r.index)
      : [];
  const order = Array.from(new Set([...matches, ...rows.slice(0, 20).map((_, i) => i)]));

  const chosen: number[] = [];
  let used = 0;
  for (const i of order) {
    if (used + texts[i].length > maxChars) break;
    used += texts[i].length;
    chosen.push(i);
  }
  return {
    lines: chosen.sort((a, b) => a - b).map((i) => ({ row: i + 1, text: texts[i] })),
    matched: matches.length,
  };
}
