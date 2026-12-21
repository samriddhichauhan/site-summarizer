"use client";

import React, { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, StateMessage } from "@/components/ui/Card";
import { inputClass, Notice } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { Menu } from "@/components/ui/Menu";
import { PageHeader } from "@/components/ui/Page";
import { Skeleton } from "@/components/ui/Skeleton";
import { timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks/useApi";
import type { Collection } from "@/types/collection";
import type { DatasetSummary } from "@/types/dataset";
import { DatasetEditor } from "./DatasetEditor";
import { NewDatasetModal } from "./NewDatasetModal";
import { hasDraft } from "./useDatasetDraft";

const ARTICLE_EXPORTS = [
  { format: "csv", label: "CSV" },
  { format: "excel", label: "CSV for Excel" },
  { format: "json", label: "JSON" },
  { format: "jsonl", label: "JSON Lines (prompt and completion)" },
  { format: "markdown", label: "Markdown" },
  { format: "sql", label: "SQL" },
  { format: "parquet", label: "JSON with column types" },
];

interface DatasetStudioProps {
  openId: number | null;
  onOpen: (id: number | null) => void;
  collections: Collection[];
  /** Raised when datasets were changed elsewhere. */
  dataVersion: number;
  onOpenDatasetBuilder: () => void;
  onAsk: (id: number) => void;
  onChanged: () => void;
}

export function DatasetStudio({ openId, onOpen, onChanged, onAsk, ...list }: DatasetStudioProps) {
  if (openId !== null) {
    return <DatasetEditor key={openId} id={openId} onClose={() => onOpen(null)} onOpen={onOpen} onAsk={onAsk} onChanged={onChanged} />;
  }
  return <DatasetList key={list.dataVersion} {...list} onOpen={onOpen} onChanged={onChanged} />;
}

function DatasetList({
  collections,
  onOpen,
  onOpenDatasetBuilder,
  onChanged,
}: Pick<DatasetStudioProps, "collections" | "onOpen" | "onOpenDatasetBuilder" | "onChanged">) {
  const { data, error, reload } = useApi<{ datasets: DatasetSummary[] }>("/api/v1/datasets");
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);

  const all = data?.datasets;
  const wanted = search.trim().toLowerCase();
  const shown = all?.filter((d) => `${d.name} ${d.description ?? ""}`.toLowerCase().includes(wanted));

  return (
    <div className="ui space-y-6">
      <PageHeader
        title="Dataset Studio"
        description="Tables made from your articles, extractions and imports. Open one to edit, clean and export it."
        action={
          <>
            <Menu label="Export articles" icon="download">
              {ARTICLE_EXPORTS.map(({ format, label }) => (
                <a
                  key={format}
                  href={`/api/v1/export?format=${format}`}
                  download
                  className="block rounded-lg px-2.5 py-2 text-sm text-ink transition-colors hover:bg-subtle"
                >
                  {label}
                </a>
              ))}
            </Menu>
            <Button icon="globe" onClick={onOpenDatasetBuilder}>
              From web pages
            </Button>
            <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
              New dataset
            </Button>
          </>
        }
      />

      {error && all && (
        <Notice tone="caution" action={<Button size="sm" onClick={reload}>Try again</Button>}>
          The list could not be refreshed. {error}
        </Notice>
      )}

      <Card>
        {!!all?.length && (
          <div className="border-b border-line p-3">
            <div className="relative max-w-sm">
              <Icon name="search" className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-ink-faint" />
              <input
                type="search"
                aria-label="Search datasets"
                placeholder="Search datasets"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className={`${inputClass} pl-9!`}
              />
            </div>
          </div>
        )}
        {!shown ? (
          error ? (
            <StateMessage tone="error" icon="alert" title="Your datasets could not be loaded" action={<Button icon="refresh" onClick={reload}>Try again</Button>}>
              {error}
            </StateMessage>
          ) : (
            <div className="space-y-4 p-5" role="status" aria-label="Loading datasets">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          )
        ) : all?.length === 0 ? (
          <StateMessage
            icon="database"
            title="No datasets yet"
            action={
              <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
                New dataset
              </Button>
            }
          >
            Start from your saved articles, import a CSV or JSON file, or read a list of web pages.
          </StateMessage>
        ) : shown.length === 0 ? (
          <StateMessage icon="search" title="No datasets match" action={<Button onClick={() => setSearch("")}>Clear search</Button>} />
        ) : (
          <ul className="divide-y divide-line">
            {shown.map((d) => (
              <li key={d.id}>
                <button type="button" onClick={() => onOpen(d.id)} className="flex w-full items-center gap-4 px-5 py-3.5 text-left transition-colors hover:bg-subtle">
                  <Icon name="database" className="h-5 w-5 text-ink-faint" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-ink">{d.name}</span>
                    <span className="block truncate text-[13px] text-ink-faint">
                      {d.rowCount.toLocaleString("en")} {d.rowCount === 1 ? "row" : "rows"} · saved {timeAgo(d.updatedAt)}
                      {d.description && ` · ${d.description}`}
                    </span>
                  </span>
                  {hasDraft(d.id) && <Badge tone="caution">Unsaved changes</Badge>}
                  <Icon name="chevronRight" className="h-4 w-4 text-ink-faint" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {creating && (
        <NewDatasetModal
          collections={collections}
          onClose={() => setCreating(false)}
          onCreated={(dataset) => {
            setCreating(false);
            onChanged();
            onOpen(dataset.id);
          }}
        />
      )}
    </div>
  );
}
