"use client";

import React, { useState } from "react";
import { ExtractionPanel } from "@/components/extraction/ExtractionPanel";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card, StateMessage } from "@/components/ui/Card";
import { Notice } from "@/components/ui/Field";
import { Markdown } from "@/components/ui/Markdown";
import { PageHeader, Segmented } from "@/components/ui/Page";
import { Working } from "@/components/ui/Working";
import type { Note } from "@/types/note";
import { ScrapeForm, type ScrapeFormProps } from "./ScrapeForm";

/** How the latest scrape of this visit ended. */
export type ScrapeOutcome =
  | { ok: true; note: Note; cached: boolean; message: string; isFallback: boolean; warnings: string[] }
  | { ok: false; url: string; message: string; code?: string };

const ADVICE: Record<string, string> = {
  blocked: "The website refuses automated visits. Another page of the site, or a different source, may work.",
  not_found: "Check the address for typing mistakes, or open it in your browser.",
  timeout: "The website answered too slowly. Trying again later often helps.",
  empty_content: "The page has no readable text, for example because it needs a login or only shows images.",
  unsupported_content: "Only web pages can be read, not files such as images, videos or archives.",
};

interface ScraperViewProps extends Omit<ScrapeFormProps, "scrapeError"> {
  outcome: ScrapeOutcome | null;
  selectedModel: string;
  onOpenNote: (note: Note) => void;
  /** Reads a saved page again. */
  onRescrape: (url: string) => void;
  onOpenBuilder: () => void;
  onOpenDataset: (id: number) => void;
  onChanged: () => void;
}

export function ScraperView({ outcome, selectedModel, onOpenNote, onRescrape, onOpenBuilder, onOpenDataset, onChanged, ...form }: ScraperViewProps) {
  const [mode, setMode] = useState<"article" | "records">("article");
  const [extractUrl, setExtractUrl] = useState("");

  function extractFrom(url: string) {
    setExtractUrl(url);
    setMode("records");
  }

  return (
    <div className="ui space-y-6">
      <PageHeader
        title="Web Scraper"
        description="Save a page as an article with a summary, or pull records such as products and jobs out of it."
        action={
          <Button icon="layers" onClick={onOpenBuilder}>
            Scrape a list of pages
          </Button>
        }
      />
      <Segmented
        label="What to get from the page"
        value={mode}
        onChange={setMode}
        options={[
          { value: "article", label: "Article and summary" },
          { value: "records", label: "Structured records" },
        ]}
      />

      {mode === "records" ? (
        <ExtractionPanel
          key={extractUrl}
          initialUrl={extractUrl || form.url}
          selectedModel={selectedModel}
          onChanged={onChanged}
          onOpenDataset={onOpenDataset}
        />
      ) : (
        <>
          <ScrapeForm {...form} scrapeError={null} />
          {form.scraping ? (
            <Working>The page is read first, then summarized and saved.</Working>
          ) : !outcome ? (
            <Card>
              <StateMessage icon="globe" title="Enter a web page address to start">
                The result appears here. Every page you scrape is also saved under Articles.
              </StateMessage>
            </Card>
          ) : outcome.ok ? (
            <Success outcome={outcome} onOpen={() => onOpenNote(outcome.note)} onRescrape={() => onRescrape(outcome.note.url)} onExtract={() => extractFrom(outcome.note.url)} />
          ) : (
            <Card>
              <StateMessage
                tone="error"
                icon="alert"
                title="This page could not be scraped"
                action={
                  <Button icon="refresh" onClick={form.onScrape} disabled={!form.url.trim()}>
                    Try again
                  </Button>
                }
              >
                <span className="block break-all font-medium text-ink">{outcome.url}</span>
                <span className="mt-1 block">{outcome.message}</span>
                {outcome.code && ADVICE[outcome.code] && <span className="mt-1 block">{ADVICE[outcome.code]}</span>}
              </StateMessage>
            </Card>
          )}
        </>
      )}
    </div>
  );
}

interface SuccessProps {
  outcome: Extract<ScrapeOutcome, { ok: true }>;
  onOpen: () => void;
  onExtract: () => void;
  onRescrape: () => void;
}

function Success({ outcome, onOpen, onExtract, onRescrape }: SuccessProps) {
  const { note, cached, isFallback, message, warnings } = outcome;
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line p-5">
        <div className="min-w-0 flex-1 basis-64">
          <Badge tone={cached ? "neutral" : "positive"}>{cached ? "Already saved" : "Saved"}</Badge>
          <h2 className="mt-2 break-words text-lg font-semibold text-ink">{note.title}</h2>
          <p className="mt-1 text-[13px] text-ink-faint">
            {note.domainName} · {note.wordCount.toLocaleString("en")} words · {note.readingTime} min read
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {cached && (
            <Button icon="refresh" onClick={onRescrape}>
              Read page again
            </Button>
          )}
          <Button icon="layers" onClick={onExtract}>
            Extract records
          </Button>
          <Button variant="primary" onClick={onOpen}>
            Open article
          </Button>
        </div>
      </div>
      <div className="space-y-4 p-5">
        {(isFallback || cached) && message && <Notice tone={isFallback ? "caution" : "neutral"}>{message}</Notice>}
        {warnings.length > 0 && (
          <Notice tone="caution">
            {warnings.map((w) => (
              <p key={w}>{w}</p>
            ))}
          </Notice>
        )}
        <Markdown text={note.summary || note.tldr || "This page has no summary."} className="text-sm leading-relaxed text-ink" />
      </div>
    </Card>
  );
}
