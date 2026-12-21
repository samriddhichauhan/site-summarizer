import React from "react";
import { Icon, type IconName } from "@/components/ui/Icon";
import { Skeleton } from "@/components/ui/Skeleton";
import type { ViewId } from "@/lib/navigation";
import type { DashboardStats } from "@/types/dashboard";

const n = (value: number) => value.toLocaleString("en");
const count = (value: number, word: string) => `${n(value)} ${word}${value === 1 ? "" : "s"}`;

function cardsFor(s: DashboardStats): { label: string; value: number; hint: string; icon: IconName; view: ViewId | null }[] {
  return [
    { label: "Scraped pages", value: s.scrapedPages, hint: `${n(s.savedArticles)} saved as articles`, icon: "article", view: "articles" },
    { label: "Datasets", value: s.datasets, hint: s.datasets ? `${count(s.datasetRows, "row")} in total` : "None created yet", icon: "database", view: "datasets" },
    { label: "Crawls", value: s.crawls, hint: s.activeCrawls ? `${n(s.activeCrawls)} running now` : s.crawls ? `${count(s.crawledPages, "page")} visited` : "None started yet", icon: "crawl", view: "crawler" },
    { label: "Extracted records", value: s.extractedRecords, hint: s.extractionRuns ? `From ${count(s.extractionRuns, "extraction")}` : "No extractions yet", icon: "layers", view: "scraper" },
    { label: "Active workflows", value: s.activeWorkflows, hint: s.totalWorkflows ? `Of ${n(s.totalWorkflows)} in total` : "None created yet", icon: "workflow", view: "workflows" },
    { label: "Monitored pages", value: s.monitoredSites, hint: s.monitoredSites ? `${n(s.sitesChanged)} with changes to review` : "None added yet", icon: "activity", view: "monitoring" },
  ];
}

const GRID = "grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6";
const CARD = "block h-full rounded-xl border border-line bg-surface p-4 shadow-card";

export function StatCards({ stats }: { stats: DashboardStats }) {
  return (
    <ul className={GRID} aria-label="Statistics">
      {cardsFor(stats).map((card) => {
        const content = (
          <>
            <span className="flex items-center justify-between gap-2 text-[13px] text-ink-muted">
              {card.label}
              <Icon name={card.icon} className="h-4 w-4 text-ink-faint" />
            </span>
            <span className="mt-2 block text-2xl font-semibold tabular-nums tracking-tight text-ink">{n(card.value)}</span>
            <span className="mt-1 block text-xs text-ink-faint">{card.hint}</span>
          </>
        );
        return (
          <li key={card.label}>
            {card.view ? (
              <a href={`#${card.view}`} className={`${CARD} transition-colors hover:border-line-strong hover:bg-subtle`}>
                {content}
              </a>
            ) : (
              <div className={CARD}>{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function StatCardsSkeleton() {
  return (
    <div className={GRID} aria-hidden="true">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className={CARD}>
          <Skeleton className="h-4 w-24" />
          <Skeleton className="mt-3 h-7 w-14" />
          <Skeleton className="mt-2 h-3 w-20" />
        </div>
      ))}
    </div>
  );
}
