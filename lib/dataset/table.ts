/** Table operations on dataset rows. Pure, so the browser, the API and the tests share them. */
export type DatasetRow = Record<string, unknown>;
export type SortDirection = "asc" | "desc";

export const MAX_DATASET_ROWS = 10_000;
export const MAX_DATASET_COLUMNS = 200;

/** All column names, in the order they first appear. Rows may have different columns. */
export function columnsOf(rows: DatasetRow[]): string[] {
  const names = new Set<string>();
  for (const row of rows) for (const name of Object.keys(row)) names.add(name);
  return [...names];
}

export const isEmptyCell = (value: unknown) => value === null || value === undefined || value === "";

export function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/**
 * The value for text typed into a cell. Keeps the type the cell had: numbers stay
 * numbers, lists stay lists. Text that no longer fits that type is kept as text.
 */
export function parseCell(text: string, previous: unknown): unknown {
  if (text === cellText(previous)) return previous;
  if (text === "") return typeof previous === "string" ? "" : null;
  if (typeof previous === "number") {
    const n = Number(text);
    return text.trim() !== "" && Number.isFinite(n) ? n : text;
  }
  if (typeof previous === "boolean") return text === "true" ? true : text === "false" ? false : text;
  if (previous !== null && typeof previous === "object") {
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
  return text;
}

export interface ColumnFilter {
  column: string;
  mode: "contains" | "equals" | "empty" | "filled";
  value: string;
}

export function matchesFilter(row: DatasetRow, filter: ColumnFilter): boolean {
  const value = row[filter.column];
  if (filter.mode === "empty") return isEmptyCell(value);
  if (filter.mode === "filled") return !isEmptyCell(value);
  const text = cellText(value).toLowerCase();
  const wanted = filter.value.trim().toLowerCase();
  if (!wanted) return true;
  return filter.mode === "equals" ? text === wanted : text.includes(wanted);
}

export function matchesSearch(row: DatasetRow, search: string, columns: string[]): boolean {
  const wanted = search.trim().toLowerCase();
  return !wanted || columns.some((c) => cellText(row[c]).toLowerCase().includes(wanted));
}

/** Numbers by size, everything else as text. Empty cells always come last. */
export function compareCells(a: unknown, b: unknown, direction: SortDirection): number {
  const emptyA = isEmptyCell(a);
  const emptyB = isEmptyCell(b);
  if (emptyA || emptyB) return Number(emptyA) - Number(emptyB);
  const order =
    typeof a === "number" && typeof b === "number"
      ? a - b
      : cellText(a).localeCompare(cellText(b), "en", { numeric: true, sensitivity: "base" });
  return direction === "asc" ? order : -order;
}

export interface DatasetQuality {
  rows: number;
  columns: number;
  emptyCells: number;
  duplicateRows: number;
  /** Share of cells that have a value, 0-100. */
  filledPercent: number;
}

export function measureQuality(rows: DatasetRow[]): DatasetQuality {
  const columns = columnsOf(rows);
  let emptyCells = 0;
  const seen = new Set<string>();
  for (const row of rows) {
    for (const c of columns) if (isEmptyCell(row[c])) emptyCells++;
    seen.add(JSON.stringify(columns.map((c) => row[c] ?? null)));
  }
  const cells = rows.length * columns.length;
  return {
    rows: rows.length,
    columns: columns.length,
    emptyCells,
    duplicateRows: rows.length - seen.size,
    filledPercent: cells === 0 ? 0 : Math.floor(((cells - emptyCells) / cells) * 1000) / 10,
  };
}
