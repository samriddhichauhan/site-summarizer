"use client";

import React, { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import type { Collection } from "@/types/collection";

interface StartPanelProps {
  url: string;
  onUrlChange: (url: string) => void;
  collections: Collection[];
  collectionId: number | null;
  onCollectionChange: (id: number | null) => void;
  scraping: boolean;
  scrapeError: string | null;
  onScrape: () => void;
  onCrawl: () => void;
}

/** What the platform does, and the one field needed to start. */
export function StartPanel({
  url,
  onUrlChange,
  collections,
  collectionId,
  onCollectionChange,
  scraping,
  scrapeError,
  onScrape,
  onCrawl,
}: StartPanelProps) {
  const field = useRef<HTMLInputElement>(null);
  const [missing, setMissing] = useState(false);
  const error = missing ? "Enter the address of a web page first." : scrapeError;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!url.trim()) {
      setMissing(true);
      field.current?.focus();
      return;
    }
    onScrape();
  }

  return (
    <section aria-labelledby="welcome">
      <h1 id="welcome" className="text-2xl font-semibold tracking-tight text-ink">
        Welcome to DataForge AI
      </h1>
      <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-muted">
        Turn web pages into clean, structured data. Scrape a page or crawl a whole site, build datasets, and ask
        questions about what you have collected.
      </p>

      <form onSubmit={submit} noValidate className="mt-5 rounded-xl border border-line bg-surface p-3 shadow-card">
        <div className="flex flex-col gap-2.5 lg:flex-row">
          <div className="relative min-w-0 flex-1">
            <Icon name="globe" className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-ink-faint" />
            <input
              ref={field}
              type="url"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              aria-label="Web page address"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? "start-error" : undefined}
              placeholder="https://example.com/article"
              value={url}
              disabled={scraping}
              onChange={(e) => {
                setMissing(false);
                onUrlChange(e.target.value);
              }}
              className={`h-11 w-full rounded-lg border bg-canvas pl-10 pr-3 text-sm text-ink placeholder:text-ink-faint ${
                error ? "border-negative" : "border-line-strong"
              }`}
            />
          </div>
          {collections.length > 0 && (
            <select
              aria-label="Save to folder"
              value={collectionId ?? ""}
              onChange={(e) => onCollectionChange(e.target.value ? Number(e.target.value) : null)}
              className="h-11 rounded-lg border border-line-strong bg-canvas px-3 text-sm text-ink lg:w-40"
            >
              <option value="">No folder</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
          <div className="flex flex-col gap-2.5 sm:flex-row">
            <Button type="submit" variant="primary" size="lg" loading={scraping} className="sm:flex-1">
              {scraping ? "Extracting…" : "Extract & Summarize"}
            </Button>
            <Button size="lg" icon="crawl" onClick={onCrawl} disabled={scraping} className="sm:flex-1">
              Start Crawling
            </Button>
          </div>
        </div>
        <p id="start-error" role="status" className={`px-1 text-[13px] ${error ? "text-negative" : "text-ink-faint"}`}>
          {error ? (
            <span className="mt-2.5 block">{error}</span>
          ) : (
            scraping && <span className="mt-2.5 block">Reading the page and writing a summary. This can take up to a minute.</span>
          )}
        </p>
      </form>
    </section>
  );
}
