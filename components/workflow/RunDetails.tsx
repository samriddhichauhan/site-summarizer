"use client";

import React from "react";
import { PreviewTable } from "@/components/dataset/PreviewTable";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Notice } from "@/components/ui/Field";
import { Markdown } from "@/components/ui/Markdown";
import { Skeleton } from "@/components/ui/Skeleton";
import type { DatasetRow } from "@/lib/dataset/table";
import { timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks/useApi";
import { downloadFile } from "@/lib/utils";
import type { WorkflowRun, WorkflowRunDetail, WorkflowStepResult, WorkflowStepStatus } from "@/types/workflow";

export const RUN_STATUS: Record<WorkflowRun["status"], { label: string; tone: BadgeTone }> = {
  running: { label: "Running", tone: "accent" },
  success: { label: "Completed", tone: "positive" },
  failed: { label: "Failed", tone: "negative" },
};

const STEP_STATUS: Record<WorkflowStepStatus, { label: string; tone: BadgeTone }> = {
  pending: { label: "Waiting", tone: "neutral" },
  running: { label: "Running", tone: "accent" },
  success: { label: "Done", tone: "positive" },
  warning: { label: "Done with a note", tone: "caution" },
  failed: { label: "Failed", tone: "negative" },
  skipped: { label: "Not run", tone: "neutral" },
};

function duration(step: WorkflowStepResult): string | null {
  if (!step.startedAt || !step.finishedAt) return null;
  return `${((Date.parse(step.finishedAt) - Date.parse(step.startedAt)) / 1000).toFixed(1)} s`;
}

/** What happened in one run, step by step, and its result. */
export function RunDetails({ run, onOpenDataset }: { run: WorkflowRun; onOpenDataset: (id: number) => void }) {
  const warned = run.status === "success" && run.steps.some((s) => s.status === "warning");
  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-ink">Run from {timeAgo(run.startedAt)}</h2>
          <p className="mt-0.5 truncate text-[13px] text-ink-faint">{run.targetUrl}</p>
        </div>
        <span role="status">
          <Badge tone={warned ? "caution" : RUN_STATUS[run.status].tone} pulse={run.status === "running"}>
            {warned ? "Completed with notes" : RUN_STATUS[run.status].label}
          </Badge>
        </span>
      </div>

      <div className="space-y-5 p-5">
        {run.errorMessage && <Notice>{run.errorMessage}</Notice>}
        {run.steps.length > 0 ? (
          <ol className="divide-y divide-line rounded-lg border border-line">
            {run.steps.map((step, i) => {
              const status = STEP_STATUS[step.status];
              return (
                <li key={step.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5 px-4 py-3">
                  <div className="min-w-0 flex-1 basis-48">
                    <p className="text-sm font-medium text-ink">
                      {i + 1}. {step.name}
                    </p>
                    {step.message && (
                      <p className={`mt-0.5 break-words text-[13px] ${step.status === "failed" ? "text-negative" : "text-ink-muted"}`}>{step.message}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-3 text-xs tabular-nums text-ink-faint">
                    {duration(step)}
                    <Badge tone={status.tone} pulse={step.status === "running"}>
                      {status.label}
                    </Badge>
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="text-[13px] text-ink-muted">This run is from an earlier version, which did not record its steps.</p>
        )}

        {run.status === "success" && <RunOutput runId={run.id} onOpenDataset={onOpenDataset} />}

        {run.logs.length > 0 && (
          <details>
            <summary className="text-[13px] font-medium text-ink-muted">Technical log</summary>
            <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-subtle p-3 font-mono text-xs leading-relaxed text-ink-muted">
              {run.logs.join("\n")}
            </pre>
          </details>
        )}
      </div>
    </Card>
  );
}

function RunOutput({ runId, onOpenDataset }: { runId: number; onOpenDataset: (id: number) => void }) {
  const { data, error, reload } = useApi<{ run: WorkflowRunDetail }>(`/api/v1/workflows?runId=${runId}`);
  if (error) {
    return (
      <Notice action={<Button size="sm" onClick={reload}>Try again</Button>}>
        The result could not be loaded. {error}
      </Notice>
    );
  }
  if (!data) return <Skeleton className="h-24 w-full" />;

  const output = data.run.output;
  if (!output) return null;
  const records = Array.isArray(output.records) ? (output.records as DatasetRow[]) : [];
  const dataset = output.dataset as { id: number; name: string } | undefined;
  const text = [output.summary, output.content].find((t): t is string => typeof t === "string" && t.trim() !== "");

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-ink">Result</h3>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" icon="download" onClick={() => downloadFile(`workflow-run-${runId}.json`, JSON.stringify(output, null, 2), "application/json")}>
            Download JSON
          </Button>
          {dataset && (
            <Button size="sm" variant="primary" icon="database" onClick={() => onOpenDataset(dataset.id)}>
              Open dataset
            </Button>
          )}
        </div>
      </div>
      {records.length > 0 ? (
        <PreviewTable rows={records} />
      ) : (
        text && (
          <div className="max-h-80 overflow-y-auto rounded-lg border border-line p-4">
            <Markdown text={text.length > 5_000 ? `${text.slice(0, 5_000)}…` : text} className="text-sm leading-relaxed text-ink" />
          </div>
        )
      )}
    </div>
  );
}
