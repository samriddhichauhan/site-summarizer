"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { useToast } from "@/components/ui/Toast";
import type { Collection } from "@/types/collection";
import { CRAWL_LIMITS, type CrawlJob } from "@/types/crawl";

type Setting = keyof typeof CRAWL_LIMITS;

const FIELDS: { name: Setting; label: string; hint: string; unit: number }[] = [
  { name: "maxPages", label: "Maximum pages", hint: "Failed pages count too", unit: 1 },
  { name: "maxDepth", label: "Maximum depth", hint: "Clicks from the start page", unit: 1 },
  { name: "delayMs", label: "Delay (seconds)", hint: "Pause between requests", unit: 1000 },
  { name: "timeoutMs", label: "Timeout (seconds)", hint: "Longest wait for one page", unit: 1000 },
];

const FIELD_CLASS = "h-10 w-full rounded-lg border border-line-strong bg-canvas px-3 text-sm text-ink";
const defaults = Object.fromEntries(
  FIELDS.map((f) => [f.name, String(CRAWL_LIMITS[f.name].default / f.unit)])
) as Record<Setting, string>;

export function CrawlForm({
  initialUrl,
  collections,
  onStarted,
}: {
  initialUrl: string;
  collections: Collection[];
  onStarted: (job: CrawlJob) => void;
}) {
  const [url, setUrl] = useState(initialUrl);
  const [values, setValues] = useState(defaults);
  const [collectionId, setCollectionId] = useState("");
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const { toast } = useToast();

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!url.trim()) return setError("Enter the address of the website.");
    const settings: Partial<Record<Setting, number>> = {};
    for (const { name, label, unit } of FIELDS) {
      const { min, max } = CRAWL_LIMITS[name];
      const value = Math.round(Number(values[name]) * unit);
      if (!values[name].trim() || !(value >= min && value <= max) || (unit === 1 && value !== Number(values[name]))) {
        return setError(`${label} must be ${unit === 1 ? "a whole number " : ""}between ${min / unit} and ${max / unit}.`);
      }
      settings[name] = value;
    }
    setError("");
    setStarting(true);
    try {
      const res = await fetch("/api/v1/crawl", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim(), ...settings, collectionId: collectionId ? Number(collectionId) : null }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) return setError(data.message || "The crawl could not be started.");
      toast(data.message, "success");
      setUrl("");
      onStarted(data.job);
    } catch {
      setError("The server could not be reached.");
    } finally {
      setStarting(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="New crawl"
        description="Follows links on one website and saves each page as an article. robots.txt is always respected."
      />
      <form onSubmit={submit} noValidate className="space-y-4 p-5">
        <label className="block text-[13px] font-medium text-ink">
          Website address
          <input
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            placeholder="https://example.com"
            value={url}
            aria-describedby={error ? "crawl-error" : undefined}
            onChange={(e) => setUrl(e.target.value)}
            className={`mt-1.5 font-normal placeholder:text-ink-faint ${FIELD_CLASS}`}
          />
        </label>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FIELDS.map(({ name, label, hint, unit }) => (
            <label key={name} className="block text-[13px] font-medium text-ink">
              {label}
              <input
                type="number"
                min={CRAWL_LIMITS[name].min / unit}
                max={CRAWL_LIMITS[name].max / unit}
                step={unit === 1 ? 1 : 0.5}
                value={values[name]}
                onChange={(e) => setValues({ ...values, [name]: e.target.value })}
                className={`mt-1.5 font-normal ${FIELD_CLASS}`}
              />
              <span className="mt-1 block text-xs font-normal text-ink-faint">
                {hint}, {CRAWL_LIMITS[name].min / unit}–{CRAWL_LIMITS[name].max / unit}
              </span>
            </label>
          ))}
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          {collections.length > 0 ? (
            <label className="block text-[13px] font-medium text-ink sm:w-60">
              Save to folder
              <select
                value={collectionId}
                onChange={(e) => setCollectionId(e.target.value)}
                className={`mt-1.5 font-normal ${FIELD_CLASS}`}
              >
                <option value="">No folder</option>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <span />
          )}
          <Button type="submit" variant="primary" size="lg" icon="crawl" loading={starting}>
            Start crawl
          </Button>
        </div>
        {error && (
          <p id="crawl-error" role="alert" className="text-[13px] text-negative">
            {error}
          </p>
        )}
      </form>
    </Card>
  );
}
