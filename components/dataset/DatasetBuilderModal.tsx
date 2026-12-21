"use client";

import React, { useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field, inputClass, Notice, textareaClass } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { api, errorText, RequestError } from "@/lib/api-client";
import type { Collection } from "@/types/collection";
import type { DatasetDetail } from "@/types/dataset";
import type { Note } from "@/types/note";

const MAX_URLS = 50;
/** The server reads three pages at a time, so progress is reported in steps of three. */
const STEP = 3;

interface Outcome {
  total: number;
  done: number;
  saved: Note[];
  failed: { url: string; error: string }[];
  duplicates: number;
}

interface BatchAnswer {
  results: Note[];
  errors: { url: string; error: string }[];
  duplicateCount: number;
}

interface DatasetBuilderModalProps {
  onClose: () => void;
  collections: Collection[];
  selectedModel: string;
  /** Articles or datasets were added. */
  onChanged: () => void;
  onOpenDataset: (id: number) => void;
}

/** Reads a list of pages, saves them as articles and turns them into a dataset. */
export function DatasetBuilderModal({ onClose, collections, selectedModel, onChanged, onOpenDataset }: DatasetBuilderModalProps) {
  const [input, setInput] = useState("");
  const [collectionId, setCollectionId] = useState("");
  const [name, setName] = useState("");
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [busy, setBusy] = useState<"reading" | "creating" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  const urls = [...new Set(input.split(/\s+/).filter(Boolean))].map((u) => (/^[a-z][a-z0-9+.-]*:/i.test(u) ? u : `https://${u}`));
  const tooMany = urls.length > MAX_URLS;

  async function read(list: string[]) {
    const controller = new AbortController();
    abort.current = controller;
    setBusy("reading");
    setError(null);
    let now: Outcome = { total: list.length, done: 0, saved: [], failed: [], duplicates: 0 };
    setOutcome(now);
    try {
      for (let i = 0; i < list.length; i += STEP) {
        const part = list.slice(i, i + STEP);
        const body = { urls: part, collectionId: collectionId ? Number(collectionId) : undefined, model: selectedModel || undefined };
        const answer = await api<BatchAnswer>("/api/v1/batch-scrape", { body, signal: controller.signal });
        now = {
          ...now,
          done: now.done + part.length,
          saved: [...now.saved, ...answer.results.filter((note) => !now.saved.some((s) => s.id === note.id))],
          failed: [...now.failed, ...answer.errors],
          duplicates: now.duplicates + answer.duplicateCount,
        };
        setOutcome(now);
      }
    } catch (err) {
      setError(controller.signal.aborted ? "Stopped. Pages that were already read are saved." : errorText(err));
    } finally {
      abort.current = null;
      setBusy(null);
      if (now.done > 0) onChanged();
    }
  }

  async function createDataset() {
    if (!outcome) return;
    setBusy("creating");
    setError(null);
    try {
      const { dataset } = await api<{ dataset: DatasetDetail }>("/api/v1/datasets", {
        body: { name: name.trim(), source: "articles", articleIds: outcome.saved.map((n) => n.id) },
      });
      onChanged();
      onClose();
      onOpenDataset(dataset.id);
    } catch (err) {
      setError(err instanceof RequestError ? err.message : errorText(err));
      setBusy(null);
    }
  }

  function close() {
    abort.current?.abort();
    onClose();
  }

  const reading = busy === "reading";
  const finished = outcome && !reading;

  return (
    <Modal
      isOpen
      onClose={close}
      title="Build a dataset from web pages"
      description="Every page is read, summarized and saved as an article."
      footer={
        finished ? (
          <>
            <Button
              onClick={() => {
                setOutcome(null);
                setError(null);
              }}
            >
              Edit addresses
            </Button>
            {outcome.failed.length > 0 && (
              <Button icon="refresh" disabled={busy !== null} onClick={() => read(outcome.failed.map((f) => f.url))}>
                Retry failed pages
              </Button>
            )}
            {outcome.saved.length > 0 && (
              <Button variant="primary" onClick={createDataset} loading={busy === "creating"} disabled={!name.trim()}>
                Create dataset
              </Button>
            )}
          </>
        ) : reading ? (
          <Button onClick={() => abort.current?.abort()}>Stop</Button>
        ) : (
          <>
            <Button onClick={close}>Cancel</Button>
            <Button variant="primary" onClick={() => read(urls)} disabled={urls.length === 0 || tooMany}>
              {urls.length > 1 ? `Read ${urls.length} pages` : "Read pages"}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-4">
        {!outcome && (
          <>
            <Field label="Web page addresses" hint={`One per line, at most ${MAX_URLS}. To collect a whole website, use the Domain Crawler.`}>
              <textarea
                autoFocus
                rows={7}
                spellCheck={false}
                placeholder={"https://example.com/article-1\nhttps://example.com/article-2"}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                className={`${textareaClass} font-mono text-[13px]!`}
              />
            </Field>
            {tooMany && <Notice>You entered {urls.length} addresses. Remove {urls.length - MAX_URLS} to continue.</Notice>}
            {collections.length > 0 && (
              <Field label="Save articles to folder">
                <select value={collectionId} onChange={(e) => setCollectionId(e.target.value)} className={inputClass}>
                  <option value="">No folder</option>
                  {collections.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </Field>
            )}
          </>
        )}

        {outcome && (
          <div role="status" className="space-y-2">
            <p className="text-sm text-ink">
              {reading ? `Reading pages: ${outcome.done} of ${outcome.total} done` : `${outcome.done} of ${outcome.total} pages processed`}
            </p>
            <progress value={outcome.done} max={outcome.total} className="block h-1.5 w-full overflow-hidden rounded-full accent-accent" />
            <p className="text-[13px] text-ink-muted">
              {outcome.saved.length} saved as articles, {outcome.failed.length} failed
              {outcome.duplicates > 0 && `, ${outcome.duplicates} with the same content as an existing article`}
            </p>
          </div>
        )}
        {error && <Notice tone={error.startsWith("Stopped") ? "caution" : "negative"}>{error}</Notice>}
        {!!outcome?.failed.length && (
          <div>
            <h3 className="text-[13px] font-medium text-ink">Pages that failed</h3>
            <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
              {outcome.failed.map((f) => (
                <li key={f.url} className="px-3 py-2 text-[13px]">
                  <p className="break-all text-ink">{f.url}</p>
                  <p className="text-negative">{f.error}</p>
                </li>
              ))}
            </ul>
          </div>
        )}
        {finished && outcome.saved.length > 0 && (
          <Field label="Dataset name" hint={`The dataset gets one row for each of the ${outcome.saved.length} saved pages.`}>
            <input value={name} maxLength={200} onChange={(e) => setName(e.target.value)} placeholder="e.g. Competitor articles" className={inputClass} />
          </Field>
        )}
      </div>
    </Modal>
  );
}
