"use client";

import React, { useState } from "react";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, StateMessage } from "@/components/ui/Card";
import { useConfirm } from "@/components/ui/Confirm";
import { Field, inputClass, Notice } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/Page";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { api, errorText } from "@/lib/api-client";
import { timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks/useApi";
import type { MonitoredSite, SiteCheck } from "@/types/monitor";

const FREQUENCIES = [
  { hours: 1, label: "Every hour" },
  { hours: 6, label: "Every 6 hours" },
  { hours: 12, label: "Every 12 hours" },
  { hours: 24, label: "Every day" },
  { hours: 168, label: "Every week" },
  { hours: 720, label: "Every 30 days" },
];
const frequencyLabel = (hours: number) => FREQUENCIES.find((f) => f.hours === hours)?.label ?? `Every ${hours} hours`;

const CHECK_RESULT: Record<SiteCheck["result"], { label: string; tone: BadgeTone }> = {
  unchanged: { label: "No changes", tone: "positive" },
  changed: { label: "Changed", tone: "caution" },
  failed: { label: "Failed", tone: "negative" },
};

function statusOf(site: MonitoredSite): { label: string; tone: BadgeTone } {
  if (site.lastError) return { label: "Last check failed", tone: "negative" };
  if (site.unreviewedChange) return { label: "Changed", tone: "caution" };
  if (site.paused) return { label: "Paused", tone: "neutral" };
  if (!site.lastCheckedAt) return { label: "Waiting for first check", tone: "neutral" };
  return { label: "No new changes", tone: "positive" };
}

function nextCheck(site: MonitoredSite): string | null {
  if (!site.nextCheckAt || !site.lastCheckedAt) return null;
  return Date.parse(site.nextCheckAt) <= Date.now() ? "due now" : timeAgo(site.nextCheckAt);
}

const withScheme = (entered: string) => (/^[a-z][a-z0-9+.-]*:/i.test(entered) ? entered : `https://${entered}`);

export function SiteMonitorManager({ onChanged }: { onChanged: () => void }) {
  const { data, error, reload } = useApi<{ sites: MonitoredSite[] }>("/api/v1/monitor", 30_000);
  const sites = data?.sites;
  const changed = sites?.filter((s) => s.unreviewedChange).length ?? 0;
  const failing = sites?.filter((s) => s.lastError).length ?? 0;

  async function refresh() {
    await reload();
    onChanged();
  }

  return (
    <div className="ui space-y-6">
      <PageHeader
        title="Site Monitor"
        description="Checks pages regularly and shows which lines of text appeared or disappeared. Checks run while DataForge AI is running; missed checks run at the next start."
      />
      <AddSiteForm onAdded={refresh} />

      {sites && changed + failing > 0 && (
        <Notice tone="caution">
          {[
            changed > 0 && `${changed} ${changed === 1 ? "page has" : "pages have"} changes to review`,
            failing > 0 && `${failing} ${failing === 1 ? "page" : "pages"} could not be read at the last check`,
          ]
            .filter(Boolean)
            .join(". ")}
          .
        </Notice>
      )}
      {error && sites && (
        <Notice tone="caution" action={<Button size="sm" onClick={reload}>Try again</Button>}>
          The status could not be refreshed. {error}
        </Notice>
      )}

      {!sites ? (
        <Card>
          {error ? (
            <StateMessage
              tone="error"
              icon="alert"
              title="Your monitored pages could not be loaded"
              action={<Button icon="refresh" onClick={reload}>Try again</Button>}
            >
              {error}
            </StateMessage>
          ) : (
            <div className="space-y-3 p-5" role="status" aria-label="Loading monitored pages">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          )}
        </Card>
      ) : sites.length === 0 ? (
        <Card>
          <StateMessage icon="activity" title="No pages monitored yet">
            Add a page above. The first check stores its text, and later checks compare with it.
          </StateMessage>
        </Card>
      ) : (
        <ul className="space-y-4">
          {sites.map((site) => (
            <li key={site.id}>
              <SiteCard site={site} onChanged={refresh} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AddSiteForm({ onAdded }: { onAdded: () => Promise<void> }) {
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [hours, setHours] = useState(24);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const entered = url.trim();
    if (!entered) return setError("Enter the address of the page to watch.");
    setSaving(true);
    setError(null);
    try {
      const { site } = await api<{ site: MonitoredSite }>("/api/v1/monitor", {
        body: { url: withScheme(entered), name: name.trim() || undefined, frequencyHours: hours },
      });
      setUrl("");
      setName("");
      toast(`${site.name} is now monitored. The first check starts within a minute.`, "success");
      await onAdded();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <form onSubmit={submit} noValidate className="space-y-3 p-5">
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_180px_auto]">
          <Field label="Page address">
            <input
              type="url"
              inputMode="url"
              spellCheck={false}
              placeholder="https://example.com/pricing"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setError(null);
              }}
              className={inputClass}
            />
          </Field>
          <Field label="Name (optional)">
            <input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} className={inputClass} />
          </Field>
          <Field label="Check">
            <select value={hours} onChange={(e) => setHours(Number(e.target.value))} className={inputClass}>
              {FREQUENCIES.map((f) => (
                <option key={f.hours} value={f.hours}>
                  {f.label}
                </option>
              ))}
            </select>
          </Field>
          <Button type="submit" variant="primary" icon="plus" loading={saving} className="h-10!">
            Monitor page
          </Button>
        </div>
        {error && <Notice>{error}</Notice>}
      </form>
    </Card>
  );
}

function SiteCard({ site, onChanged }: { site: MonitoredSite; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState<"check" | "other" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const confirm = useConfirm();
  const { toast } = useToast();
  const status = statusOf(site);
  const latestChange = site.unreviewedChange ? site.checks.find((c) => c.result === "changed") : undefined;

  async function act(action: "check" | "pause" | "resume" | "acknowledge") {
    setBusy(action === "check" ? "check" : "other");
    setError(null);
    try {
      const answer = await api<{ data?: { hasChanges: boolean } }>("/api/v1/monitor", { body: { action, siteId: site.id } });
      if (action === "check") {
        const first = !site.checks.some((c) => c.result !== "failed");
        toast(
          first
            ? `${site.name} was read. Later checks compare with this version.`
            : answer.data?.hasChanges
              ? `${site.name} has changed.`
              : `${site.name} has not changed.`,
          "success"
        );
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
      await onChanged(); // failed checks are recorded too
    }
  }

  async function remove() {
    const ok = await confirm({
      title: "Stop monitoring this page?",
      body: `“${site.name}” and its check history will be deleted.`,
      action: "Stop monitoring",
    });
    if (!ok) return;
    setBusy("other");
    try {
      await api(`/api/v1/monitor?id=${site.id}`, { method: "DELETE" });
      await onChanged();
    } catch (err) {
      setError(errorText(err));
      setBusy(null);
    }
  }

  const next = nextCheck(site);

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-4 p-5">
        <div className="min-w-0 flex-1 basis-64">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="min-w-0 break-words text-base font-semibold text-ink">{site.name}</h2>
            <Badge tone={status.tone}>{status.label}</Badge>
            {site.paused && status.label !== "Paused" && <Badge>Paused</Badge>}
          </div>
          <a href={site.url} target="_blank" rel="noopener noreferrer" className="mt-1 block break-all text-[13px] text-accent-ink hover:underline">
            {site.url}
          </a>
          <p className="mt-1.5 text-[13px] text-ink-faint">
            {frequencyLabel(site.frequencyHours)} · {site.lastCheckedAt ? `last checked ${timeAgo(site.lastCheckedAt)}` : "not checked yet"}
            {next && ` · next check ${next}`} · {site.changesCount} {site.changesCount === 1 ? "change" : "changes"} so far
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button icon="refresh" loading={busy === "check"} disabled={busy !== null} onClick={() => act("check")}>
            {busy === "check" ? "Checking…" : "Check now"}
          </Button>
          <Button icon={site.paused ? "play" : "pause"} disabled={busy !== null} onClick={() => act(site.paused ? "resume" : "pause")}>
            {site.paused ? "Resume" : "Pause"}
          </Button>
          <Button variant="danger" icon="trash" disabled={busy !== null} onClick={remove} aria-label={`Stop monitoring ${site.name}`}>
            Remove
          </Button>
        </div>
      </div>

      {(error || site.lastError) && <Notice className="mx-5 mb-5">{error ?? `The last check failed: ${site.lastError}`}</Notice>}

      {latestChange && (
        <div className="mx-5 mb-5 rounded-xl border border-line p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-medium text-ink">
              Changed {timeAgo(latestChange.at)}. {latestChange.summary}
            </p>
            <Button size="sm" icon="check" disabled={busy !== null} onClick={() => act("acknowledge")}>
              Mark as reviewed
            </Button>
          </div>
          <Diff check={latestChange} />
        </div>
      )}

      {site.checks.length > 0 && (
        <details className="border-t border-line">
          <summary className="px-5 py-3 text-[13px] font-medium text-ink-muted hover:text-ink">
            Check history (last {site.checks.length})
          </summary>
          <ul className="max-h-96 divide-y divide-line overflow-y-auto border-t border-line">
            {site.checks.map((check) => (
              <li key={check.id} className="px-5 py-3">
                <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[13px]">
                  <time dateTime={check.at} className="text-ink">
                    {new Date(check.at).toLocaleString("en", { dateStyle: "medium", timeStyle: "short" })}
                  </time>
                  <span className="min-w-0 flex-1 text-ink-faint">
                    {check.error ?? check.summary ?? `${check.wordCount.toLocaleString("en")} words`}
                  </span>
                  <Badge tone={CHECK_RESULT[check.result].tone}>{CHECK_RESULT[check.result].label}</Badge>
                </div>
                {check.result === "changed" && check.added.length + check.removed.length > 0 && (
                  <details className="mt-2">
                    <summary className="text-[13px] text-accent-ink">Show what changed</summary>
                    <Diff check={check} />
                  </details>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </Card>
  );
}

function Diff({ check }: { check: SiteCheck }) {
  const lines = [...check.removed.map((text) => ({ text, added: false })), ...check.added.map((text) => ({ text, added: true }))];
  if (lines.length === 0) return null;
  return (
    <ul className="mt-3 max-h-72 space-y-1 overflow-y-auto text-[13px] leading-relaxed">
      {lines.map((line, i) => (
        <li key={i} className={`flex gap-2 rounded-md px-2.5 py-1 ${line.added ? "bg-positive-soft text-positive" : "bg-negative-soft text-negative"}`}>
          <span aria-hidden="true">{line.added ? "+" : "−"}</span>
          <span className="min-w-0 break-words">
            <span className="sr-only">{line.added ? "Added: " : "Removed: "}</span>
            {line.text}
          </span>
        </li>
      ))}
    </ul>
  );
}
