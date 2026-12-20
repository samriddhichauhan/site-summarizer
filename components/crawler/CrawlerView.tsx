"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Card, CardHeader, StateMessage } from "@/components/ui/Card";
import { timeAgo } from "@/lib/format";
import type { Collection } from "@/types/collection";
import type { CrawlJob } from "@/types/crawl";
import { CrawlForm } from "./CrawlForm";
import { CrawlJobPanel, JOB_STATUS } from "./CrawlJobPanel";

const JOBS_SHOWN = 10;
const ACTIVE_POLL_MS = 1_500;
const IDLE_POLL_MS = 10_000;

const isActive = (job: CrawlJob) => job.status === "crawling" || job.status === "queued";
const savedPages = (jobs: CrawlJob[]) => jobs.reduce((sum, job) => sum + job.pageCounts.saved, 0);

export function CrawlerView({
  initialUrl,
  collections,
  onArticlesChanged,
}: {
  initialUrl: string;
  collections: Collection[];
  onArticlesChanged: () => void;
}) {
  const [jobs, setJobs] = useState<CrawlJob[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const seen = useRef<number | null>(null);
  const changes = useRef(0);
  const notify = useRef(onArticlesChanged);
  useEffect(() => {
    notify.current = onArticlesChanged;
  });

  const load = useCallback(async () => {
    const before = changes.current;
    try {
      const res = await fetch(`/api/v1/crawl?limit=${JOBS_SHOWN}`);
      if (!res.ok) throw new Error();
      const { jobs: latest } = (await res.json()) as { jobs: CrawlJob[] };
      setFailed(false);
      // An answer from before a button was pressed would undo what the button showed.
      if (changes.current !== before) return;
      setJobs(latest);
      const saved = savedPages(latest);
      if (seen.current !== null && saved !== seen.current) notify.current();
      seen.current = saved;
    } catch {
      setFailed(true);
    }
  }, []);

  const active = jobs?.some(isActive) ?? false;
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const poll = async () => {
      if (!document.hidden) await load();
      if (!stopped) timer = setTimeout(poll, active ? ACTIVE_POLL_MS : IDLE_POLL_MS);
    };
    void Promise.resolve().then(poll);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [active, load]);

  function update(job: CrawlJob) {
    changes.current++;
    setJobs((current) => [job, ...(current ?? []).filter((j) => j.jobId !== job.jobId)].sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  }

  const selected = jobs?.find((j) => j.jobId === selectedId) ?? jobs?.find(isActive) ?? jobs?.[0];

  return (
    <div className="ui space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Crawler</h1>
        <p className="mt-1.5 text-sm text-ink-muted">
          Crawls run on the server and continue when you close this page or restart the app.
        </p>
      </div>

      <CrawlForm
        key={initialUrl}
        initialUrl={initialUrl}
        collections={collections}
        onStarted={(job) => {
          update(job);
          setSelectedId(job.jobId);
        }}
      />

      {failed && (
        <p role="alert" className="rounded-xl bg-caution-soft px-4 py-2.5 text-[13px] text-caution">
          The crawl status could not be loaded. Trying again.
        </p>
      )}

      {selected && <CrawlJobPanel key={selected.jobId} job={selected} onChange={update} />}

      {jobs && (
        <Card>
          <CardHeader title="Recent crawls" />
          {jobs.length === 0 ? (
            <StateMessage icon="crawl" title="No crawls yet">
              Enter a website address above to start one.
            </StateMessage>
          ) : (
            <ul className="divide-y divide-line">
              {jobs.map((job) => (
                <li key={job.jobId}>
                  <button
                    type="button"
                    aria-current={job.jobId === selected?.jobId || undefined}
                    onClick={() => setSelectedId(job.jobId)}
                    className={`flex w-full items-center justify-between gap-4 px-5 py-3 text-left hover:bg-subtle ${
                      job.jobId === selected?.jobId ? "bg-subtle" : ""
                    }`}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-ink">{job.domain}</span>
                      <span className="block text-[13px] text-ink-faint">
                        {job.pageCounts.saved} saved of {job.visitedCount} requested · {timeAgo(job.createdAt)}
                      </span>
                    </span>
                    <Badge tone={JOB_STATUS[job.status].tone} pulse={job.status === "crawling"}>
                      {JOB_STATUS[job.status].label}
                    </Badge>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
