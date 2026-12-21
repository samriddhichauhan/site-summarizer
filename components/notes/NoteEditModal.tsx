"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field, inputClass, Notice, textareaClass } from "@/components/ui/Field";
import { Modal } from "@/components/ui/Modal";
import { api, errorText } from "@/lib/api-client";
import type { Collection } from "@/types/collection";
import type { Note } from "@/types/note";

interface NoteEditModalProps {
  note: Note;
  collections: Collection[];
  onClose: () => void;
  onSaved: (note: Note) => void;
}

export function NoteEditModal({ note, collections, onClose, onSaved }: NoteEditModalProps) {
  const [title, setTitle] = useState(note.title);
  const [tldr, setTldr] = useState(note.tldr ?? "");
  const [summary, setSummary] = useState(note.summary);
  const [collectionId, setCollectionId] = useState(note.collectionId ? String(note.collectionId) : "");
  const [difficulty, setDifficulty] = useState<string>(note.difficulty ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const { note: saved } = await api<{ note: Note }>(`/api/notes/${note.id}`, {
        method: "PATCH",
        body: {
          title: title.trim(),
          tldr: tldr.trim(),
          summary: summary.trim(),
          collectionId: collectionId ? Number(collectionId) : null,
          ...(difficulty ? { difficulty } : {}),
        },
      });
      onSaved(saved);
    } catch (err) {
      setError(errorText(err));
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Edit article"
      maxWidth="lg"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form="edit-article" variant="primary" loading={saving} disabled={!title.trim()}>
            Save changes
          </Button>
        </>
      }
    >
      <form id="edit-article" onSubmit={submit} className="space-y-4">
        <Field label="Title">
          <input autoFocus value={title} maxLength={500} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Folder">
            <select value={collectionId} onChange={(e) => setCollectionId(e.target.value)} className={inputClass}>
              <option value="">No folder</option>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Difficulty">
            <select value={difficulty} onChange={(e) => setDifficulty(e.target.value)} className={inputClass}>
              {!note.difficulty && <option value="">Not set</option>}
              <option>Beginner</option>
              <option>Intermediate</option>
              <option>Advanced</option>
            </select>
          </Field>
        </div>
        <Field label="Short summary">
          <textarea rows={2} value={tldr} onChange={(e) => setTldr(e.target.value)} className={textareaClass} />
        </Field>
        <Field label="Summary" hint="Markdown headings, lists and bold text are shown formatted.">
          <textarea rows={9} value={summary} onChange={(e) => setSummary(e.target.value)} className={textareaClass} />
        </Field>
        {error && <Notice>{error}</Notice>}
      </form>
    </Modal>
  );
}
