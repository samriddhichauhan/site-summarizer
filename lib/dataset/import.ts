import type { DatasetRow } from "./table";

function splitCsv(text: string): string[][] {
  const lines: string[][] = [];
  let line: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') cell += text[i++];
      else quoted = false;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === ",") {
      line.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      lines.push([...line, cell]);
      line = [];
      cell = "";
    } else cell += ch;
  }
  if (quoted) throw new Error("A quoted CSV value is not closed.");
  if (cell !== "" || line.length > 0) lines.push([...line, cell]);
  return lines.filter((l) => l.some((c) => c.trim() !== ""));
}

/** Numbers only when writing them back gives the same text, so "007" and phone numbers stay text. */
const csvValue = (text: string) => (text === "" ? null : text.trim() !== "" && String(Number(text)) === text ? Number(text) : text);

function parseCsv(text: string): DatasetRow[] {
  const [header, ...lines] = splitCsv(text);
  if (!header || lines.length === 0) throw new Error("The CSV needs a line with column names and at least one row.");
  const names = new Set<string>();
  const columns = header.map((raw, i) => {
    const base = raw.trim() || `column ${i + 1}`;
    let name = base;
    for (let n = 2; names.has(name); n++) name = `${base} ${n}`;
    names.add(name);
    return name;
  });
  return lines.map((line) => Object.fromEntries(columns.map((c, i) => [c, csvValue(line[i] ?? "")])));
}

function asRows(value: unknown): DatasetRow[] {
  const list = Array.isArray(value) ? value : [value];
  if (list.length === 0) throw new Error("The list is empty.");
  return list.map((row) => (typeof row === "object" && row !== null && !Array.isArray(row) ? (row as DatasetRow) : { value: row }));
}

/** Reads a JSON list, JSON Lines or CSV with a header line. Throws an Error that says what is wrong. */
export function parseTable(input: string): DatasetRow[] {
  const text = input.replace(/^\uFEFF/, "").trim();
  if (!text) throw new Error("There is no data to import.");
  if (!/^[[{]/.test(text)) return parseCsv(text);
  try {
    return asRows(JSON.parse(text));
  } catch {
    return text.split(/\r?\n/).filter((l) => l.trim()).flatMap((line, i) => {
      try {
        return asRows(JSON.parse(line));
      } catch {
        throw new Error(text.startsWith("[") ? "This is not valid JSON." : `Line ${i + 1} is not valid JSON.`);
      }
    });
  }
}
