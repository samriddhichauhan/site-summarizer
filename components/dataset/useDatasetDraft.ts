"use client";

import { useEffect, useState } from "react";
import { columnsOf, type DatasetRow } from "@/lib/dataset/table";
import type { DatasetDetail, DatasetSummary } from "@/types/dataset";

export interface DraftRow {
  key: number;
  data: DatasetRow;
}

export interface Table {
  columns: string[];
  rows: DraftRow[];
}

interface Draft {
  table: Table;
  /** Earlier states, for undo. */
  past: Table[];
  saved: Table;
  /** Version the draft is based on. */
  updatedAt: string;
}

const MAX_UNDO = 50;

/** Unsaved edits stay here while another page is open. A reload of the browser tab loses them. */
const drafts = new Map<number, Draft>();
export const hasDraft = (id: number) => drafts.has(id);
export const dropDraft = (id: number) => drafts.delete(id);

let lastKey = 0;
export const draftRow = (data: DatasetRow): DraftRow => ({ key: ++lastKey, data });

/** Every row with every column, in the order shown. */
export const tableRows = ({ columns, rows }: Table): DatasetRow[] =>
  rows.map((r) => Object.fromEntries(columns.map((c) => [c, r.data[c] ?? null])));

function fromDataset({ rows, updatedAt }: DatasetDetail): Draft {
  const table = { columns: columnsOf(rows), rows: rows.map(draftRow) };
  return { table, past: [], saved: table, updatedAt };
}

export function useDatasetDraft(dataset: DatasetDetail) {
  const [draft, setDraft] = useState<Draft>(() => drafts.get(dataset.id) ?? fromDataset(dataset));
  const dirty = draft.table !== draft.saved;

  useEffect(() => {
    if (dirty) drafts.set(dataset.id, draft);
    else drafts.delete(dataset.id);
  }, [dataset.id, dirty, draft]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  return {
    table: draft.table,
    dirty,
    updatedAt: draft.updatedAt,
    canUndo: draft.past.length > 0,
    change: (edit: (table: Table) => Table) =>
      setDraft((d) => {
        const table = edit(d.table);
        return table === d.table ? d : { ...d, table, past: [...d.past.slice(1 - MAX_UNDO), d.table] };
      }),
    undo: () =>
      setDraft((d) => (d.past.length === 0 ? d : { ...d, table: d.past[d.past.length - 1], past: d.past.slice(0, -1) })),
    discard: () => setDraft((d) => ({ ...d, table: d.saved, past: [] })),
    /** `table` is what was sent; edits made while saving stay unsaved. */
    markSaved: (table: Table, { updatedAt }: DatasetSummary) => setDraft((d) => ({ ...d, saved: table, updatedAt })),
    setVersion: (updatedAt: string) => setDraft((d) => ({ ...d, updatedAt })),
  };
}
