"use client";

import React, { useEffect, useRef, useState } from "react";
import { Icon, type IconName } from "@/components/ui/Icon";
import { goTo } from "@/lib/hooks/useView";
import { NAV_GROUPS, VIEWS } from "@/lib/navigation";
import type { ChatScopeOptions } from "@/types/chat";
import type { Note } from "@/types/note";

interface Result {
  id: string;
  group: string;
  icon: IconName;
  title: string;
  hint?: string;
  run: () => void;
}

interface GlobalSearchProps {
  onClose: () => void;
  onOpenNote: (note: Note) => void;
  onOpenDataset: (id: number) => void;
  onScrape: (url: string) => void;
  onOpenPlayground: () => void;
}

const MAX_ARTICLES = 6;
const looksLikeUrl = (text: string) => /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(text);

/** Finds pages of the app, saved articles and datasets. Mounted only while open. */
export function GlobalSearch({ onClose, onOpenNote, onOpenDataset, onScrape, onOpenPlayground }: GlobalSearchProps) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [found, setFound] = useState<{ query: string; notes: Note[]; failed: boolean }>({ query: "", notes: [], failed: false });
  const [datasets, setDatasets] = useState<ChatScopeOptions["datasets"]>([]);
  const list = useRef<HTMLDivElement>(null);

  const text = query.trim();
  const needle = text.toLowerCase();

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";
    fetch("/api/assistant/scopes")
      .then((res) => res.json())
      .then((data) => Array.isArray(data.datasets) && setDatasets(data.datasets))
      .catch(() => undefined); // datasets are left out of the results
    return () => {
      document.body.style.overflow = "";
      before?.focus();
    };
  }, []);

  useEffect(() => {
    if (!text) return;
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/notes?search=${encodeURIComponent(text)}`, { signal: abort.signal });
        const data = await res.json();
        if (!res.ok || !Array.isArray(data)) throw new Error();
        setFound({ query: text, notes: data.slice(0, MAX_ARTICLES), failed: false });
      } catch {
        if (!abort.signal.aborted) setFound({ query: text, notes: [], failed: true });
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      abort.abort();
    };
  }, [text]);

  const searching = text !== "" && found.query !== text;

  const results: Result[] = [];
  if (looksLikeUrl(text)) {
    results.push({ id: "scrape", group: "Actions", icon: "globe", title: `Extract & summarize ${text}`, run: () => onScrape(text) });
  }
  for (const group of NAV_GROUPS) {
    for (const item of group.items) {
      const { label, icon } = item === "playground" ? ({ label: "API Playground", icon: "terminal" } as const) : VIEWS[item];
      if (!`${label} ${group.label}`.toLowerCase().includes(needle)) continue;
      const run = item === "playground" ? onOpenPlayground : () => goTo(item);
      results.push({ id: item, group: "Go to", icon, title: label, hint: group.label, run });
    }
  }
  if (text) {
    for (const note of found.notes) {
      results.push({
        id: `note-${note.id}`, group: "Articles", icon: "article", title: note.title || note.url, hint: note.domainName ?? undefined, run: () => onOpenNote(note),
      });
    }
    for (const d of datasets.filter((d) => d.name.toLowerCase().includes(needle)).slice(0, 5)) {
      results.push({ id: `dataset-${d.id}`, group: "Datasets", icon: "database", title: d.name, hint: `${d.rowCount} records`, run: () => onOpenDataset(d.id) });
    }
  }
  const current = Math.min(active, results.length - 1);

  function choose(result: Result) {
    onClose();
    result.run();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") onClose();
    else if (e.key === "Tab") e.preventDefault(); // the search field is the only stop in this dialog
    else if (e.key === "Enter" && results[current]) choose(results[current]);
    else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (results.length === 0) return;
      const next = (current + (e.key === "ArrowDown" ? 1 : results.length - 1)) % results.length;
      setActive(next);
      list.current?.querySelectorAll('[role="option"]')[next]?.scrollIntoView({ block: "nearest" });
    }
  }

  return (
    <div className="ui fixed inset-0 z-50 flex items-start justify-center p-4 pt-[12vh]" onKeyDown={onKeyDown}>
      <div className="absolute inset-0 bg-scrim" onClick={onClose} aria-hidden="true" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        className="relative w-full max-w-xl animate-enter overflow-hidden rounded-xl border border-line bg-surface shadow-popover"
      >
        <div className="flex items-center gap-3 border-b border-line px-4">
          <Icon name="search" className="h-[18px] w-[18px] text-ink-faint" />
          <input
            autoFocus
            role="combobox"
            aria-expanded="true"
            aria-controls="search-results"
            aria-activedescendant={results[current] ? `search-${results[current].id}` : undefined}
            aria-label="Search articles, datasets and pages"
            placeholder="Search articles, datasets and pages, or paste a URL"
            value={query}
            maxLength={500}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            className="h-12 min-w-0 flex-1 bg-transparent text-sm text-ink placeholder:text-ink-faint"
            style={{ outline: "none" }}
          />
          <button type="button" onClick={onClose} className="rounded border border-line px-1.5 py-0.5 text-xs text-ink-faint hover:text-ink">
            Esc
          </button>
        </div>

        <div ref={list} id="search-results" role="listbox" aria-label="Results" className="max-h-[50vh] overflow-y-auto p-2">
          {results.map((r, i) => (
            <React.Fragment key={r.id}>
              {r.group !== results[i - 1]?.group && (
                <p role="presentation" className="px-2.5 pb-1 pt-2 text-xs font-medium text-ink-faint">
                  {r.group}
                </p>
              )}
              <div
                id={`search-${r.id}`}
                role="option"
                aria-selected={i === current}
                onClick={() => choose(r)}
                onMouseMove={() => setActive(i)}
                className={`flex h-10 cursor-pointer items-center gap-3 rounded-lg px-2.5 text-sm ${
                  i === current ? "bg-subtle text-ink" : "text-ink-muted"
                }`}
              >
                <Icon name={r.icon} />
                <span className="min-w-0 flex-1 truncate">{r.title}</span>
                {r.hint && <span className="shrink-0 text-xs text-ink-faint">{r.hint}</span>}
              </div>
            </React.Fragment>
          ))}
          <p role="status" className="px-2.5 text-[13px] text-ink-muted">
            {searching ? (
              <span className="block py-2">Searching articles…</span>
            ) : text && found.failed ? (
              <span className="block py-2 text-negative">Articles could not be searched. Check that the server is running.</span>
            ) : (
              results.length === 0 && <span className="block py-6 text-center">Nothing matches “{text}”.</span>
            )}
          </p>
        </div>
      </div>
    </div>
  );
}
