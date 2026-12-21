"use client";

import React, { useState } from "react";
import { PreviewTable } from "@/components/dataset/PreviewTable";
import { Badge, type BadgeTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader, StateMessage } from "@/components/ui/Card";
import { Field, inputClass, Notice, textareaClass } from "@/components/ui/Field";
import { Menu, MenuItem } from "@/components/ui/Menu";
import { useToast } from "@/components/ui/Toast";
import { Working } from "@/components/ui/Working";
import { api, errorText } from "@/lib/api-client";
import { EXPORT_FORMATS, exportFileName, exportRows, type ExportFormat } from "@/lib/dataset/export";
import type { DatasetRow } from "@/lib/dataset/table";
import { timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks/useApi";
import { useCopy } from "@/lib/hooks/useCopy";
import { downloadFile, extractDomain } from "@/lib/utils";
import type { DatasetDetail } from "@/types/dataset";

const PRESETS = [
  { label: "Products", prompt: "Extract all products with name, price, rating, and image URL" },
  { label: "Job listings", prompt: "Extract all job listings with title, company, salary, and location" },
  { label: "Team members", prompt: "Extract team members with name, role, email, and photo" },
  { label: "Pricing plans", prompt: "Extract all pricing plans with tier name, monthly price, and key features" },
  { label: "FAQs", prompt: "Extract all frequently asked questions and answers" },
];

/** One saved run, as GET /api/v1/extractions returns it. */
interface Extraction {
  id: number;
  status: "success" | "empty" | "failed" | "unavailable";
  method: "structured-data" | "ai" | "none";
  model: string | null;
  instruction: string;
  itemCount: number;
  duplicatesRemoved: number;
  errorMessage: string | null;
  warnings: string[];
  items: DatasetRow[];
  startedAt: string;
  source: { url: string | null; finalUrl: string | null };
}

const STATUS: Record<Extraction["status"], { label: string; tone: BadgeTone }> = {
  success: { label: "Completed", tone: "positive" },
  empty: { label: "Nothing found", tone: "neutral" },
  failed: { label: "Failed", tone: "negative" },
  unavailable: { label: "AI unavailable", tone: "negative" },
};

const HISTORY_URL = "/api/v1/extractions?limit=10";

/** Reads records such as products or jobs from a page, following an instruction. */
export function ExtractionPanel({
  initialUrl,
  selectedModel,
  onChanged,
  onOpenDataset,
}: {
  initialUrl: string;
  selectedModel: string;
  onChanged: () => void;
  onOpenDataset: (id: number) => void;
}) {
  const [url, setUrl] = useState(initialUrl);
  const [prompt, setPrompt] = useState(PRESETS[0].prompt);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const history = useApi<{ extractions: Extraction[] }>(HISTORY_URL);
  const runs = history.data?.extractions;
  const open = runs?.find((r) => r.id === openId);

  async function extract(e: React.FormEvent) {
    e.preventDefault();
    const entered = url.trim();
    const target = /^[a-z][a-z0-9+.-]*:/i.test(entered) ? entered : `https://${entered}`;
    setRunning(true);
    setError(null);
    setOpenId(null);
    try {
      const result = await api<{ extraction: { id: number | null } }>("/api/v1/extract-structured", {
        body: { url: target, prompt: prompt.trim(), model: selectedModel || undefined },
      });
      setOpenId(result.extraction.id);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setRunning(false);
      await history.reload();
      onChanged();
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <form onSubmit={extract} className="space-y-4 p-5">
          <Field label="Web page address">
            <input
              type="text"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="https://example.com/products"
              value={url}
              maxLength={2048}
              onChange={(e) => setUrl(e.target.value)}
              className={inputClass}
            />
          </Field>
          <div>
            <Field label="What should be extracted?" hint="Name the kind of item and the details you need. Values that are not on the page stay empty.">
              <textarea rows={2} value={prompt} maxLength={2000} onChange={(e) => setPrompt(e.target.value)} className={textareaClass} />
            </Field>
            <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Examples">
              {PRESETS.map((p) => (
                <Button key={p.label} size="sm" aria-pressed={prompt === p.prompt} variant={prompt === p.prompt ? "primary" : "secondary"} onClick={() => setPrompt(p.prompt)}>
                  {p.label}
                </Button>
              ))}
            </div>
          </div>
          <Button type="submit" variant="primary" icon="layers" loading={running} disabled={!url.trim() || !prompt.trim()}>
            {running ? "Extracting…" : "Extract records"}
          </Button>
        </form>
      </Card>

      {running && <Working>Reading the page and looking for records. With the AI model this can take a few minutes.</Working>}
      {error && <Notice>{error}</Notice>}

      {open && <ExtractionResult key={open.id} extraction={open} onChanged={onChanged} onOpenDataset={onOpenDataset} />}

      <Card>
        <CardHeader title="Recent extractions" />
        {!runs ? (
          history.error ? (
            <StateMessage tone="error" icon="alert" title="Earlier extractions could not be loaded" action={<Button icon="refresh" onClick={history.reload}>Try again</Button>}>
              {history.error}
            </StateMessage>
          ) : (
            <p className="px-5 py-6 text-sm text-ink-muted">Loading…</p>
          )
        ) : runs.length === 0 ? (
          <StateMessage icon="layers" title="No extractions yet">
            Results stay here, so you can open them again or save them as a dataset.
          </StateMessage>
        ) : (
          <ul className="divide-y divide-line">
            {runs.map((r) => (
              <li key={r.id}>
                <button
                  type="button"
                  aria-current={r.id === openId || undefined}
                  onClick={() => {
                    setError(null);
                    setOpenId(r.id === openId ? null : r.id);
                  }}
                  className={`flex w-full items-center justify-between gap-4 px-5 py-3 text-left hover:bg-subtle ${r.id === openId ? "bg-subtle" : ""}`}
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-ink">{r.instruction}</span>
                    <span className="block truncate text-[13px] text-ink-faint">
                      {r.source.url ? extractDomain(r.source.url) : "Provided text"} · {r.itemCount} {r.itemCount === 1 ? "record" : "records"} · {timeAgo(r.startedAt)}
                    </span>
                  </span>
                  <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function ExtractionResult({
  extraction: x,
  onChanged,
  onOpenDataset,
}: {
  extraction: Extraction;
  onChanged: () => void;
  onOpenDataset: (id: number) => void;
}) {
  const { toast } = useToast();
  const copy = useCopy();
  const [saving, setSaving] = useState(false);
  const page = x.source.finalUrl ?? x.source.url;
  const name = `Records from ${page ? extractDomain(page) : "text"}`;

  async function saveDataset() {
    setSaving(true);
    try {
      const rows = page ? x.items.map((item) => ({ ...item, sourceUrl: page })) : x.items;
      const { dataset } = await api<{ dataset: DatasetDetail }>("/api/v1/datasets", {
        body: { name, description: x.instruction.slice(0, 1_000), rows },
      });
      toast("Saved as a dataset.", "success");
      onChanged();
      onOpenDataset(dataset.id);
    } catch (err) {
      toast(errorText(err), "error");
      setSaving(false);
    }
  }

  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-ink">
            {x.status === "success" ? `${x.itemCount} ${x.itemCount === 1 ? "record" : "records"} extracted` : STATUS[x.status].label}
          </h2>
          {page && (
            <a href={page} target="_blank" rel="noopener noreferrer" className="mt-0.5 block break-all text-[13px] text-accent-ink hover:underline">
              {page}
            </a>
          )}
          {x.status === "success" && (
            <p className="mt-0.5 text-[13px] text-ink-faint">
              {x.method === "structured-data" ? "Read from data the page publishes about itself" : `Found by ${x.model ?? "the AI model"} and checked against the page`}
              {x.duplicatesRemoved > 0 && ` · ${x.duplicatesRemoved} duplicates removed`}
            </p>
          )}
        </div>
        {x.items.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button icon="copy" onClick={() => copy(JSON.stringify(x.items, null, 2), "JSON")}>
              Copy JSON
            </Button>
            <Menu label="Export" icon="download">
              {(Object.keys(EXPORT_FORMATS) as ExportFormat[]).map((f) => (
                <MenuItem
                  key={f}
                  title={EXPORT_FORMATS[f].label}
                  hint={EXPORT_FORMATS[f].hint}
                  onClick={() => downloadFile(exportFileName(name, f), exportRows(x.items, f, name), EXPORT_FORMATS[f].type)}
                />
              ))}
            </Menu>
            <Button variant="primary" icon="database" loading={saving} onClick={saveDataset}>
              Save as dataset
            </Button>
          </div>
        )}
      </div>
      <div className="space-y-4 p-5">
        {x.warnings.length > 0 && (
          <Notice tone="caution">
            <ul className="space-y-1">
              {x.warnings.map((w) => (
                <li key={w}>{w}</li>
              ))}
            </ul>
          </Notice>
        )}
        {x.items.length > 0 ? (
          <PreviewTable rows={x.items} />
        ) : (
          <p className="text-sm text-ink-muted">
            {x.errorMessage ?? "No matching items were found on this page. Try a page that lists them, or describe them differently."}
          </p>
        )}
      </div>
    </Card>
  );
}
