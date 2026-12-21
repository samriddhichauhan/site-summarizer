import React from "react";
import { Card, CardHeader } from "@/components/ui/Card";
import { Icon, type IconName } from "@/components/ui/Icon";
import { goTo } from "@/lib/hooks/useView";

export function QuickActions({ onCrawl }: { onCrawl: () => void }) {
  const actions: { label: string; description: string; icon: IconName; run: () => void }[] = [
    { label: "Scrape a website", description: "Save a page, or extract custom fields", icon: "globe", run: () => goTo("scraper") },
    { label: "Create a dataset", description: "From articles, files or a list of pages", icon: "database", run: () => goTo("datasets") },
    { label: "Start a crawl", description: "Collect many pages from one domain", icon: "crawl", run: onCrawl },
    { label: "Ask AI", description: "Chat with your articles and datasets", icon: "sparkles", run: () => goTo("assistant") },
    { label: "Create a workflow", description: "Run several steps on one URL", icon: "workflow", run: () => goTo("workflows") },
  ];

  return (
    <Card>
      <CardHeader title="Quick actions" />
      <ul className="p-2">
        {actions.map((a) => (
          <li key={a.label}>
            <button type="button" onClick={a.run} className="group flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-subtle">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-ink">
                <Icon name={a.icon} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-ink">{a.label}</span>
                <span className="block truncate text-xs text-ink-faint">{a.description}</span>
              </span>
              <Icon name="arrowRight" className="h-4 w-4 text-ink-faint transition-transform group-hover:translate-x-0.5" />
            </button>
          </li>
        ))}
      </ul>
    </Card>
  );
}
