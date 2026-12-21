import React from "react";
import { FilterBar } from "@/components/dashboard/FilterBar";
import { NoteCard } from "@/components/notes/NoteCard";
import { Button } from "@/components/ui/Button";
import { Card, StateMessage } from "@/components/ui/Card";
import { Notice } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/Page";
import { Skeleton } from "@/components/ui/Skeleton";
import { goTo } from "@/lib/hooks/useView";
import type { Collection } from "@/types/collection";
import type { Note } from "@/types/note";

interface ArticlesViewProps {
  notes: Note[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  selectedNote: Note | null;
  /** On small screens the list and the article are shown one at a time. */
  reading: boolean;
  onBack: () => void;
  collections: Collection[];
  filters: Omit<React.ComponentProps<typeof FilterBar>, "collections">;
  onClearFilters: () => void;
  onSelectNote: (note: Note) => void;
  onDeleteNote: (note: Note) => void;
  onToggleFavorite: (note: Note) => void;
  onEditNote: (note: Note) => void;
  onOpenFolders: () => void;
  /** The article reader. */
  children: React.ReactNode;
}

export function ArticlesView({
  notes,
  loading,
  error,
  onRetry,
  selectedNote,
  reading,
  onBack,
  collections,
  filters,
  onClearFilters,
  onSelectNote,
  onDeleteNote,
  onToggleFavorite,
  onEditNote,
  onOpenFolders,
  children,
}: ArticlesViewProps) {
  const filtered = filters.searchTerm.trim() !== "" || filters.onlyFavorites || filters.selectedCollectionId !== null;
  const retry = (
    <Button size="sm" icon="refresh" onClick={onRetry}>
      Try again
    </Button>
  );

  return (
    <div className="ui space-y-6">
      <div className={reading ? "hidden xl:block" : ""}>
        <PageHeader
          title="Articles"
          description="Pages you scraped or crawled, with their summaries."
          action={
            <Button icon="folder" onClick={onOpenFolders}>
              Manage folders
            </Button>
          }
        />
      </div>

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[380px_minmax(0,1fr)]">
        <Card className={reading ? "hidden xl:block" : ""}>
          <FilterBar {...filters} collections={collections} />
          {error && notes.length > 0 && (
            <Notice tone="caution" className="m-3" action={retry}>
              The list could not be refreshed. {error}
            </Notice>
          )}
          {loading ? (
            <div className="space-y-5 p-4" role="status" aria-label="Loading articles">
              {[0, 1, 2].map((i) => (
                <div key={i} className="space-y-2">
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-8 w-full" />
                </div>
              ))}
            </div>
          ) : notes.length > 0 ? (
            <>
              <p className="border-b border-line px-4 py-2 text-xs text-ink-faint" role="status">
                {notes.length} {notes.length === 1 ? "article" : "articles"}
                {filtered && " found"}
              </p>
              <ul className="divide-y divide-line overflow-y-auto xl:max-h-[calc(100vh-24rem)] xl:min-h-72">
                {notes.map((note) => (
                  <NoteCard
                    key={note.id}
                    note={note}
                    isSelected={selectedNote?.id === note.id}
                    onSelect={() => onSelectNote(note)}
                    onDelete={() => onDeleteNote(note)}
                    onToggleFavorite={() => onToggleFavorite(note)}
                    onEdit={() => onEditNote(note)}
                  />
                ))}
              </ul>
            </>
          ) : error ? (
            <StateMessage tone="error" icon="alert" title="Your articles could not be loaded" action={retry}>
              {error}
            </StateMessage>
          ) : filtered ? (
            <StateMessage icon="search" title="No articles match" action={<Button onClick={onClearFilters}>Clear filters</Button>} />
          ) : (
            <StateMessage
              icon="article"
              title="No articles yet"
              action={
                <Button variant="primary" onClick={() => goTo("scraper")}>
                  Scrape a page
                </Button>
              }
            >
              Pages you scrape or crawl are saved here.
            </StateMessage>
          )}
        </Card>

        <div className={`min-w-0 space-y-4 ${reading ? "" : "hidden xl:block"}`}>
          <Button variant="ghost" size="sm" icon="chevronLeft" onClick={onBack} className="-ml-2.5 xl:hidden">
            All articles
          </Button>
          {children}
        </div>
      </div>
    </div>
  );
}
