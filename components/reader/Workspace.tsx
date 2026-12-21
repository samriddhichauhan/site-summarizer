"use client";

import React, { useState } from "react";
import { ChatPanel } from "@/components/chat/ChatPanel";
import { Badge } from "@/components/ui/Badge";
import { Button, IconButton } from "@/components/ui/Button";
import { Card, StateMessage } from "@/components/ui/Card";
import { Notice } from "@/components/ui/Field";
import { Markdown } from "@/components/ui/Markdown";
import { Menu, MenuItem } from "@/components/ui/Menu";
import { Segmented } from "@/components/ui/Page";
import { useToast } from "@/components/ui/Toast";
import { exportFileName } from "@/lib/dataset/export";
import { useCopy } from "@/lib/hooks/useCopy";
import { downloadFile, generateCSV, generateJSONL, generateMarkdown, generatePDF, parseJsonArray } from "@/lib/utils";
import type { Note } from "@/types/note";
import type { ExtractedSmartData } from "@/types/scraper";
import { Skeleton } from "@/components/ui/Skeleton";
import { SmartData } from "./SmartData";

type Tab = "summary" | "content" | "data" | "chat";

const TABS: { value: Tab; label: string }[] = [
  { value: "summary", label: "Summary" },
  { value: "content", label: "Full text" },
  { value: "data", label: "Extracted data" },
  { value: "chat", label: "Ask AI" },
];

function parseSmartData(json: string | null | undefined): Partial<ExtractedSmartData> | null {
  if (!json) return null;
  try {
    const value = JSON.parse(json);
    return value && typeof value === "object" ? value : null;
  } catch {
    return null;
  }
}

interface WorkspaceProps {
  note: Note | null;
  selectedModel: string;
  onOpenReaderMode: () => void;
  onEditNote: () => void;
}

/** One article: summary, text, extracted data and questions. */
export function Workspace({ note, selectedModel, onOpenReaderMode, onEditNote }: WorkspaceProps) {
  const [tab, setTab] = useState<Tab>("summary");
  const { toast } = useToast();
  const copy = useCopy();

  if (!note) {
    return (
      <Card>
        <StateMessage icon="article" title="No article selected">
          Choose an article from the list to read its summary, text and extracted data.
        </StateMessage>
      </Card>
    );
  }

  const takeaways = parseJsonArray(note.takeaways);
  const keywords = parseJsonArray(note.keywords);
  const smartData = parseSmartData(note.extractedData);
  // The list sends articles without their text and data; they arrive a moment after opening.
  const loadingFull = note.content === undefined;
  const loadingBlock = (
    <div className="space-y-2" role="status" aria-label="Loading the article">
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-11/12" />
      <Skeleton className="h-4 w-4/5" />
    </div>
  );
  const base = exportFileName(note.title, "csv").replace(/\.csv$/, "");

  const exports: { title: string; hint: string; run: (n: Note) => void }[] = [
    { title: "PDF", hint: "Summary, for reading and printing", run: generatePDF },
    { title: "Markdown", hint: "Summary and takeaways", run: (n) => downloadFile(`${base}.md`, generateMarkdown(n), "text/markdown") },
    { title: "JSON", hint: "Everything extracted from the page", run: (n) => downloadFile(`${base}.json`, JSON.stringify(smartData ?? n, null, 2), "application/json") },
    { title: "CSV", hint: "One row with the article details", run: (n) => downloadFile(`${base}.csv`, generateCSV([n]), "text/csv") },
    { title: "JSON Lines", hint: "Prompt and completion, for AI training", run: (n) => downloadFile(`${base}.jsonl`, generateJSONL([n]), "application/jsonl") },
  ];

  async function share(n: Note) {
    if (!navigator.share) return copy(n.url, "Article address");
    try {
      await navigator.share({ title: n.title, text: n.tldr || undefined, url: n.url });
    } catch {
      // The person closed the share dialog.
    }
  }

  return (
    <Card>
      <div className="border-b border-line p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 className="min-w-0 break-words text-xl font-semibold leading-snug tracking-tight text-ink">{note.title}</h2>
          <IconButton icon="edit" label="Edit article" onClick={onEditNote} className="-mr-2 -mt-1" />
        </div>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-faint">
          <a href={note.url} target="_blank" rel="noopener noreferrer" className="font-medium text-accent-ink hover:underline">
            {note.domainName || "Original page"}
          </a>
          <span>
            {note.wordCount.toLocaleString("en")} words · {note.readingTime} min read
          </span>
          {note.difficulty && <Badge>{note.difficulty}</Badge>}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button icon="book" onClick={onOpenReaderMode}>
            Reader mode
          </Button>
          <Button icon="copy" onClick={() => copy(note.summary || note.tldr || "", "Summary")}>
            Copy summary
          </Button>
          <Menu label="Export" icon="download" align="left" disabled={loadingFull}>
            {exports.map((x) => (
              <MenuItem
                key={x.title}
                title={x.title}
                hint={x.hint}
                onClick={() => {
                  try {
                    x.run(note);
                  } catch {
                    toast(`The ${x.title} file could not be created.`, "error");
                  }
                }}
              />
            ))}
          </Menu>
          <IconButton icon="share" label="Share" onClick={() => share(note)} />
        </div>
      </div>

      <div className="space-y-5 p-5 sm:p-6">
        <Segmented label="Show" options={TABS} value={tab} onChange={setTab} />

        {tab === "summary" && (
          <div className="space-y-5 text-sm leading-relaxed text-ink">
            {note.summaryMethod === "extractive" && (
              <Notice tone="neutral">
                This summary is made of sentences from the page, because the AI model was not available when it was saved.
              </Notice>
            )}
            {note.tldr && (
              <div className="rounded-lg bg-accent-soft p-4">
                <p className="text-xs font-medium text-accent-ink">In short</p>
                <p className="mt-1">{note.tldr}</p>
              </div>
            )}
            {note.summary ? (
              <Markdown text={note.summary} />
            ) : (
              <p className="text-ink-muted">This article has no summary. Read the full text instead.</p>
            )}
            {takeaways.length > 0 && (
              <div className="border-t border-line pt-4">
                <h3 className="font-semibold">Takeaways</h3>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  {takeaways.map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ul>
              </div>
            )}
            {keywords.length > 0 && (
              <ul className="flex flex-wrap gap-1.5 border-t border-line pt-4" aria-label="Keywords">
                {keywords.map((k, i) => (
                  <li key={i} className="rounded-md bg-subtle px-2 py-0.5 text-xs text-ink-muted">
                    {k}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {tab === "content" &&
          (loadingFull ? loadingBlock : <div className="whitespace-pre-wrap break-words text-sm leading-relaxed text-ink">{note.content}</div>)}
        {tab === "data" &&
          (loadingFull ? (
            loadingBlock
          ) : smartData ? (
            <SmartData data={smartData} />
          ) : (
            <StateMessage icon="layers" title="No extracted data">
              Nothing besides the text was stored for this article.
            </StateMessage>
          ))}
        {tab === "chat" && <ChatPanel key={note.id} note={note} selectedModel={selectedModel} />}
      </div>
    </Card>
  );
}
