import React from "react";

export function CrawlerView({ onStart }: { onStart: () => void }) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-white/10 bg-[#0f1117] p-6 shadow-xl">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-purple-400">
            Domain Crawler
          </span>
          <h2 className="text-xl font-bold text-white mt-0.5">Recursive Website Crawler Engine</h2>
          <p className="text-xs text-white/50">
            Crawl entire websites, discover internal domain URLs, and save structured articles.
          </p>
        </div>
        <button
          onClick={onStart}
          className="rounded-2xl bg-purple-600 hover:bg-purple-500 px-5 py-3 text-xs font-bold text-white transition shadow-lg shadow-purple-600/20"
        >
          Launch Website Crawl
        </button>
      </div>
    </div>
  );
}
