"use client";

import React, { useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { cellText, isEmptyCell, type SortDirection } from "@/lib/dataset/table";
import type { DraftRow } from "./useDatasetDraft";

export interface Sort {
  column: string;
  direction: SortDirection;
}

interface DatasetTableProps {
  rows: DraftRow[];
  columns: string[];
  /** Position of the first row in the filtered list, for the row numbers. */
  offset: number;
  sort: Sort | null;
  onSort: (column: string) => void;
  selected: ReadonlySet<number>;
  onSelect: (keys: number[], selected: boolean) => void;
  onEdit: (key: number, column: string, text: string) => void;
}

const MAX_PREVIEW = 200;

export function DatasetTable({ rows, columns, offset, sort, onSort, selected, onSelect, onEdit }: DatasetTableProps) {
  const [editing, setEditing] = useState<{ key: number; column: string } | null>(null);
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.key));

  return (
    <div className="relative max-h-[65vh] overflow-auto">
      <table className="w-full border-separate border-spacing-0 text-left text-[13px]">
        <thead>
          <tr>
            <th scope="col" className="sticky left-0 top-0 z-20 w-px border-b border-r border-line bg-subtle px-3 py-2">
              <label className="flex items-center gap-2 font-medium text-ink-muted">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={(e) => onSelect(rows.map((r) => r.key), e.target.checked)}
                  aria-label="Select all rows on this page"
                  className="h-4 w-4 accent-accent"
                />
                #
              </label>
            </th>
            {columns.map((column) => {
              const direction = sort?.column === column ? sort.direction : null;
              return (
                <th
                  key={column}
                  scope="col"
                  aria-sort={direction ? (direction === "asc" ? "ascending" : "descending") : undefined}
                  className="sticky top-0 z-10 border-b border-r border-line bg-subtle p-0 last:border-r-0"
                >
                  <button
                    type="button"
                    onClick={() => onSort(column)}
                    title={`Sort by ${column}`}
                    className="flex w-full items-center gap-1.5 px-3 py-2 text-left font-medium text-ink-muted hover:text-ink"
                  >
                    <span className="max-w-60 truncate">{column}</span>
                    {direction && <Icon name={direction === "asc" ? "arrowUp" : "arrowDown"} className="h-3.5 w-3.5 text-accent-ink" />}
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row.key} className="group">
              <td
                className={`sticky left-0 z-10 border-b border-r border-line px-3 py-2 ${
                  selected.has(row.key) ? "bg-accent-soft" : "bg-surface group-hover:bg-subtle"
                }`}
              >
                <label className="flex items-center gap-2 tabular-nums text-ink-faint">
                  <input
                    type="checkbox"
                    checked={selected.has(row.key)}
                    onChange={(e) => onSelect([row.key], e.target.checked)}
                    aria-label={`Select row ${offset + i + 1}`}
                    className="h-4 w-4 accent-accent"
                  />
                  {offset + i + 1}
                </label>
              </td>
              {columns.map((column) => (
                <td
                  key={column}
                  className={`border-b border-r border-line p-0 align-top last:border-r-0 ${
                    selected.has(row.key) ? "bg-accent-soft" : "group-hover:bg-subtle"
                  }`}
                >
                  <Cell
                    value={row.data[column]}
                    label={`${column}, row ${offset + i + 1}`}
                    editing={editing?.key === row.key && editing.column === column}
                    onStart={() => setEditing({ key: row.key, column })}
                    onFinish={(text) => {
                      setEditing((now) => (now?.key === row.key && now.column === column ? null : now));
                      if (text !== null) onEdit(row.key, column, text);
                    }}
                  />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Cell({
  value,
  label,
  editing,
  onStart,
  onFinish,
}: {
  value: unknown;
  label: string;
  editing: boolean;
  onStart: () => void;
  /** null when the edit was given up. */
  onFinish: (text: string | null) => void;
}) {
  const text = cellText(value);
  const refocus = useRef(false);
  const canceled = useRef(false);

  if (editing) {
    return (
      <textarea
        autoFocus
        aria-label={`Edit ${label}`}
        defaultValue={text}
        rows={Math.min(6, Math.max(1, Math.ceil(text.length / 36)))}
        onFocus={(e) => {
          canceled.current = false;
          e.currentTarget.select();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" || (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing)) {
            e.preventDefault();
            canceled.current = e.key === "Escape";
            refocus.current = true;
            e.currentTarget.blur();
          }
        }}
        onBlur={(e) => onFinish(canceled.current ? null : e.currentTarget.value)}
        className="block w-72 max-w-[70vw] resize-y bg-canvas px-3 py-2 text-[13px] text-ink outline-2 -outline-offset-2 outline-accent"
      />
    );
  }

  return (
    <button
      type="button"
      ref={(el) => {
        if (el && refocus.current) {
          refocus.current = false;
          el.focus();
        }
      }}
      onClick={onStart}
      aria-label={`${label}: ${text.slice(0, 80) || "empty"}. Edit`}
      title={text.length > 40 ? text.slice(0, 1_000) : undefined}
      className={`block min-h-9 w-full min-w-28 max-w-72 truncate px-3 py-2 text-left -outline-offset-2! ${
        isEmptyCell(value) ? "text-ink-faint" : typeof value === "number" ? "tabular-nums text-ink" : "text-ink"
      }`}
    >
      {isEmptyCell(value) ? "–" : text.slice(0, MAX_PREVIEW)}
    </button>
  );
}
