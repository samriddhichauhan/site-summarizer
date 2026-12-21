import React from "react";
import { Icon, type IconName } from "@/components/ui/Icon";
import type { ViewId } from "@/lib/navigation";
import type { DashboardStats } from "@/types/dashboard";

/** Things that are running or need a look, so they are not missed among the numbers. */
export function Attention({ stats }: { stats: DashboardStats }) {
  const items: { text: string; icon: IconName; view: ViewId; tone: string }[] = [];
  const pages = (n: number) => `${n} monitored ${n === 1 ? "page" : "pages"}`;
  if (stats.activeCrawls > 0) {
    items.push({ text: `${stats.activeCrawls} ${stats.activeCrawls === 1 ? "crawl is" : "crawls are"} running`, icon: "crawl", view: "crawler", tone: "bg-accent-soft text-accent-ink" });
  }
  if (stats.sitesChanged > 0) {
    items.push({ text: `${pages(stats.sitesChanged)} changed`, icon: "activity", view: "monitoring", tone: "bg-caution-soft text-caution" });
  }
  if (stats.sitesFailing > 0) {
    items.push({ text: `${pages(stats.sitesFailing)} could not be checked`, icon: "alert", view: "monitoring", tone: "bg-negative-soft text-negative" });
  }
  if (items.length === 0) return null;

  return (
    <ul className="flex flex-wrap gap-2" aria-label="Needs attention">
      {items.map((item) => (
        <li key={item.text}>
          <a href={`#${item.view}`} className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-[13px] font-medium hover:underline ${item.tone}`}>
            <Icon name={item.icon} />
            {item.text}
            <Icon name="arrowRight" className="h-3.5 w-3.5" />
          </a>
        </li>
      ))}
    </ul>
  );
}
