"use client";

import React, { useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useToast } from "@/components/ui/Toast";
import { CRAWL_ACTIONS, type CrawlAction, type CrawlJob, type CrawlStatus } from "@/types/crawl";
import { CrawlPages } from "./CrawlPages";

export const JOB_STATUS: Record<CrawlStatus, { label: string; tone: BadgeTone }> = {
  queued: { label: "Waiting", tone: "neutral" },
  crawling: { label: "Crawling", tone: "accent" },
  paused: { label: "Paused", tone: "caution" },
  completed: { label: "Completed", tone: "positive" },
  failed: { label: "Failed", tone: "negative" },
  canceled: { label: "Canceled", tone: "neutral" },
};

const ACTION_LABEL: Record<CrawlAction, string> = { pause: "Pause", resume: "Resume", cancel: "Cancel crawl" };

function activity(job: CrawlJob): string {
  if (job.status === "crawling") return job.currentUrl ? `Reading ${job.currentUrl}` : "Waiting before the next request";
  if (job.status === "queued") return "Starts when another crawl finishes";
  if (job.status === "paused") return `Paused with ${job.remainingCount} known pages left to read`;
  return job.message ?? "";
}

export function CrawlJobPanel({ job, onChange }: { job: CrawlJob; onChange: (job: CrawlJob) => void }) {
  const [busy, setBusy] = useState<CrawlAction | null>(null);
  const { toast } = useToast();

  async function run(action: CrawlAction) {
    if (action === "cancel" && !window.confirm("Cancel this crawl? It cannot be resumed. Saved articles are kept.")) return;
    setBusy(action);
    try {
      const res = await fetch(`/api/v1/crawl/${job.jobId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) toast(data.message || "The crawl could not be changed.", "error");
      else onChange(data.job);
    } catch {
      toast("The server could not be reached.", "error");
    } finally {
      setBusy(null);
    }
  }

  const { label, tone } = JOB_STATUS[job.status];
  const counts = [
    ["Requested", `${job.visitedCount} of max ${job.maxPages}`],
    ["Saved", job.pageCounts.saved],
    ["Duplicates", job.pageCounts.duplicate],
    ["Failed", job.pageCounts.failed],
    ["Skipped", job.pageCounts.skipped],
    ["Waiting", job.queueCount],
  ];

  return (
    <Card>
      <div className="space-y-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h2 className="truncate text-base font-semibold text-ink">{job.domain}</h2>
              <Badge tone={tone} pulse={job.status === "crawling"}>
                {label}
              </Badge>
            </div>
            <p className="mt-1 text-[13px] text-ink-faint">
              Depth up to {job.maxDepth} · {job.delayMs / 1000} s delay · {job.timeoutMs / 1000} s timeout
            </p>
          </div>
          <div className="flex gap-2">
            {CRAWL_ACTIONS[job.status].map((action) => (
              <Button
                key={action}
                size="sm"
                variant={action === "resume" ? "primary" : "secondary"}
                loading={busy === action}
                disabled={busy !== null}
                onClick={() => run(action)}
              >
                {ACTION_LABEL[action]}
              </Button>
            ))}
          </div>
        </div>

        <div>
          <div className="mb-1.5 flex justify-between gap-4 text-[13px]">
            <span className={`min-w-0 break-words ${job.status === "failed" ? "text-negative" : "text-ink-muted"}`}>
              {activity(job)}
            </span>
            <span className="font-medium text-ink">{Math.round(job.progressPercent)}%</span>
          </div>
          <div
            role="progressbar"
            aria-label="Crawl progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(job.progressPercent)}
            className="h-2 overflow-hidden rounded-full bg-subtle"
          >
            <div
              className="h-full rounded-full bg-accent transition-[width] duration-300"
              style={{ width: `${job.progressPercent}%` }}
            />
          </div>
          {job.status === "crawling" && (
            <p className="mt-1.5 text-xs text-ink-faint">
              Share of the pages found so far. It can go down when new links are found.
            </p>
          )}
        </div>

        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {counts.map(([name, value]) => (
            <div key={name} className="rounded-lg bg-subtle px-3 py-2">
              <dt className="text-xs text-ink-muted">{name}</dt>
              <dd className="mt-0.5 text-sm font-semibold text-ink">{value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <CrawlPages key={job.jobId} job={job} />
    </Card>
  );
}
