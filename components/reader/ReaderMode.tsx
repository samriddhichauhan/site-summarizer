"use client";

import React, { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import type { Note } from "@/types/note";

/** The article text alone, over the whole window. */
export function ReaderMode({ note, onClose }: { note: Note; onClose: () => void }) {
  const [fontSize, setFontSize] = useState(18);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = dialog.current;
    el?.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      el?.close();
      document.body.style.overflow = "";
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-label={`Reader: ${note.title}`}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      className="ui m-0 h-dvh max-h-none w-full max-w-none overflow-y-auto bg-canvas text-ink"
    >
      <div className="sticky top-0 z-10 border-b border-line bg-canvas">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-2.5">
          <Button icon="chevronLeft" onClick={onClose}>
            Exit reader
          </Button>
          <div className="flex gap-2" role="group" aria-label="Text size">
            <Button aria-label="Smaller text" disabled={fontSize <= 14} onClick={() => setFontSize(fontSize - 2)}>
              A−
            </Button>
            <Button aria-label="Larger text" disabled={fontSize >= 26} onClick={() => setFontSize(fontSize + 2)}>
              A+
            </Button>
          </div>
        </div>
      </div>
      <article className="mx-auto max-w-3xl space-y-6 px-4 py-10">
        <header className="border-b border-line pb-6">
          <h1 className="break-words text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">{note.title}</h1>
          <p className="mt-3 text-sm text-ink-muted">
            {note.author && `${note.author} · `}
            <a href={note.url} target="_blank" rel="noopener noreferrer" className="text-accent-ink hover:underline">
              {note.domainName || "Original page"}
            </a>{" "}
            · {note.readingTime} min read
          </p>
        </header>
        {note.tldr && <p className="rounded-lg bg-accent-soft p-4 leading-relaxed">{note.tldr}</p>}
        <div className="whitespace-pre-wrap break-words" style={{ fontSize, lineHeight: 1.75 }}>
          {note.content}
        </div>
      </article>
    </dialog>
  );
}
