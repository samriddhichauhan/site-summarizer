import React from "react";
import { IconButton } from "@/components/ui/Button";
import { timeAgo } from "@/lib/format";
import type { Note } from "@/types/note";

interface NoteCardProps {
  note: Note;
  isSelected: boolean;
  onSelect: () => void;
  onDelete: () => void;
  onToggleFavorite: () => void;
  onEdit: () => void;
}

/** One article in the list. */
export function NoteCard({ note, isSelected, onSelect, onDelete, onToggleFavorite, onEdit }: NoteCardProps) {
  const title = note.title || note.url;
  return (
    <li className={`flex items-start gap-1 pr-2 transition-colors ${isSelected ? "bg-accent-soft" : "hover:bg-subtle"}`}>
      <button type="button" onClick={onSelect} aria-current={isSelected || undefined} className="min-w-0 flex-1 py-3 pl-4 text-left -outline-offset-2!">
        <span className="line-clamp-2 break-words text-sm font-medium text-ink">{title}</span>
        <span className="mt-1 line-clamp-2 break-words text-[13px] leading-relaxed text-ink-muted">
          {note.tldr || note.summary.replace(/^#.*\n/gm, "").replace(/\*\*/g, "").slice(0, 160)}
        </span>
        <span className="mt-1.5 block truncate text-xs text-ink-faint">
          {[note.domainName, note.collection?.name, timeAgo(String(note.createdAt))].filter(Boolean).join(" · ")}
        </span>
      </button>
      <div className="flex shrink-0 flex-col py-2">
        <IconButton
          icon={note.isFavorite ? "starFilled" : "star"}
          label={note.isFavorite ? "Remove from favorites" : "Add to favorites"}
          aria-pressed={note.isFavorite}
          onClick={onToggleFavorite}
          className={note.isFavorite ? "text-caution!" : ""}
        />
        <IconButton icon="edit" label={`Edit ${title}`} onClick={onEdit} />
        <IconButton icon="trash" label={`Delete ${title}`} onClick={onDelete} />
      </div>
    </li>
  );
}
