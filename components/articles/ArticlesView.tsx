"use client";

import React from "react";
import { FilterBar } from "@/components/dashboard/FilterBar";
import { NoteCard } from "@/components/notes/NoteCard";
import { NoteCardSkeleton } from "@/components/ui/Skeleton";
import type { Collection } from "@/types/collection";
import type { Note } from "@/types/note";

interface ArticlesViewProps {
  notes: Note[];
  loading: boolean;
  selectedNote: Note | null;
  collections: Collection[];
  filters: Omit<React.ComponentProps<typeof FilterBar>, "collections">;
  onSelectNote: (note: Note) => void;
  onDeleteNote: (id: number) => void;
  onToggleFavorite: (id: number) => void;
  onEditNote: (note: Note) => void;
  /** The article reader. */
  children: React.ReactNode;
}

export function ArticlesView({
  notes,
  loading,
  selectedNote,
  collections,
  filters,
  onSelectNote,
  onDeleteNote,
  onToggleFavorite,
  onEditNote,
  children,
}: ArticlesViewProps) {
  return (
    <section className="grid grid-cols-1 gap-6 xl:grid-cols-[400px_minmax(0,1fr)] items-start">
      <aside className="min-w-0 rounded-3xl border border-white/10 bg-[#0f1117] p-5 shadow-2xl">
        <h3 className="mb-3 font-bold text-sm text-white">
          Knowledge Base ({notes.length})
        </h3>

        <FilterBar {...filters} collections={collections} />

        <div className="max-h-[calc(100vh-18rem)] min-h-64 space-y-2.5 overflow-y-auto pr-1">
          {loading ? (
            <>
              <NoteCardSkeleton />
              <NoteCardSkeleton />
            </>
          ) : notes.length > 0 ? (
            notes.map((note) => (
              <NoteCard
                key={note.id}
                note={note}
                isSelected={selectedNote?.id === note.id}
                onSelect={() => onSelectNote(note)}
                onDelete={() => onDeleteNote(note.id)}
                onToggleFavorite={() => onToggleFavorite(note.id)}
                onEdit={() => onEditNote(note)}
              />
            ))
          ) : (
            <div className="rounded-2xl border border-dashed border-white/10 bg-white/[0.01] p-6 text-center text-xs text-white/40">
              No articles found matching filters.
            </div>
          )}
        </div>
      </aside>

      <section className="min-w-0">{children}</section>
    </section>
  );
}
