import { describe, expect, it } from "vitest";
import { exportFileName, exportRows } from "@/lib/dataset/export";
import { parseTable } from "@/lib/dataset/import";
import { columnsOf, compareCells, matchesFilter, measureQuality, parseCell } from "@/lib/dataset/table";
import { diffText } from "@/lib/monitoring/diff";

describe("dataset table helpers", () => {
  it("lists every column in the order it first appears", () => {
    expect(columnsOf([{ a: 1 }, { b: 2, a: 3 }, { c: null }])).toEqual(["a", "b", "c"]);
  });

  it("keeps the type a cell had when it is edited", () => {
    expect(parseCell("12.5", 3)).toBe(12.5);
    expect(parseCell("twelve", 3)).toBe("twelve");
    expect(parseCell("false", true)).toBe(false);
    expect(parseCell('["x","y"]', ["a"])).toEqual(["x", "y"]);
    expect(parseCell("007", "old")).toBe("007");
    expect(parseCell("", 5)).toBeNull();
    expect(parseCell("", "text")).toBe("");
    const list = ["same"];
    expect(parseCell('["same"]', list)).toBe(list);
  });

  it("sorts numbers by size and puts empty cells last in both directions", () => {
    const values = [10, null, 9, 100];
    expect([...values].sort((a, b) => compareCells(a, b, "asc"))).toEqual([9, 10, 100, null]);
    expect([...values].sort((a, b) => compareCells(a, b, "desc"))).toEqual([100, 10, 9, null]);
    expect(["item 10", "item 9"].sort((a, b) => compareCells(a, b, "asc"))).toEqual(["item 9", "item 10"]);
  });

  it("filters by contains, equals, empty and filled", () => {
    const row = { name: "Blue Shirt", size: "", price: 20 };
    expect(matchesFilter(row, { column: "name", mode: "contains", value: "shirt" })).toBe(true);
    expect(matchesFilter(row, { column: "price", mode: "equals", value: "20" })).toBe(true);
    expect(matchesFilter(row, { column: "size", mode: "empty", value: "" })).toBe(true);
    expect(matchesFilter(row, { column: "missing", mode: "filled", value: "" })).toBe(false);
  });

  it("measures empty cells and duplicate rows from the data itself", () => {
    const quality = measureQuality([{ a: 1, b: "" }, { a: 1, b: "" }, { a: 2 }]);
    expect(quality).toEqual({ rows: 3, columns: 2, emptyCells: 3, duplicateRows: 1, filledPercent: 50 });
    expect(measureQuality([]).filledPercent).toBe(0);
  });
});

describe("importing tables", () => {
  it("reads CSV with quotes, empty values and numbers that must stay text", () => {
    const rows = parseTable('name,price,code\n"Shirt, blue",19.5,007\n"Say ""hi""",,12\n');
    expect(rows).toEqual([
      { name: "Shirt, blue", price: 19.5, code: "007" },
      { name: 'Say "hi"', price: null, code: 12 },
    ]);
  });

  it("names empty and repeated CSV headers", () => {
    expect(Object.keys(parseTable("a,,a\n1,2,3")[0])).toEqual(["a", "column 2", "a 2"]);
  });

  it("reads a JSON list, one JSON object and JSON Lines", () => {
    expect(parseTable('[{"a":1},{"a":2}]')).toHaveLength(2);
    expect(parseTable('{"a":1}')).toEqual([{ a: 1 }]);
    expect(parseTable('{"a":1}\n{"a":2}\n')).toEqual([{ a: 1 }, { a: 2 }]);
    expect(parseTable("[1, 2]")).toEqual([{ value: 1 }, { value: 2 }]);
  });

  it("says what is wrong with data it cannot read", () => {
    expect(() => parseTable("")).toThrow("no data");
    expect(() => parseTable("only,a,header")).toThrow("at least one row");
    expect(() => parseTable('{"a":1}\n{broken')).toThrow("Line 2");
    expect(() => parseTable('a\n"open')).toThrow("not closed");
  });
});

describe("exporting tables", () => {
  const rows = [
    { name: "=HYPERLINK(\"x\")", price: -5, tags: ["a", "b"] },
    { name: "Plain", price: 3, tags: null },
  ];

  it("protects the Excel export against formulas but keeps plain CSV exact", () => {
    const excel = exportRows(rows, "excel", "x");
    expect(excel.startsWith("\uFEFF")).toBe(true);
    expect(excel).toContain(`"'=HYPERLINK(""x"")"`);
    expect(excel).toContain(",-5,"); // numbers are not changed
    expect(exportRows(rows, "csv", "x")).toContain(`"=HYPERLINK(""x"")"`);
  });

  it("writes typed SQL with escaped text and NULL", () => {
    const sql = exportRows([{ "it's": "O'Brien", n: 2, ok: true, empty: null }], "sql", "My Table!");
    expect(sql).toContain('CREATE TABLE "my_table"');
    expect(sql).toContain('"it\'s" TEXT');
    expect(sql).toContain('"n" DOUBLE PRECISION');
    expect(sql).toContain("VALUES ('O''Brien', 2, TRUE, NULL);");
  });

  it("exports only the chosen columns, and column types with the schema format", () => {
    expect(JSON.parse(exportRows(rows, "json", "x", ["price"]))).toEqual([{ price: -5 }, { price: 3 }]);
    expect(exportRows(rows, "jsonl", "x", ["name"]).split("\n")).toHaveLength(2);
    const schema = JSON.parse(exportRows(rows, "schema", "x"));
    expect(schema.columns).toEqual([
      { name: "name", type: "string", nullable: false },
      { name: "price", type: "number", nullable: false },
      { name: "tags", type: "json", nullable: true },
    ]);
  });

  it("makes safe file names", () => {
    expect(exportFileName("Prices: Q1/Q2 <draft>", "csv")).toBe("Prices-Q1Q2-draft.csv");
    expect(exportFileName("///", "schema")).toBe("dataset.schema.json");
  });
});

describe("page change diff", () => {
  it("lists lines that appeared and disappeared", () => {
    const diff = diffText("Title\nPrice: 10\nFooter", "Title\nPrice: 12\nNew offer\nFooter");
    expect(diff.added).toEqual(["Price: 12", "New offer"]);
    expect(diff.removed).toEqual(["Price: 10"]);
    expect(diff.summary).toBe("2 lines added, 1 line removed.");
  });

  it("says when only the order changed", () => {
    expect(diffText("a\nb", "b\na")).toEqual({ added: [], removed: [], summary: "The order of the text changed." });
  });
});
