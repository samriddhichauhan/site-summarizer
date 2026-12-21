"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card, StateMessage } from "@/components/ui/Card";
import type { DashboardData } from "@/types/dashboard";
import { ActivityFeed } from "./ActivityFeed";
import { QuickActions } from "./QuickActions";
import { RecentDatasets } from "./RecentDatasets";
import { StartPanel } from "./StartPanel";
import { StatCards, StatCardsSkeleton } from "./StatCards";
import { Attention } from "./Attention";

interface OverviewProps extends React.ComponentProps<typeof StartPanel> {
  /** Changes whenever new data was collected, to load the numbers again. */
  dataVersion: number;
  onRetryScrape: (url: string) => void;
  onOpenNote: (id: number) => void;
  onOpenDataset: (id: number) => void;
}

export function Overview({ dataVersion, onRetryScrape, onOpenNote, onOpenDataset, ...start }: OverviewProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [failed, setFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch("/api/dashboard", { signal, cache: "no-store" });
      const body = await res.json();
      if (!res.ok || !body.success) throw new Error();
      setData(body as DashboardData);
      setFailed(false);
    } catch {
      if (!signal?.aborted) setFailed(true);
    } finally {
      setRetrying(false);
    }
  }, []);

  useEffect(() => {
    const abort = new AbortController();
    void Promise.resolve().then(() => load(abort.signal));
    return () => abort.abort();
  }, [load, dataVersion]);

  // Follow work that is still running.
  const running = (data?.activity.some((a) => a.status === "running") || (data?.stats.activeCrawls ?? 0) > 0) ?? false;
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => void load(), 5_000);
    return () => clearInterval(timer);
  }, [running, load]);

  const retry = (
    <Button
      size="sm"
      icon="refresh"
      loading={retrying}
      onClick={() => {
        setRetrying(true);
        void load();
      }}
    >
      Try again
    </Button>
  );

  return (
    <div className="ui space-y-6">
      <StartPanel {...start} />

      {failed && !data ? (
        <Card>
          <StateMessage tone="error" icon="alert" title="Your dashboard could not be loaded" action={retry}>
            The server did not return your statistics and activity. Nothing you saved is affected.
          </StateMessage>
        </Card>
      ) : (
        <>
          {failed && (
            <div role="alert" className="flex items-center justify-between gap-4 rounded-xl bg-caution-soft px-4 py-2.5 text-[13px] text-caution">
              These numbers may be out of date because the last refresh failed.
              {retry}
            </div>
          )}
          {data && <Attention stats={data.stats} />}
          <div aria-busy={!data}>{data ? <StatCards stats={data.stats} /> : <StatCardsSkeleton />}</div>
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <ActivityFeed items={data?.activity ?? null} weekCount={data?.stats.activityLast7Days} busy={start.scraping} onOpenNote={onOpenNote} onRetry={onRetryScrape} />
            <QuickActions onCrawl={start.onCrawl} />
          </div>
          <RecentDatasets datasets={data?.datasets ?? null} onOpen={onOpenDataset} />
        </>
      )}
    </div>
  );
}
