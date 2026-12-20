import React from "react";
import { Badge } from "@/components/ui/Badge";
import { Button, buttonClass } from "@/components/ui/Button";
import { Card, CardHeader, StateMessage } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { timeAgo } from "@/lib/format";
import type { RecentDataset } from "@/types/dashboard";

function sourceLabel(sources: string[]) {
  if (sources.length === 0) return "Not recorded";
  return sources.length === 1 ? sources[0] : `${sources[0]} and others`;
}

export function RecentDatasets({ datasets, onOpen }: { datasets: RecentDataset[] | null; onOpen: (id: number) => void }) {
  return (
    <Card>
      <CardHeader
        title="Recent datasets"
        action={
          <a href="#datasets" className="text-[13px] font-medium text-accent-ink hover:underline">
            Dataset Studio
          </a>
        }
      />
      {datasets === null ? (
        <div className="space-y-3 p-5" aria-hidden="true">
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3" />
        </div>
      ) : datasets.length === 0 ? (
        <StateMessage
          icon="database"
          title="No datasets yet"
          action={
            <a href="#datasets" className={buttonClass({ size: "sm" })}>
              Create a dataset
            </a>
          }
        >
          Clean your saved articles in Dataset Studio and save the result under a name.
        </StateMessage>
      ) : (
        <div className="relative overflow-x-auto">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead>
              <tr className="border-b border-line text-xs text-ink-faint">
                <th scope="col" className="px-5 py-2.5 font-medium">Name</th>
                <th scope="col" className="px-3 py-2.5 text-right font-medium">Records</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Source</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Last updated</th>
                <th scope="col" className="px-3 py-2.5 font-medium">Status</th>
                <th scope="col" className="px-5 py-2.5"><span className="sr-only">Action</span></th>
              </tr>
            </thead>
            <tbody>
              {datasets.map((d) => (
                <tr key={d.id} className="border-b border-line text-ink-muted last:border-0 hover:bg-subtle">
                  <th scope="row" className="max-w-64 truncate px-5 py-3 font-medium text-ink" title={d.name}>{d.name}</th>
                  <td className="px-3 py-3 text-right tabular-nums">{d.rowCount.toLocaleString("en")}</td>
                  <td className="px-3 py-3" title={d.sources.join(", ") || undefined}>{sourceLabel(d.sources)}</td>
                  <td className="px-3 py-3"><time dateTime={d.updatedAt}>{timeAgo(d.updatedAt)}</time></td>
                  <td className="px-3 py-3">{d.rowCount > 0 ? <Badge tone="positive">Ready</Badge> : <Badge>Empty</Badge>}</td>
                  <td className="px-5 py-2 text-right">
                    <Button variant="ghost" size="sm" onClick={() => onOpen(d.id)} aria-label={`View ${d.name}`}>View</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
