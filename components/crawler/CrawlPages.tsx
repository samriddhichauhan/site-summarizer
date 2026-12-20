"use client";

import React, { useEffect, useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { CRAWL_PAGE_STATUSES, type CrawlJob, type CrawlPageItem, type CrawlPageStatus } from "@/types/crawl";

const PAGE_SIZE = 25;

const STATUS: Record<CrawlPageStatus, { label: string; tone: BadgeTone }> = {
  pending: { label: "Waiting", tone: "neutral" },
  fetching: { label: "Reading", tone: "accent" },
  saved: { label: "Saved", tone: "positive" },
  duplicate: { label: "Duplicate", tone: "neutral" },
  failed: { label: "Failed", tone: "negative" },
  skipped: { label: "Skipped", tone: "caution" },
};

/** Every page the crawl knows about, with its status and the reason when it was not read. */
export function CrawlPages({ job }: { job: CrawlJob }) {
  const [filter, setFilter] = useState<CrawlPageStatus | "">("");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<{ total: number; pages: CrawlPageItem[] } | null>(null);
  const [failed, setFailed] = useState(false);
  // Changes whenever a page of the job changed, so the list is only fetched again then.
  const version = `${job.status} ${job.visitedCount} ${Object.values(job.pageCounts).join()}`;

  useEffect(() => {
    const abort = new AbortController();
    const query = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset), status: filter });
    fetch(`/api/v1/crawl/${job.jobId}/pages?${query}`, { signal: abort.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        setData(await res.json());
        setFailed(false);
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailed(true);
      });
    return () => abort.abort();
  }, [job.jobId, version, filter, offset]);

  const known = Object.values(job.pageCounts).reduce((a, b) => a + b, 0);
  return (
    <div className="border-t border-line">
      <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
        <h3 className="text-sm font-semibold text-ink">Pages</h3>
        <select
          aria-label="Filter pages by status"
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value as CrawlPageStatus | "");
            setOffset(0);
          }}
          className="h-8 rounded-lg border border-line-strong bg-canvas px-2 text-[13px] text-ink"
        >
          <option value="">All ({known})</option>
          {CRAWL_PAGE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS[s].label} ({job.pageCounts[s]})
            </option>
          ))}
        </select>
      </div>
      {failed && (
        <p role="alert" className="px-5 pb-3 text-[13px] text-negative">
          The page list could not be loaded.
        </p>
      )}
      {data?.pages.length === 0 && <p className="px-5 pb-5 text-[13px] text-ink-muted">No pages with this status.</p>}
      <ul className="divide-y divide-line border-t border-line">
        {data?.pages.map((page) => {
          const status =
            page.status === "pending" && page.attempts > 0
              ? { label: "Waiting to retry", tone: "caution" as const }
              : STATUS[page.status];
          return (
            <li key={page.id} className="flex items-start justify-between gap-4 px-5 py-2.5">
              <div className="min-w-0">
                <a
                  href={page.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block truncate text-[13px] font-medium text-ink hover:underline"
                >
                  {page.title || page.url}
                </a>
                {page.title && <p className="truncate text-xs text-ink-faint">{page.url}</p>}
                {page.errorMessage && <p className="mt-0.5 text-xs text-ink-muted">{page.errorMessage}</p>}
                <p className="mt-0.5 text-xs text-ink-faint">
                  Depth {page.depth}
                  {page.httpStatus ? ` · HTTP ${page.httpStatus}` : ""}
                  {page.attempts > 1 ? ` · ${page.attempts} tries` : ""}
                </p>
              </div>
              <Badge tone={status.tone} pulse={page.status === "fetching"}>
                {status.label}
              </Badge>
            </li>
          );
        })}
      </ul>
      {data && data.total > PAGE_SIZE && (
        <div className="flex items-center justify-between gap-3 border-t border-line px-5 py-3 text-[13px] text-ink-muted">
          {offset + 1}–{Math.min(offset + PAGE_SIZE, data.total)} of {data.total}
          <div className="flex gap-2">
            <Button size="sm" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}>
              Previous
            </Button>
            <Button size="sm" disabled={offset + PAGE_SIZE >= data.total} onClick={() => setOffset(offset + PAGE_SIZE)}>
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
