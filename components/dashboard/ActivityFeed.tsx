import React from "react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, StateMessage } from "@/components/ui/Card";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import { timeAgo } from "@/lib/format";
import { goTo } from "@/lib/hooks/useView";
import type { ViewId } from "@/lib/navigation";
import type { ActivityItem, ActivityKind, ActivityStatus } from "@/types/dashboard";

const KINDS: Record<ActivityKind, { label: string; icon: IconName; view: ViewId }> = {
  scrape: { label: "Scrape", icon: "article", view: "articles" },
  crawl: { label: "Crawl", icon: "crawl", view: "crawler" },
  extraction: { label: "Extraction", icon: "layers", view: "scraper" },
  workflow: { label: "Workflow", icon: "workflow", view: "workflows" },
  monitor: { label: "Monitor check", icon: "activity", view: "monitoring" },
};

const STATUSES: Record<ActivityStatus, { label: string; tone: BadgeTone }> = {
  completed: { label: "Completed", tone: "positive" },
  running: { label: "Running", tone: "accent" },
  failed: { label: "Failed", tone: "negative" },
  interrupted: { label: "Interrupted", tone: "caution" },
  empty: { label: "No results", tone: "neutral" },
  changed: { label: "Changed", tone: "caution" },
};

interface ActivityFeedProps {
  items: ActivityItem[] | null;
  /** Events in the last 7 days. */
  weekCount?: number;
  busy: boolean;
  onOpenNote: (id: number) => void;
  onRetry: (url: string) => void;
}

export function ActivityFeed({ items, weekCount, busy, onOpenNote, onRetry }: ActivityFeedProps) {
  function mainAction(item: ActivityItem) {
    if (item.noteId !== null) {
      const id = item.noteId;
      return { label: "Open", run: () => onOpenNote(id) };
    }
    if (item.kind === "scrape") {
      const url = item.url;
      return item.status === "failed" && url ? { label: "Retry", run: () => onRetry(url) } : null;
    }
    return { label: "View", run: () => goTo(KINDS[item.kind].view) };
  }

  return (
    <Card>
      <CardHeader
        title="Recent activity"
        description={weekCount === undefined ? undefined : `${weekCount.toLocaleString("en")} ${weekCount === 1 ? "event" : "events"} in the last 7 days`}
        action={
          <a href="#articles" className="text-[13px] font-medium text-accent-ink hover:underline">
            All articles
          </a>
        }
      />
      {items === null ? (
        <ul aria-hidden="true">
          {Array.from({ length: 5 }, (_, i) => (
            <li key={i} className="flex items-center gap-3 border-b border-line px-5 py-3.5 last:border-0">
              <Skeleton className="h-8 w-8" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-3.5 w-3/5" />
                <Skeleton className="h-3 w-2/5" />
              </div>
            </li>
          ))}
        </ul>
      ) : items.length === 0 ? (
        <StateMessage icon="inbox" title="No activity yet">
          Enter a web address at the top of this page. Scrapes, crawls and workflow runs are listed here.
        </StateMessage>
      ) : (
        <ul>
          {items.map((item) => {
            const kind = KINDS[item.kind];
            const status = STATUSES[item.status];
            const action = mainAction(item);
            const badge = (
              <Badge tone={status.tone} pulse={item.status === "running"}>
                {status.label}
              </Badge>
            );
            const time = (
              <time dateTime={item.at} title={new Date(item.at).toLocaleString("en")} className="shrink-0">
                {timeAgo(item.at)}
              </time>
            );
            return (
              <li key={item.id} className="flex items-center gap-3 border-b border-line px-4 py-3 last:border-0 sm:px-5">
                <span className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-subtle text-ink-muted sm:flex" title={kind.label}>
                  <Icon name={kind.icon} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ink" title={item.title}>
                    {item.title}
                  </p>
                  <p className="mt-0.5 flex items-center gap-1 text-xs text-ink-faint">
                    <span className="truncate">{[item.domain ?? kind.label, item.detail].filter(Boolean).join(" \u00b7 ")}</span>
                    <span className="hidden gap-1 sm:flex">
                      <span aria-hidden="true">·</span>
                      {time}
                    </span>
                  </p>
                  <p className="mt-1.5 flex items-center gap-2 text-xs text-ink-faint sm:hidden">
                    {badge}
                    {time}
                  </p>
                </div>
                <span className="hidden sm:block">{badge}</span>
                <div className="flex shrink-0 items-center justify-end gap-1 sm:w-24">
                  {action && (
                    <Button variant="ghost" size="sm" onClick={action.run} disabled={busy && action.label === "Retry"} aria-label={`${action.label} ${item.title}`}>
                      {action.label}
                    </Button>
                  )}
                  {item.url && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Open the original page of ${item.title} in a new tab`}
                      title="Open original page"
                      className="hidden h-8 w-8 items-center justify-center rounded-lg text-ink-faint transition-colors hover:bg-subtle hover:text-ink sm:inline-flex"
                    >
                      <Icon name="external" />
                    </a>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
