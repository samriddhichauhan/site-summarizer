import React from "react";
import { cellText, columnsOf, isEmptyCell, type DatasetRow } from "@/lib/dataset/table";

/** The first rows of a table, read-only. */
export function PreviewTable({ rows, limit = 20 }: { rows: DatasetRow[]; limit?: number }) {
  const columns = columnsOf(rows);
  return (
    <div>
      <div className="relative max-h-96 overflow-auto rounded-lg border border-line">
        <table className="w-full text-left text-[13px]">
          <thead className="sticky top-0 bg-subtle text-ink-muted">
            <tr>
              {columns.map((c) => (
                <th key={c} scope="col" className="whitespace-nowrap px-3 py-2 font-medium">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.slice(0, limit).map((row, i) => (
              <tr key={i}>
                {columns.map((c) => (
                  <td key={c} className="max-w-72 truncate px-3 py-2 text-ink" title={cellText(row[c]).slice(0, 500)}>
                    {isEmptyCell(row[c]) ? <span className="text-ink-faint">–</span> : cellText(row[c]).slice(0, 200)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > limit && (
        <p className="mt-2 text-xs text-ink-faint">
          First {limit} of {rows.length.toLocaleString("en")} rows
        </p>
      )}
    </div>
  );
}
