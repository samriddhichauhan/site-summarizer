"use client";

import React, { useState } from "react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, StateMessage } from "@/components/ui/Card";
import { useConfirm } from "@/components/ui/Confirm";
import { Field, inputClass, Notice } from "@/components/ui/Field";
import { Icon } from "@/components/ui/Icon";
import { PageHeader } from "@/components/ui/Page";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { api, errorText } from "@/lib/api-client";
import { timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks/useApi";
import type { Workflow, WorkflowRun } from "@/types/workflow";
import { RUN_STATUS, RunDetails } from "./RunDetails";
import { WorkflowForm } from "./WorkflowForm";

const POLL_MS = 1_500;

interface WorkflowBuilderProps {
  selectedModel: string;
  onOpenDataset: (id: number) => void;
  /** A run finished or workflows changed. */
  onChanged: () => void;
}

export function WorkflowBuilder({ selectedModel, onOpenDataset, onChanged }: WorkflowBuilderProps) {
  const [polling, setPolling] = useState(false);
  const { data, error, reload } = useApi<{ pipelines: Workflow[] }>("/api/v1/workflows", polling ? POLL_MS : undefined);
  const [creating, setCreating] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const workflows = data?.pipelines;
  const running = workflows?.some((w) => w.runs.some((r) => r.status === "running")) ?? false;
  if (running !== polling) setPolling(running); // follow runs only while there are any
  const selected = workflows?.find((w) => w.id === selectedId) ?? workflows?.[0];

  const create = (
    <Button variant="primary" icon="plus" onClick={() => setCreating(true)}>
      New workflow
    </Button>
  );

  return (
    <div className="ui space-y-6">
      <PageHeader
        title="Workflows"
        description="Save a series of steps, such as scrape, extract and save as a dataset, and run it on any page."
        action={create}
      />

      {error && workflows && (
        <Notice tone="caution" action={<Button size="sm" onClick={reload}>Try again</Button>}>
          The workflows could not be refreshed. {error}
        </Notice>
      )}

      {!workflows ? (
        <Card>
          {error ? (
            <StateMessage tone="error" icon="alert" title="Your workflows could not be loaded" action={<Button icon="refresh" onClick={reload}>Try again</Button>}>
              {error}
            </StateMessage>
          ) : (
            <div className="space-y-3 p-5" role="status" aria-label="Loading workflows">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          )}
        </Card>
      ) : workflows.length === 0 ? (
        <Card>
          <StateMessage icon="workflow" title="No workflows yet" action={create}>
            Choose the steps once, then run them on a page with one click.
          </StateMessage>
        </Card>
      ) : (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[300px_minmax(0,1fr)]">
          <Card>
            <CardHeader title="Your workflows" />
            <ul className="divide-y divide-line">
              {workflows.map((w) => {
                const last = w.runs[0];
                return (
                  <li key={w.id}>
                    <button
                      type="button"
                      aria-current={w.id === selected?.id || undefined}
                      onClick={() => setSelectedId(w.id)}
                      className={`block w-full px-5 py-3 text-left -outline-offset-2! hover:bg-subtle ${w.id === selected?.id ? "bg-subtle" : ""}`}
                    >
                      <span className="block truncate text-sm font-medium text-ink">{w.name}</span>
                      <span className="mt-0.5 block text-xs text-ink-faint">
                        {w.steps.length} {w.steps.length === 1 ? "step" : "steps"} ·{" "}
                        {last ? `${RUN_STATUS[last.status].label.toLowerCase()} ${timeAgo(last.startedAt)}` : "never run"}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>

          {selected && (
            <WorkflowPanel
              key={selected.id}
              workflow={selected}
              selectedModel={selectedModel}
              onOpenDataset={onOpenDataset}
              reload={async () => {
                await reload();
                onChanged();
              }}
            />
          )}
        </div>
      )}

      {creating && (
        <WorkflowForm
          onClose={() => setCreating(false)}
          onCreated={async (id) => {
            setCreating(false);
            await reload();
            setSelectedId(id);
            onChanged();
          }}
        />
      )}
    </div>
  );
}

function WorkflowPanel({
  workflow,
  selectedModel,
  onOpenDataset,
  reload,
}: {
  workflow: Workflow;
  selectedModel: string;
  onOpenDataset: (id: number) => void;
  reload: () => Promise<void>;
}) {
  const [url, setUrl] = useState(workflow.runs[0]?.targetUrl ?? "");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [runId, setRunId] = useState<number | null>(null);
  const confirm = useConfirm();
  const { toast } = useToast();

  const run = workflow.runs.find((r) => r.id === runId) ?? workflow.runs[0];
  const isRunning = workflow.runs.some((r) => r.status === "running");

  async function start(e: React.FormEvent) {
    e.preventDefault();
    const entered = url.trim();
    if (!entered) return setError("Enter the address of the page to run this on.");
    setStarting(true);
    setError(null);
    try {
      const { run: started } = await api<{ run: WorkflowRun }>("/api/v1/workflows", {
        body: {
          action: "execute",
          background: true,
          pipelineId: workflow.id,
          url: /^[a-z][a-z0-9+.-]*:/i.test(entered) ? entered : `https://${entered}`,
          model: selectedModel || undefined,
        },
      });
      setRunId(started.id);
      await reload();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setStarting(false);
    }
  }

  async function remove() {
    const ok = await confirm({
      title: "Delete this workflow?",
      body: `“${workflow.name}” and its run history will be deleted. Datasets it created are kept.`,
      action: "Delete workflow",
    });
    if (!ok) return;
    try {
      await api(`/api/v1/workflows?id=${workflow.id}`, { method: "DELETE" });
      toast("Workflow deleted.", "success");
      await reload();
    } catch (err) {
      setError(errorText(err));
    }
  }

  return (
    <div className="min-w-0 space-y-6">
      <Card>
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h2 className="break-words text-base font-semibold text-ink">{workflow.name}</h2>
            {workflow.description && <p className="mt-0.5 text-[13px] text-ink-muted">{workflow.description}</p>}
          </div>
          <Button size="sm" variant="danger" icon="trash" onClick={remove} disabled={isRunning}>
            Delete
          </Button>
        </div>
        <ol className="flex flex-wrap items-center gap-2 border-b border-line px-5 py-4" aria-label="Steps">
          {workflow.steps.map((step, i) => (
            <li key={step.id} className="flex items-center gap-2 text-[13px] text-ink">
              {i > 0 && <Icon name="arrowRight" className="h-3.5 w-3.5 text-ink-faint" />}
              <span className="rounded-lg bg-subtle px-2.5 py-1">{step.name}</span>
            </li>
          ))}
        </ol>
        <form onSubmit={start} noValidate className="space-y-3 p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <Field label="Page address" className="min-w-0 flex-1">
              <input
                type="url"
                inputMode="url"
                spellCheck={false}
                placeholder="https://example.com/page"
                value={url}
                onChange={(e) => {
                  setUrl(e.target.value);
                  setError(null);
                }}
                className={inputClass}
              />
            </Field>
            <Button type="submit" variant="primary" icon="play" loading={starting || isRunning} className="h-10!">
              {isRunning ? "Running…" : starting ? "Starting…" : "Run workflow"}
            </Button>
          </div>
          {error && <Notice>{error}</Notice>}
        </form>
      </Card>

      {run ? (
        <RunDetails key={run.id} run={run} onOpenDataset={onOpenDataset} />
      ) : (
        <Card>
          <StateMessage icon="play" title="Not run yet">
            Enter a page address and run the workflow. Every step and its result is shown here.
          </StateMessage>
        </Card>
      )}

      {workflow.runs.length > 1 && (
        <Card>
          <CardHeader title="Earlier runs" description="The last 10 runs" />
          <ul className="divide-y divide-line">
            {workflow.runs.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  aria-current={r.id === run?.id || undefined}
                  onClick={() => setRunId(r.id)}
                  className={`flex w-full items-center justify-between gap-4 px-5 py-2.5 text-left -outline-offset-2! hover:bg-subtle ${r.id === run?.id ? "bg-subtle" : ""}`}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm text-ink">{r.targetUrl ?? "Unknown page"}</span>
                    <span className="block truncate text-xs text-ink-faint">
                      {timeAgo(r.startedAt)}
                      {r.errorMessage && ` · ${r.errorMessage}`}
                    </span>
                  </span>
                  <Badge tone={RUN_STATUS[r.status].tone} pulse={r.status === "running"}>
                    {RUN_STATUS[r.status].label}
                  </Badge>
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
