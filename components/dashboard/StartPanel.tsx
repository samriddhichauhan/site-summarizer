import React from "react";
import { ScrapeForm, type ScrapeFormProps } from "@/components/scraper/ScrapeForm";

/** What the platform does, and the one field needed to start. */
export function StartPanel(form: ScrapeFormProps) {
  return (
    <section aria-labelledby="welcome">
      <h1 id="welcome" className="text-2xl font-semibold tracking-tight text-ink">
        Welcome to DataForge AI
      </h1>
      <p className="mb-5 mt-1.5 max-w-2xl text-sm leading-relaxed text-ink-muted">
        Turn web pages into clean, structured data. Scrape a page or crawl a whole site, build datasets, and ask
        questions about what you have collected.
      </p>
      <ScrapeForm {...form} />
    </section>
  );
}
