import { cellText, columnsOf, isEmptyCell, type DatasetRow } from "./table";

export const EXPORT_FORMATS = {
  csv: { label: "CSV", hint: "Spreadsheets and databases", extension: "csv", type: "text/csv;charset=utf-8" },
  excel: { label: "CSV for Excel", hint: "Opens in Excel with the right characters", extension: "csv", type: "text/csv;charset=utf-8" },
  json: { label: "JSON", hint: "A list of records", extension: "json", type: "application/json" },
  jsonl: { label: "JSON Lines", hint: "One record per line, for AI training", extension: "jsonl", type: "application/jsonl" },
  sql: { label: "SQL", hint: "CREATE TABLE and INSERT statements", extension: "sql", type: "application/sql" },
  schema: { label: "JSON with column types", hint: "For loading into pandas or converting to Parquet", extension: "schema.json", type: "application/json" },
} as const;

export type ExportFormat = keyof typeof EXPORT_FORMATS;

type ColumnType = "number" | "boolean" | "json" | "string";

/** The type all values of a column share; "string" when they differ. */
function columnType(rows: DatasetRow[], column: string): ColumnType {
  let found: ColumnType | null = null;
  for (const row of rows) {
    const value = row[column];
    if (value === null || value === undefined) continue;
    const type: ColumnType =
      typeof value === "number" || typeof value === "boolean" ? (typeof value as ColumnType) : typeof value === "object" ? "json" : "string";
    if (found && found !== type) return "string";
    found = type;
  }
  return found ?? "string";
}

/** Excel runs cells that start with these as formulas; text from a website must not be able to. */
const FORMULA_START = /^[=+\-@\t\r]/;

function csv(rows: DatasetRow[], columns: string[], forExcel: boolean): string {
  const cell = (value: unknown) => {
    let text = cellText(value);
    if (forExcel && typeof value !== "number" && FORMULA_START.test(text)) text = `'${text}`;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  return [columns, ...rows.map((r) => columns.map((c) => r[c]))].map((line) => line.map(cell).join(",")).join("\r\n");
}

function sql(rows: DatasetRow[], columns: string[], name: string): string {
  const id = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const table = id(name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "") || "dataset");
  const types: Record<ColumnType, string> = { number: "DOUBLE PRECISION", boolean: "BOOLEAN", json: "TEXT", string: "TEXT" };
  const kinds = columns.map((c) => columnType(rows, c));
  const literal = (value: unknown, kind: ColumnType) => {
    if (value === null || value === undefined) return "NULL";
    if (kind === "number" || kind === "boolean") return String(value).toUpperCase();
    return `'${cellText(value).replace(/'/g, "''")}'`;
  };
  const create = `CREATE TABLE ${table} (\n${columns.map((c, i) => `  ${id(c)} ${types[kinds[i]]}`).join(",\n")}\n);`;
  const names = columns.map(id).join(", ");
  const inserts = rows.map((r) => `INSERT INTO ${table} (${names}) VALUES (${columns.map((c, i) => literal(r[c], kinds[i])).join(", ")});`);
  return [create, ...inserts].join("\n");
}

/** The file content for these rows, with only the given columns. */
export function exportRows(rows: DatasetRow[], format: ExportFormat, name: string, columns = columnsOf(rows)): string {
  const records = () => rows.map((r) => Object.fromEntries(columns.map((c) => [c, r[c] ?? null])));
  switch (format) {
    case "csv":
      return csv(rows, columns, false);
    case "excel":
      return `\uFEFF${csv(rows, columns, true)}`;
    case "json":
      return JSON.stringify(records(), null, 2);
    case "jsonl":
      return records().map((r) => JSON.stringify(r)).join("\n");
    case "sql":
      return sql(rows, columns, name);
    case "schema":
      return JSON.stringify(
        {
          columns: columns.map((c) => ({ name: c, type: columnType(rows, c), nullable: rows.some((r) => isEmptyCell(r[c])) })),
          rows: records(),
        },
        null,
        2
      );
  }
}

export function exportFileName(name: string, format: ExportFormat): string {
  const base = name.normalize("NFKD").replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-").slice(0, 60);
  return `${base || "dataset"}.${EXPORT_FORMATS[format].extension}`;
}
