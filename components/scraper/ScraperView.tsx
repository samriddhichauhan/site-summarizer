"use client";

import React from "react";

interface ScraperViewProps {
  url: string;
  onUrlChange: (url: string) => void;
  loading: boolean;
  onScrape: () => void;
  onOpenExtraction: () => void;
  /** The article reader. */
  children: React.ReactNode;
}

export function ScraperView({ url, onUrlChange, loading, onScrape, onOpenExtraction, children }: ScraperViewProps) {
  return (
    <section className="grid flex-1 grid-cols-1 gap-6 xl:grid-cols-[400px_minmax(0,1fr)] items-start">
      <aside className="space-y-6 rounded-3xl border border-white/10 bg-[#0f1117] p-5 shadow-2xl">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-400">
            Dual Scraper Engine
          </span>
          <h2 className="text-xl font-bold tracking-tight text-white mt-0.5">
            Web Content Scraper
          </h2>
          <p className="mt-1 text-xs text-white/50 leading-relaxed">
            Support for SPA frameworks (React, Vue, Next.js), screenshots, and Readability extraction.
          </p>
        </div>

        <div className="space-y-3">
          <input
            type="url"
            placeholder="https://example.com"
            value={url}
            onChange={(e) => onUrlChange(e.target.value)}
            className="h-12 w-full rounded-2xl border border-white/10 bg-black/40 px-4 text-xs text-white outline-none"
          />

          <button
            onClick={onScrape}
            disabled={loading || !url.trim()}
            className="h-12 w-full rounded-2xl bg-indigo-600 hover:bg-indigo-500 font-bold text-xs text-white transition shadow-lg disabled:opacity-40"
          >
            {loading ? "Scraping..." : "Scrape & Extract Page"}
          </button>
        </div>

        <div className="border-t border-white/10 pt-4">
          <button
            onClick={() => onOpenExtraction()}
            className="w-full rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs font-bold text-emerald-400 hover:bg-emerald-500 hover:text-white transition"
          >
            ✨ Custom AI Schema Extraction
          </button>
        </div>
      </aside>

      <div className="min-w-0">{children}</div>
    </section>
  );
}
