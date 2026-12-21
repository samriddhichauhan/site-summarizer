"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field, inputClass, Notice, textareaClass } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { Segmented } from "@/components/ui/Page";
import { api, errorText } from "@/lib/api-client";
import { parseTable } from "@/lib/dataset/import";
import type { Collection } from "@/types/collection";
import type { DatasetDetail } from "@/types/dataset";

const MAX_FILE_BYTES = 4 * 1024 * 1024;

/** Creates a dataset from the saved articles, or from pasted or uploaded data. */
export function NewDatasetModal({
  collections,
  onClose,
  onCreated,
}: {
  collections: Collection[];
  onClose: () => void;
  onCreated: (dataset: DatasetDetail) => void;
}) {
  const [source, setSource] = useState<"articles" | "import">("articles");
  const [name, setName] = useState("");
  const [collectionId, setCollectionId] = useState("");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function readFile(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) return setError("This file is larger than 4 MB. Split it into smaller files.");
    setError(null);
    setText(await file.text());
    setName((n) => n || file.name.replace(/\.[^.]+$/, ""));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const body =
        source === "articles"
          ? { name: name.trim(), source, collectionId: collectionId ? Number(collectionId) : undefined }
          : { name: name.trim(), rows: parseTable(text) };
      onCreated((await api<{ dataset: DatasetDetail }>("/api/v1/datasets", { body })).dataset);
    } catch (err) {
      setError(errorText(err));
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="New dataset"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form="new-dataset" variant="primary" loading={saving} disabled={!name.trim() || (source === "import" && !text.trim())}>
            Create dataset
          </Button>
        </>
      }
    >
      <form id="new-dataset" onSubmit={submit} className="space-y-4">
        <Segmented
          label="Where the rows come from"
          value={source}
          onChange={(next) => {
            setSource(next);
            setError(null);
          }}
          options={[
            { value: "articles", label: "Saved articles" },
            { value: "import", label: "Import CSV or JSON" },
          ]}
        />
        <Field label="Name">
          <input autoFocus value={name} maxLength={200} onChange={(e) => setName(e.target.value)} className={inputClass} />
        </Field>
        {source === "articles" ? (
          <Field label="Articles" hint="Each article becomes a row with its title, address, summary, keywords and text.">
            <select value={collectionId} onChange={(e) => setCollectionId(e.target.value)} className={inputClass}>
              <option value="">All saved articles</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  Folder: {c.name}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <>
            <Field label="File" hint=".csv, .json or .jsonl, up to 4 MB">
              <input
                type="file"
                accept=".csv,.json,.jsonl,.ndjson,text/csv,application/json"
                onChange={(e) => void readFile(e.target.files?.[0])}
                className="block w-full text-sm text-ink-muted file:mr-3 file:h-9 file:cursor-pointer file:rounded-lg file:border file:border-solid file:border-line-strong file:bg-surface file:px-3.5 file:text-sm file:font-medium file:text-ink"
              />
            </Field>
            <Field label="Or paste the data" hint="For CSV, the first line must hold the column names.">
              <textarea
                rows={7}
                spellCheck={false}
                placeholder={"name,price\nCoffee,3.5"}
                value={text}
                onChange={(e) => setText(e.target.value)}
                className={`${textareaClass} font-mono text-[13px]!`}
              />
            </Field>
          </>
        )}
        {error && <Notice>{error}</Notice>}
      </form>
    </Modal>
  );
}
