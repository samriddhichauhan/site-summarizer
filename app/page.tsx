"use client";

import { useCallback, useEffect, useState } from "react";
import { ArticlesView } from "@/components/articles/ArticlesView";
import { AuthGate } from "@/components/auth/AuthGate";
import { AiAssistant } from "@/components/chat/AiAssistant";
import { CollectionManager } from "@/components/collections/CollectionManager";
import { CrawlerView } from "@/components/crawler/CrawlerView";
import { Overview } from "@/components/dashboard/Overview";
import { DatasetBuilderModal } from "@/components/dataset/DatasetBuilderModal";
import { DatasetStudio } from "@/components/dataset/DatasetStudio";
import { ApiKeysManager } from "@/components/developer/ApiKeysManager";
import { ApiPlaygroundModal } from "@/components/developer/ApiPlaygroundModal";
import { IntegrationsManager } from "@/components/integrations/IntegrationsManager";
import { AppShell } from "@/components/layout/AppShell";
import { GlobalSearch } from "@/components/layout/GlobalSearch";
import { SiteMonitorManager } from "@/components/monitoring/SiteMonitorManager";
import { NoteEditModal } from "@/components/notes/NoteEditModal";
import { ReaderMode } from "@/components/reader/ReaderMode";
import { Workspace } from "@/components/reader/Workspace";
import { ScraperView, type ScrapeOutcome } from "@/components/scraper/ScraperView";
import { ConfirmProvider, useConfirm } from "@/components/ui/Confirm";
import { ToastProvider, useToast } from "@/components/ui/Toast";
import { WorkflowBuilder } from "@/components/workflow/WorkflowBuilder";
import { api, errorText, RequestError } from "@/lib/api-client";
import { useStoredState } from "@/lib/hooks/useStoredState";
import { goTo, useView } from "@/lib/hooks/useView";
import type { Collection } from "@/types/collection";
import type { Note } from "@/types/note";

const SEARCH_DELAY_MS = 300;

interface ScrapeAnswer {
  note: Note;
  cached?: boolean;
  message?: string;
  isFallback?: boolean;
  warnings?: string[];
}

function MainDashboard() {
  const view = useView();
  const { toast } = useToast();
  const confirm = useConfirm();
  const [storedModel, setSelectedModel] = useStoredState("dataforge-model");
  const selectedModel = storedModel ?? ""; // empty: the server uses its configured model

  // Scraping
  const [url, setUrl] = useState("");
  const [scraping, setScraping] = useState(false);
  const [outcome, setOutcome] = useState<ScrapeOutcome | null>(null);
  const [scrapeCollectionId, setScrapeCollectionId] = useState<number | null>(null);

  // Articles
  const [notes, setNotes] = useState<Note[]>([]);
  const [notesLoading, setNotesLoading] = useState(true);
  const [notesError, setNotesError] = useState<string | null>(null);
  const [selectedNote, setSelectedNote] = useState<Note | null>(null);
  // Opened articles with their text and extracted data, which the list leaves out
  const [fullNotes, setFullNotes] = useState<Record<number, Note>>({});
  const [reading, setReading] = useState(false);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [query, setQuery] = useState("");
  const [isSemantic, setIsSemantic] = useState(false);
  const [selectedCollectionId, setSelectedCollectionId] = useState<number | null>(null);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [sortBy, setSortBy] = useState("newest");

  // Overlays
  const [readerOpen, setReaderOpen] = useState(false);
  const [noteToEdit, setNoteToEdit] = useState<Note | null>(null);
  const [foldersOpen, setFoldersOpen] = useState(false);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [playgroundOpen, setPlaygroundOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  // Where other pages were opened from
  const [crawlUrl, setCrawlUrl] = useState("");
  const [datasetId, setDatasetId] = useState<number | null>(null);
  const [assistantTopic, setAssistantTopic] = useState("library");

  // Raised whenever saved data changed, so the overview and lists load again
  const [dataVersion, setDataVersion] = useState(0);
  const refreshOverview = useCallback(() => setDataVersion((v) => v + 1), []);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(searchTerm.trim()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const fetchNotes = useCallback(
    async (signal?: AbortSignal) => {
      const params = new URLSearchParams({ sortBy });
      if (query) params.set("search", query);
      if (query && isSemantic) params.set("semantic", "true");
      if (selectedCollectionId) params.set("collectionId", String(selectedCollectionId));
      if (onlyFavorites) params.set("isFavorite", "true");
      try {
        const loaded = await api<Note[]>(`/api/notes?${params}`, { signal });
        if (!Array.isArray(loaded)) throw new RequestError("The server sent an unexpected answer.", 200);
        setNotes(loaded);
        setNotesError(null);
        setSelectedNote((current) => (current && loaded.find((n) => n.id === current.id)) ?? current ?? loaded[0] ?? null);
      } catch (error) {
        if (!signal?.aborted) setNotesError(errorText(error));
      } finally {
        if (!signal?.aborted) setNotesLoading(false);
      }
    },
    [query, isSemantic, selectedCollectionId, onlyFavorites, sortBy]
  );

  const fetchCollections = useCallback(async () => {
    try {
      const data = await api<{ collections: Collection[] }>("/api/collections");
      setCollections(data.collections);
    } catch (error) {
      toast(`Folders could not be loaded. ${errorText(error)}`, "error");
    }
  }, [toast]);

  useEffect(() => {
    const abort = new AbortController();
    void Promise.resolve().then(() => fetchNotes(abort.signal));
    return () => abort.abort();
  }, [fetchNotes, dataVersion]);

  useEffect(() => {
    void Promise.resolve().then(fetchCollections);
  }, [fetchCollections]);

  const selectedId = selectedNote?.id;
  const selectedLoaded = selectedId === undefined || selectedId in fullNotes;
  useEffect(() => {
    if (selectedId === undefined || selectedLoaded) return;
    const abort = new AbortController();
    api<{ note: Note }>(`/api/notes/${selectedId}`, { signal: abort.signal })
      .then(({ note }) => setFullNotes((all) => ({ ...all, [note.id]: note })))
      .catch((error) => {
        if (!abort.signal.aborted) toast(`The article could not be loaded. ${errorText(error)}`, "error");
      });
    return () => abort.abort();
  }, [selectedId, selectedLoaded, toast]);

  /** Keeps the full text of an article the server just returned in full. */
  const keepFull = useCallback((note: Note) => setFullNotes((all) => ({ ...all, [note.id]: note })), []);

  // The list item (current favorite, folder and tags) with the text and data of the full article
  const full = selectedNote ? fullNotes[selectedNote.id] : undefined;
  const openedNote: Note | null =
    selectedNote && (full ? { ...selectedNote, content: full.content, extractedData: full.extractedData } : selectedNote);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((open) => !open);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function changeUrl(value: string) {
    setUrl(value);
    setOutcome((o) => (o && !o.ok ? null : o));
  }

  /** Scrapes a page, saves it and shows the result. From the overview, the article opens. */
  async function scrapeWebsite(address = url, forceRescrape = false) {
    const entered = address.trim();
    if (!entered || scraping) return;
    const target = /^[a-z][a-z0-9+.-]*:/i.test(entered) ? entered : `https://${entered}`;
    const fromOverview = view === "overview";
    setScraping(true);
    setOutcome(null);
    try {
      const data = await api<ScrapeAnswer>("/api/scrape", {
        body: {
          url: target,
          model: selectedModel || undefined,
          collectionId: scrapeCollectionId ?? undefined,
          forceRescrape: forceRescrape || undefined,
        },
      });
      setOutcome({
        ok: true,
        note: data.note,
        cached: Boolean(data.cached),
        message: data.message ?? "",
        isFallback: Boolean(data.isFallback),
        warnings: data.warnings ?? [],
      });
      setUrl("");
      keepFull(data.note);
      setSelectedNote(data.note);
      toast(data.cached && !forceRescrape ? "This page was already saved." : "Page saved as an article.", "success");
      if (fromOverview) {
        setReading(true);
        goTo("articles");
      }
    } catch (error) {
      setOutcome({ ok: false, url: target, message: errorText(error), code: error instanceof RequestError ? error.code : undefined });
    } finally {
      setScraping(false);
      refreshOverview(); // failed attempts are listed under recent activity too
    }
  }

  function showNote(note: Note) {
    setSelectedNote(note);
    setReading(true);
    goTo("articles");
  }

  async function openNote(noteId: number) {
    const loaded = notes.find((n) => n.id === noteId);
    if (loaded) return showNote(loaded);
    try {
      const { note } = await api<{ note: Note }>(`/api/notes/${noteId}`);
      keepFull(note);
      showNote(note);
    } catch (error) {
      toast(errorText(error), "error");
    }
  }

  function openDataset(id: number | null) {
    setDatasetId(id);
    goTo("datasets");
  }

  function askAbout(topic: string) {
    setAssistantTopic(topic);
    goTo("assistant");
  }

  function openCrawler(address = "") {
    setCrawlUrl(address.trim());
    goTo("crawler");
  }

  async function deleteNote(note: Note) {
    const ok = await confirm({
      title: "Delete this article?",
      body: `“${note.title}” with its summary and its conversation will be deleted. This cannot be undone.`,
      action: "Delete article",
    });
    if (!ok) return;
    try {
      await api(`/api/notes/${note.id}`, { method: "DELETE" });
      toast("Article deleted.", "success");
      if (selectedNote?.id === note.id) {
        setSelectedNote(null);
        setReading(false);
      }
      refreshOverview();
    } catch (error) {
      toast(errorText(error), "error");
    }
  }

  async function toggleFavorite(note: Note) {
    try {
      const { note: saved } = await api<{ note: Note }>(`/api/notes/${note.id}`, { method: "PATCH", body: { toggleFavorite: true } });
      setNotes((all) => all.map((n) => (n.id === note.id ? { ...n, isFavorite: saved.isFavorite } : n)));
      setSelectedNote((current) => (current?.id === note.id ? { ...current, isFavorite: saved.isFavorite } : current));
    } catch (error) {
      toast(errorText(error), "error");
    }
  }

  const scrapeForm = {
    url,
    onUrlChange: changeUrl,
    collections,
    collectionId: scrapeCollectionId,
    onCollectionChange: setScrapeCollectionId,
    scraping,
    onScrape: () => void scrapeWebsite(),
    onCrawl: () => openCrawler(url),
  };

  return (
    <>
      <AppShell
        view={view}
        selectedModel={selectedModel}
        onModelChange={setSelectedModel}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenFolders={() => setFoldersOpen(true)}
        onOpenPlayground={() => setPlaygroundOpen(true)}
      >
        {view === "overview" && (
          <Overview
            {...scrapeForm}
            dataVersion={dataVersion}
            scrapeError={outcome && !outcome.ok ? outcome.message : null}
            onRetryScrape={(address) => {
              setUrl(address);
              void scrapeWebsite(address);
            }}
            onOpenNote={openNote}
            onOpenDataset={openDataset}
          />
        )}

        {view === "articles" && (
          <ArticlesView
            notes={notes}
            loading={notesLoading}
            error={notesError}
            onRetry={() => void fetchNotes()}
            selectedNote={selectedNote}
            reading={reading}
            onBack={() => setReading(false)}
            collections={collections}
            filters={{
              searchTerm,
              onSearchChange: setSearchTerm,
              isSemantic,
              onToggleSemantic: () => setIsSemantic(!isSemantic),
              selectedCollectionId,
              onCollectionChange: setSelectedCollectionId,
              onlyFavorites,
              onToggleFavorites: () => setOnlyFavorites(!onlyFavorites),
              sortBy,
              onSortChange: setSortBy,
            }}
            onClearFilters={() => {
              setSearchTerm("");
              setSelectedCollectionId(null);
              setOnlyFavorites(false);
            }}
            onSelectNote={(note) => {
              setSelectedNote(note);
              setReading(true);
            }}
            onDeleteNote={deleteNote}
            onToggleFavorite={toggleFavorite}
            onEditNote={setNoteToEdit}
            onOpenFolders={() => setFoldersOpen(true)}
          >
            <Workspace
              key={selectedNote?.id}
              note={openedNote}
              selectedModel={selectedModel}
              onOpenReaderMode={() => setReaderOpen(true)}
              onEditNote={() => selectedNote && setNoteToEdit(selectedNote)}
            />
          </ArticlesView>
        )}

        {view === "scraper" && (
          <ScraperView
            {...scrapeForm}
            outcome={outcome}
            selectedModel={selectedModel}
            onOpenNote={showNote}
            onRescrape={(address) => void scrapeWebsite(address, true)}
            onOpenBuilder={() => setBuilderOpen(true)}
            onOpenDataset={openDataset}
            onChanged={refreshOverview}
          />
        )}

        {view === "crawler" && <CrawlerView initialUrl={crawlUrl} collections={collections} onArticlesChanged={refreshOverview} />}

        {view === "datasets" && (
          <DatasetStudio
            openId={datasetId}
            onOpen={openDataset}
            collections={collections}
            dataVersion={dataVersion}
            onOpenDatasetBuilder={() => setBuilderOpen(true)}
            onAsk={(id) => askAbout(`dataset:${id}`)}
            onChanged={refreshOverview}
          />
        )}

        {view === "workflows" && <WorkflowBuilder selectedModel={selectedModel} onOpenDataset={openDataset} onChanged={refreshOverview} />}

        {view === "monitoring" && <SiteMonitorManager onChanged={refreshOverview} />}

        {view === "developer" && <ApiKeysManager onOpenPlayground={() => setPlaygroundOpen(true)} />}

        {view === "integrations" && <IntegrationsManager />}

        {view === "assistant" && <AiAssistant selectedModel={selectedModel} topic={assistantTopic} onTopicChange={setAssistantTopic} />}
      </AppShell>

      {searchOpen && (
        <GlobalSearch
          onClose={() => setSearchOpen(false)}
          onOpenNote={showNote}
          onOpenDataset={openDataset}
          onScrape={(address) => {
            setUrl(address);
            goTo("scraper");
            void scrapeWebsite(address);
          }}
          onOpenPlayground={() => setPlaygroundOpen(true)}
        />
      )}

      {readerOpen && openedNote && <ReaderMode note={openedNote} onClose={() => setReaderOpen(false)} />}

      {noteToEdit && (
        <NoteEditModal
          note={noteToEdit}
          collections={collections}
          onClose={() => setNoteToEdit(null)}
          onSaved={(saved) => {
            setNoteToEdit(null);
            keepFull(saved);
            setSelectedNote(saved);
            toast("Article saved.", "success");
            refreshOverview();
          }}
        />
      )}

      {foldersOpen && (
        <CollectionManager
          collections={collections}
          onClose={() => setFoldersOpen(false)}
          onChanged={async () => {
            await fetchCollections();
            refreshOverview();
          }}
        />
      )}

      {builderOpen && (
        <DatasetBuilderModal
          onClose={() => setBuilderOpen(false)}
          collections={collections}
          selectedModel={selectedModel}
          onChanged={refreshOverview}
          onOpenDataset={openDataset}
        />
      )}

      <ApiPlaygroundModal isOpen={playgroundOpen} onClose={() => setPlaygroundOpen(false)} />
    </>
  );
}

export default function Home() {
  return (
    <ToastProvider>
      <ConfirmProvider>
        <AuthGate>
          <MainDashboard />
        </AuthGate>
      </ConfirmProvider>
    </ToastProvider>
  );
}
