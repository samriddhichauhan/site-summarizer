"use client";

import React, { useMemo, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button, IconButton } from "@/components/ui/Button";
import { Card, StateMessage } from "@/components/ui/Card";
import { useConfirm } from "@/components/ui/Confirm";
import { Field, inputClass, Notice, textareaClass } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Menu, MenuItem } from "@/components/ui/Menu";
import { Modal } from "@/components/ui/Modal";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { api, errorText, RequestError } from "@/lib/api-client";
import { EXPORT_FORMATS, exportFileName, exportRows, type ExportFormat } from "@/lib/dataset/export";
import {
  compareCells,
  matchesFilter,
  matchesSearch,
  MAX_DATASET_ROWS,
  measureQuality,
  parseCell,
  type ColumnFilter,
  type DatasetRow,
} from "@/lib/dataset/table";
import { timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks/useApi";
import { downloadFile } from "@/lib/utils";
import type { DatasetDetail, DatasetSummary } from "@/types/dataset";
import type { DatasetQualityReport } from "@/types/platform";
import { DatasetTable, type Sort } from "./DatasetTable";
import { draftRow, dropDraft, tableRows, useDatasetDraft } from "./useDatasetDraft";

const PAGE_SIZES = [25, 50, 100];
const n = (value: number) => value.toLocaleString("en");
const count = (value: number, word: string) => `${n(value)} ${word}${value === 1 ? "" : "s"}`;

interface DatasetEditorProps {
  id: number;
  onClose: () => void;
  /** Opens another dataset, e.g. a copy. */
  onOpen: (id: number) => void;
  onAsk: (id: number) => void;
  /** Something was saved or deleted. */
  onChanged: () => void;
}

export function DatasetEditor(props: DatasetEditorProps) {
  const { data, error, reload } = useApi<{ dataset: DatasetDetail }>(`/api/v1/datasets/${props.id}`);

  if (data) {
    // A new version from the server starts a new editor.
    return <LoadedEditor key={data.dataset.updatedAt} {...props} dataset={data.dataset} onReload={reload} />;
  }
  return (
    <div className="ui space-y-4">
      <BackButton onClick={props.onClose} />
      <Card>
        {error ? (
          <StateMessage tone="error" icon="alert" title="This dataset could not be opened" action={<Button icon="refresh" onClick={reload}>Try again</Button>}>
            {error}
          </StateMessage>
        ) : (
          <div className="space-y-3 p-5" role="status" aria-label="Loading dataset">
            <Skeleton className="h-6 w-56" />
            <Skeleton className="h-64 w-full" />
          </div>
        )}
      </Card>
    </div>
  );
}

function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <Button variant="ghost" size="sm" icon="chevronLeft" onClick={onClick} className="-ml-2.5">
      All datasets
    </Button>
  );
}

function LoadedEditor({ dataset, onClose, onOpen, onAsk, onChanged, onReload }: DatasetEditorProps & { dataset: DatasetDetail; onReload: () => Promise<void> }) {
  const draft = useDatasetDraft(dataset);
  const { table, dirty, change } = draft;
  const { toast } = useToast();
  const confirm = useConfirm();

  const [details, setDetails] = useState<DatasetSummary>(dataset);
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<ColumnFilter[]>([]);
  const [sort, setSort] = useState<Sort | null>(null);
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const [selected, setSelected] = useState<ReadonlySet<number>>(new Set());
  const [page, setPage] = useState(0);
  const [pageSize, setPageSize] = useState(PAGE_SIZES[0]);
  const [busy, setBusy] = useState<"save" | "copy" | "clean" | "delete" | null>(null);
  const [problem, setProblem] = useState<{ message: string; conflict: boolean } | null>(null);
  const [report, setReport] = useState<DatasetQualityReport | null>(null);
  const [dialog, setDialog] = useState<"rename" | "column" | null>(null);

  const columns = useMemo(() => table.columns.filter((c) => !hidden.has(c)), [table.columns, hidden]);
  const quality = useMemo(() => measureQuality(tableRows(table)), [table]);
  const shown = useMemo(() => {
    const rows = table.rows.filter((r) => matchesSearch(r.data, search, columns) && filters.every((f) => matchesFilter(r.data, f)));
    return sort ? rows.sort((a, b) => compareCells(a.data[sort.column], b.data[sort.column], sort.direction)) : rows;
  }, [table.rows, columns, search, filters, sort]);

  const pages = Math.max(1, Math.ceil(shown.length / pageSize));
  const current = Math.min(page, pages - 1);
  const pageRows = shown.slice(current * pageSize, (current + 1) * pageSize);
  const narrowed = search.trim() !== "" || filters.length > 0;
  const chosen = table.rows.filter((r) => selected.has(r.key));

  async function run(kind: NonNullable<typeof busy>, action: () => Promise<void>) {
    setBusy(kind);
    setProblem(null);
    try {
      await action();
    } catch (error) {
      setProblem({ message: errorText(error), conflict: error instanceof RequestError && error.code === "conflict" });
    } finally {
      setBusy(null);
    }
  }

  const save = () =>
    run("save", async () => {
      const sent = table;
      const { dataset: saved } = await api<{ dataset: DatasetSummary }>(`/api/v1/datasets/${dataset.id}`, {
        method: "PATCH",
        body: { rows: tableRows(sent), updatedAt: draft.updatedAt },
      });
      draft.markSaved(sent, saved);
      setDetails(saved);
      onChanged();
      toast("Changes saved.", "success");
    });

  const saveCopy = () =>
    run("copy", async () => {
      const { dataset: copy } = await api<{ dataset: DatasetDetail }>("/api/v1/datasets", {
        body: { name: `${details.name.slice(0, 190)} (copy)`, description: details.description ?? undefined, rows: tableRows(table) },
      });
      draft.discard();
      dropDraft(dataset.id);
      onChanged();
      toast(`Saved as “${copy.name}”.`, "success");
      onOpen(copy.id);
    });

  const clean = () =>
    run("clean", async () => {
      const before = table;
      const result = await api<{ cleanedRows: DatasetRow[]; report: DatasetQualityReport }>("/api/v1/clean", { body: { rows: tableRows(before) } });
      // Edits made while the server was working are kept; the result is for the old table then.
      change((now) => (now === before ? { ...now, rows: result.cleanedRows.map(draftRow) } : now));
      setSelected(new Set());
      setReport(result.report);
    });

  async function remove() {
    const ok = await confirm({
      title: "Delete this dataset?",
      body: `“${details.name}” with ${count(details.rowCount, "row")} and its assistant conversation will be deleted. This cannot be undone.`,
      action: "Delete dataset",
    });
    if (!ok) return;
    await run("delete", async () => {
      await api(`/api/v1/datasets/${dataset.id}`, { method: "DELETE" });
      draft.discard();
      dropDraft(dataset.id);
      onChanged();
      toast("Dataset deleted.", "success");
      onClose();
    });
  }

  async function reloadFromServer() {
    if (dirty && !(await confirm({ title: "Discard your changes?", body: "Your unsaved edits will be replaced by the saved version.", action: "Discard changes" }))) return;
    draft.discard();
    dropDraft(dataset.id);
    setProblem(null);
    await onReload();
  }

  function exportAs(format: ExportFormat) {
    const all = !narrowed && hidden.size === 0;
    const rows = all ? table.rows : shown;
    const { type } = EXPORT_FORMATS[format];
    downloadFile(exportFileName(details.name, format), exportRows(rows.map((r) => r.data), format, details.name, columns), type);
    toast(`Exported ${count(rows.length, "row")}${all ? "" : ` and ${count(columns.length, "column")}, as shown in the table`}.`, "success");
  }

  function sortBy(column: string) {
    setSort((s) => (s?.column !== column ? { column, direction: "asc" } : s.direction === "asc" ? { column, direction: "desc" } : null));
  }

  function editCell(key: number, column: string, text: string) {
    change((t) => {
      const row = t.rows.find((r) => r.key === key);
      if (!row) return t;
      const value = parseCell(text, row.data[column]);
      if (value === row.data[column]) return t;
      return { ...t, rows: t.rows.map((r) => (r === row ? { ...r, data: { ...r.data, [column]: value } } : r)) };
    });
  }

  function addRow() {
    change((t) => ({ ...t, rows: [draftRow({}), ...t.rows] }));
    setSearch("");
    setFilters([]);
    setSort(null);
    setPage(0);
  }

  function deleteRows() {
    change((t) => ({ ...t, rows: t.rows.filter((r) => !selected.has(r.key)) }));
    setSelected(new Set());
  }

  const status = busy === "save" ? "Saving…" : dirty ? "Unsaved changes" : "Saved";

  return (
    <div className="ui space-y-4">
      <BackButton onClick={onClose} />

      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <h1 className="min-w-0 break-words text-2xl font-semibold tracking-tight text-ink">{details.name}</h1>
            <IconButton icon="edit" label="Rename dataset" onClick={() => setDialog("rename")} />
            <span role="status">
              <Badge tone={dirty ? "caution" : "positive"}>{status}</Badge>
            </span>
          </div>
          {details.description && <p className="mt-1 text-sm text-ink-muted">{details.description}</p>}
          <p className="mt-1 text-[13px] text-ink-faint">
            {count(quality.rows, "row")} · {count(quality.columns, "column")} · {quality.filledPercent}% filled ·{" "}
            {count(quality.duplicateRows, "duplicate row")} · last saved {timeAgo(details.updatedAt)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button icon="sparkles" onClick={() => onAsk(dataset.id)} disabled={quality.rows === 0} title="Answers use the saved version">
            Ask AI
          </Button>
          <Menu label="Export" icon="download" disabled={table.rows.length === 0}>
            {(Object.keys(EXPORT_FORMATS) as ExportFormat[]).map((format) => (
              <MenuItem key={format} title={EXPORT_FORMATS[format].label} hint={EXPORT_FORMATS[format].hint} onClick={() => exportAs(format)} />
            ))}
          </Menu>
          <Button variant="primary" icon="save" onClick={save} loading={busy === "save"} disabled={!dirty || busy !== null}>
            Save changes
          </Button>
        </div>
      </div>

      {problem && (
        <Notice
          action={
            <div className="flex flex-wrap gap-2">
              {problem.conflict && (
                <>
                  <Button size="sm" onClick={saveCopy} loading={busy === "copy"}>
                    Save as a copy
                  </Button>
                  <Button size="sm" onClick={reloadFromServer}>
                    Load saved version
                  </Button>
                </>
              )}
              <Button size="sm" variant="ghost" onClick={() => setProblem(null)}>
                Dismiss
              </Button>
            </div>
          }
        >
          {problem.message}
          {dirty && " Your edits are still here."}
        </Notice>
      )}

      {report && (
        <Notice
          tone={report.duplicatesRemoved + report.junkElementsStripped > 0 ? "positive" : "neutral"}
          action={
            <Button size="sm" variant="ghost" onClick={() => setReport(null)}>
              Dismiss
            </Button>
          }
        >
          Cleaning finished: {count(report.duplicatesRemoved, "duplicate row")} and {count(report.junkElementsStripped, "empty row")} removed,
          spacing and boilerplate text tidied. Check the result, then save it or use Undo.
        </Notice>
      )}

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-3">
          <div className="relative min-w-0 flex-1 basis-56">
            <Icon name="search" className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-faint" />
            <input
              type="search"
              aria-label="Search this dataset"
              placeholder="Search rows"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
              className={`${inputClass} h-9! pl-9!`}
            />
          </div>
          <FilterMenu
            columns={table.columns}
            filters={filters}
            onChange={(next) => {
              setFilters(next);
              setPage(0);
            }}
          />
          <ColumnsMenu
            columns={table.columns}
            hidden={hidden}
            onToggle={(column) =>
              setHidden((h) => {
                const next = new Set(h);
                if (!next.delete(column)) next.add(column);
                return next;
              })
            }
            onEditColumns={() => setDialog("column")}
          />
          <Button icon="plus" onClick={addRow} disabled={table.columns.length === 0 || table.rows.length >= MAX_DATASET_ROWS}>
            Add row
          </Button>
          <Button icon="broom" onClick={clean} loading={busy === "clean"} disabled={table.rows.length === 0 || busy !== null} title="Removes duplicate and empty rows and tidies text">
            Clean
          </Button>
          <IconButton icon="undo" label="Undo" onClick={draft.undo} disabled={!draft.canUndo} />
        </div>

        {chosen.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b border-line bg-accent-soft px-4 py-2 text-[13px] text-accent-ink">
            <span className="mr-auto">{count(chosen.length, "row")} selected</span>
            <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
              Clear selection
            </Button>
            <Button size="sm" variant="danger" icon="trash" onClick={deleteRows}>
              Delete rows
            </Button>
          </div>
        )}

        {table.columns.length === 0 ? (
          <StateMessage icon="columns" title="This dataset is empty" action={<Button icon="plus" onClick={() => setDialog("column")}>Add a column</Button>}>
            Add a column first, then add rows.
          </StateMessage>
        ) : columns.length === 0 ? (
          <StateMessage icon="columns" title="All columns are hidden" action={<Button onClick={() => setHidden(new Set())}>Show all columns</Button>} />
        ) : shown.length === 0 ? (
          narrowed ? (
            <StateMessage
              icon="search"
              title="No rows match"
              action={
                <Button
                  onClick={() => {
                    setSearch("");
                    setFilters([]);
                  }}
                >
                  Clear search and filters
                </Button>
              }
            >
              None of the {count(table.rows.length, "row")} fits your search and filters.
            </StateMessage>
          ) : (
            <StateMessage icon="inbox" title="No rows yet" action={<Button icon="plus" onClick={addRow}>Add row</Button>} />
          )
        ) : (
          <DatasetTable
            rows={pageRows}
            columns={columns}
            offset={current * pageSize}
            sort={sort}
            onSort={sortBy}
            selected={selected}
            onSelect={(keys, on) =>
              setSelected((s) => {
                const next = new Set(s);
                for (const key of keys) {
                  if (on) next.add(key);
                  else next.delete(key);
                }
                return next;
              })
            }
            onEdit={editCell}
          />
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-[13px] text-ink-muted">
          <span role="status">
            {shown.length === 0
              ? "No rows"
              : `${n(current * pageSize + 1)}–${n(current * pageSize + pageRows.length)} of ${count(shown.length, "row")}`}
            {narrowed && ` (${n(table.rows.length)} in total)`}
          </span>
          <div className="flex items-center gap-1">
            <label className="mr-2 flex items-center gap-2">
              <span className="hidden sm:inline">Rows per page</span>
              <select
                aria-label="Rows per page"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(0);
                }}
                className="h-8 rounded-lg border border-line-strong bg-canvas px-2 text-ink"
              >
                {PAGE_SIZES.map((size) => (
                  <option key={size}>{size}</option>
                ))}
              </select>
            </label>
            <IconButton icon="chevronLeft" label="Previous page" disabled={current === 0} onClick={() => setPage(current - 1)} />
            <span className="tabular-nums">
              {n(current + 1)} / {n(pages)}
            </span>
            <IconButton icon="chevronRight" label="Next page" disabled={current >= pages - 1} onClick={() => setPage(current + 1)} />
          </div>
        </div>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-ink-faint">Select a cell to edit it. Enter confirms, Escape cancels, Shift + Enter adds a line.</p>
        <div className="flex flex-wrap gap-2">
          {dirty && (
            <Button variant="ghost" onClick={reloadFromServer}>
              Discard changes
            </Button>
          )}
          <Button variant="danger" icon="trash" onClick={remove} loading={busy === "delete"} disabled={busy !== null}>
            Delete dataset
          </Button>
        </div>
      </div>

      {dialog === "rename" && (
        <RenameModal
          dataset={details}
          updatedAt={draft.updatedAt}
          onClose={() => setDialog(null)}
          onSaved={(saved) => {
            setDetails(saved);
            draft.setVersion(saved.updatedAt);
            setDialog(null);
            onChanged();
            toast("Dataset details saved.", "success");
          }}
        />
      )}
      {dialog === "column" && (
        <ColumnsModal
          columns={table.columns}
          onClose={() => setDialog(null)}
          onAdd={(name) => change((t) => ({ ...t, columns: [...t.columns, name] }))}
          onRename={(from, to) => {
            change((t) => ({
              columns: t.columns.map((c) => (c === from ? to : c)),
              rows: t.rows.map((r) => ({ ...r, data: Object.fromEntries(Object.entries(r.data).map(([c, v]) => [c === from ? to : c, v])) })),
            }));
            setFilters((all) => all.map((f) => (f.column === from ? { ...f, column: to } : f)));
            if (sort?.column === from) setSort({ ...sort, column: to });
          }}
          onRemove={(name) => {
            change((t) => ({
              columns: t.columns.filter((c) => c !== name),
              rows: t.rows.map((r) => ({ ...r, data: Object.fromEntries(Object.entries(r.data).filter(([c]) => c !== name)) })),
            }));
            setFilters((all) => all.filter((f) => f.column !== name));
            if (sort?.column === name) setSort(null);
          }}
        />
      )}
    </div>
  );
}

const FILTER_MODES: Record<ColumnFilter["mode"], string> = { contains: "contains", equals: "is", empty: "is empty", filled: "is not empty" };

function FilterMenu({ columns, filters, onChange }: { columns: string[]; filters: ColumnFilter[]; onChange: (filters: ColumnFilter[]) => void }) {
  const update = (i: number, change: Partial<ColumnFilter>) => onChange(filters.map((f, j) => (j === i ? { ...f, ...change } : f)));
  return (
    <Menu label={filters.length ? `Filters (${filters.length})` : "Filter"} icon="filter" keepOpen align="left" disabled={columns.length === 0}>
      <div className="space-y-3 p-2">
        {filters.length === 0 && <p className="text-[13px] text-ink-muted">Show only rows that fit a condition.</p>}
        {filters.map((filter, i) => (
          <div key={i} className="space-y-2 border-b border-line pb-3">
            <div className="flex gap-1">
              <select aria-label="Column" value={filter.column} onChange={(e) => update(i, { column: e.target.value })} className={`${inputClass} min-w-0 flex-1`}>
                {columns.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
              <IconButton icon="close" label="Remove filter" onClick={() => onChange(filters.filter((_, j) => j !== i))} />
            </div>
            <select
              aria-label="Condition"
              value={filter.mode}
              onChange={(e) => update(i, { mode: e.target.value as ColumnFilter["mode"] })}
              className={inputClass}
            >
              {Object.entries(FILTER_MODES).map(([mode, label]) => (
                <option key={mode} value={mode}>
                  {label}
                </option>
              ))}
            </select>
            {(filter.mode === "contains" || filter.mode === "equals") && (
              <input aria-label="Value" placeholder="Value" value={filter.value} onChange={(e) => update(i, { value: e.target.value })} className={inputClass} />
            )}
          </div>
        ))}
        <Button size="sm" icon="plus" onClick={() => onChange([...filters, { column: columns[0], mode: "contains", value: "" }])}>
          Add filter
        </Button>
      </div>
    </Menu>
  );
}

function ColumnsMenu({
  columns,
  hidden,
  onToggle,
  onEditColumns,
}: {
  columns: string[];
  hidden: ReadonlySet<string>;
  onToggle: (column: string) => void;
  onEditColumns: () => void;
}) {
  const hiddenCount = columns.filter((c) => hidden.has(c)).length;
  return (
    <Menu label={hiddenCount ? `Columns (${hiddenCount} hidden)` : "Columns"} icon="columns" keepOpen align="left">
      {columns.map((column) => (
        <label key={column} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm text-ink hover:bg-subtle">
          <input type="checkbox" checked={!hidden.has(column)} onChange={() => onToggle(column)} className="h-4 w-4 accent-accent" />
          <span className="truncate">{column}</span>
        </label>
      ))}
      <div className="border-t border-line p-2">
        <Button size="sm" icon="edit" onClick={onEditColumns}>
          Add, rename or delete
        </Button>
      </div>
    </Menu>
  );
}

function ColumnsModal({
  columns,
  onClose,
  onAdd,
  onRename,
  onRemove,
}: {
  columns: string[];
  onClose: () => void;
  onAdd: (name: string) => void;
  onRename: (from: string, to: string) => void;
  onRemove: (name: string) => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);

  function check(candidate: string, own?: string): string | null {
    const trimmed = candidate.trim();
    if (!trimmed) return "Enter a column name.";
    if (trimmed !== own && columns.includes(trimmed)) return `There is already a column “${trimmed}”.`;
    return null;
  }

  return (
    <Modal isOpen onClose={onClose} title="Edit columns" description="Changes are kept when you save the dataset." footer={<Button variant="primary" onClick={onClose}>Done</Button>}>
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const wrong = check(name);
          setError(wrong);
          if (wrong) return;
          onAdd(name.trim());
          setName("");
        }}
      >
        <input aria-label="New column name" placeholder="New column name" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} />
        <Button type="submit" icon="plus" className="h-10!">
          Add
        </Button>
      </form>
      {error && <Notice className="mt-3">{error}</Notice>}
      <ul className="mt-4 space-y-2">
        {columns.map((column) => (
          <li key={column} className="flex items-center gap-2">
            <input
              aria-label={`Name of column ${column}`}
              defaultValue={column}
              maxLength={100}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              onBlur={(e) => {
                const next = e.currentTarget.value.trim();
                if (next === column) return;
                const wrong = check(next, column);
                setError(wrong);
                if (wrong) e.currentTarget.value = column;
                else onRename(column, next);
              }}
              className={inputClass}
            />
            <IconButton icon="trash" label={`Delete column ${column}`} onClick={() => onRemove(column)} />
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function RenameModal({
  dataset,
  updatedAt,
  onClose,
  onSaved,
}: {
  dataset: DatasetSummary;
  updatedAt: string;
  onClose: () => void;
  onSaved: (dataset: DatasetSummary) => void;
}) {
  const [name, setName] = useState(dataset.name);
  const [description, setDescription] = useState(dataset.description ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const { dataset: saved } = await api<{ dataset: DatasetSummary }>(`/api/v1/datasets/${dataset.id}`, {
        method: "PATCH",
        body: { name: name.trim(), description: description.trim(), updatedAt },
      });
      onSaved(saved);
    } catch (err) {
      setError(errorText(err));
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Dataset details"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form="dataset-details" variant="primary" loading={saving} disabled={!name.trim()}>
            Save
          </Button>
        </>
      }
    >
      <form id="dataset-details" onSubmit={submit} className="space-y-4">
        <Field label="Name">
          <input autoFocus value={name} maxLength={200} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </Field>
        <Field label="Description">
          <textarea rows={3} value={description} maxLength={1000} onChange={(e) => setDescription(e.target.value)} className={textareaClass} />
        </Field>
        {error && <Notice>{error}</Notice>}
      </form>
    </Modal>
  );
}
