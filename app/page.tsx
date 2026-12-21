"use client";

import { useEffect, useState, useCallback } from "react";
import { AppShell } from "@/components/layout/AppShell";
import { GlobalSearch } from "@/components/layout/GlobalSearch";
import { Overview } from "@/components/dashboard/Overview";
import { ArticlesView } from "@/components/articles/ArticlesView";
import { ScraperView } from "@/components/scraper/ScraperView";
import { CrawlerView } from "@/components/crawler/CrawlerView";
import { NoteEditModal } from "@/components/notes/NoteEditModal";
import { Workspace } from "@/components/reader/Workspace";
import { ReaderMode } from "@/components/reader/ReaderMode";
import { CollectionManager } from "@/components/collections/CollectionManager";
import { DatasetBuilderModal } from "@/components/dataset/DatasetBuilderModal";
import { StructuredExtractionModal } from "@/components/extraction/StructuredExtractionModal";
import { ApiKeysManager } from "@/components/developer/ApiKeysManager";
import { ApiPlaygroundModal } from "@/components/developer/ApiPlaygroundModal";
import { DatasetStudio } from "@/components/dataset/DatasetStudio";
import { WorkflowBuilder } from "@/components/workflow/WorkflowBuilder";
import { SiteMonitorManager } from "@/components/monitoring/SiteMonitorManager";
import { IntegrationsManager } from "@/components/integrations/IntegrationsManager";
import { AiAssistant } from "@/components/chat/AiAssistant";
import { ToastProvider, useToast } from "@/components/ui/Toast";
import { AuthGate } from "@/components/auth/AuthGate";
import { useStoredState } from "@/lib/hooks/useStoredState";
import { goTo, useView } from "@/lib/hooks/useView";
import { parseView } from "@/lib/navigation";
import { Note, NoteUpdateInput } from "@/types/note";
import { Collection } from "@/types/collection";

function MainDashboard() {
  const view = useView();
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [scrapeError, setScrapeError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Note[]>([]);
  const [notesLoading, setNotesLoading] = useState(true);
  const [selectedNote, setSelectedNote] = useState<Note | null>(null);
  const [storedModel, setSelectedModel] = useStoredState("dataforge-model");
  const selectedModel = storedModel ?? ""; // empty: the server uses its configured model
  const [collections, setCollections] = useState<Collection[]>([]);

  // Filter & Search State
  const [searchTerm, setSearchTerm] = useState("");
  const [isSemantic, setIsSemantic] = useState(true);
  const [selectedCollectionId, setSelectedCollectionId] = useState<number | null>(null);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [sortBy, setSortBy] = useState("newest");
  const [scrapeCollectionId, setScrapeCollectionId] = useState<number | null>(null);

  // Modals & Overlays
  const [isReaderModeOpen, setIsReaderModeOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isCollectionsModalOpen, setIsCollectionsModalOpen] = useState(false);
  const [isDatasetBuilderOpen, setIsDatasetBuilderOpen] = useState(false);
  const [isStructuredExtractionOpen, setIsStructuredExtractionOpen] = useState(false);
  const [isPlaygroundOpen, setIsPlaygroundOpen] = useState(false);
  const [noteToEdit, setNoteToEdit] = useState<Note | null>(null);

  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [crawlUrl, setCrawlUrl] = useState("");
  const [datasetId, setDatasetId] = useState<number | null>(null);
  const [assistantTopic, setAssistantTopic] = useState("library");

  // Raised whenever saved data changed, so the overview loads its numbers again
  const [dataVersion, setDataVersion] = useState(0);
  const refreshOverview = useCallback(() => setDataVersion((v) => v + 1), []);

  const { toast } = useToast();

  const fetchNotes = useCallback(async () => {
    try {
      const params = new URLSearchParams();
      if (searchTerm) params.append("search", searchTerm);
      if (isSemantic) params.append("semantic", "true");
      if (selectedCollectionId) params.append("collectionId", String(selectedCollectionId));
      if (onlyFavorites) params.append("isFavorite", "true");
      if (sortBy) params.append("sortBy", sortBy);

      const res = await fetch(`/api/notes?${params.toString()}`);
      const data = await res.json();
      const loadedNotes: Note[] = Array.isArray(data) ? data : [];
      setNotes(loadedNotes);

      setSelectedNote((current) => current ?? loadedNotes[0] ?? null);
    } catch {
      toast("Failed to load notes.", "error");
    } finally {
      setNotesLoading(false);
    }
  }, [searchTerm, isSemantic, selectedCollectionId, onlyFavorites, sortBy, toast]);

  const fetchCollections = useCallback(async () => {
    try {
      const res = await fetch("/api/collections");
      const data = await res.json();
      if (data.success) {
        setCollections(data.collections);
      }
    } catch {
      //
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(fetchNotes);
  }, [fetchNotes]);

  useEffect(() => {
    void Promise.resolve().then(fetchCollections);
  }, [fetchCollections]);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setIsSearchOpen((open) => !open);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function changeUrl(value: string) {
    setUrl(value);
    setScrapeError(null);
  }

  /** Scrapes a page, saves it and opens the article. */
  async function scrapeWebsite(address = url) {
    const entered = address.trim();
    if (!entered || loading) return;
    const target = /^[a-z][a-z0-9+.-]*:/i.test(entered) ? entered : `https://${entered}`;

    try {
      setLoading(true);
      setScrapeError(null);
      const res = await fetch("/api/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: target,
          model: selectedModel,
          collectionId: scrapeCollectionId,
        }),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        const message = data.message || "Failed to scrape webpage.";
        setScrapeError(message);
        toast(message, "error");
        refreshOverview(); // the failed attempt is listed under recent activity
        return;
      }

      toast(data.message || "Article scraped successfully!", "success");
      setSelectedNote(data.note);
      setUrl("");
      refreshOverview();
      if (parseView(window.location.hash) === "overview") goTo("articles");

      await fetchNotes();
    } catch {
      const message = "Something went wrong while connecting to the server.";
      setScrapeError(message);
      toast(message, "error");
    } finally {
      setLoading(false);
    }
  }

  function showNote(note: Note) {
    setSelectedNote(note);
    goTo("articles");
  }

  async function openNote(noteId: number) {
    const loaded = notes.find((n) => n.id === noteId);
    if (loaded) return showNote(loaded);
    try {
      const res = await fetch(`/api/notes/${noteId}`);
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast(data.message || "This article could not be opened.", "error");
        return;
      }
      showNote(data.note);
    } catch {
      toast("Something went wrong while connecting to the server.", "error");
    }
  }

  function openDataset(id: number | null) {
    setDatasetId(id);
    goTo("datasets");
  }

  function openCrawler(address = "") {
    setCrawlUrl(address.trim());
    goTo("crawler");
  }

  function editNote(note: Note) {
    setNoteToEdit(note);
    setIsEditModalOpen(true);
  }

  async function deleteNote(noteId: number) {
    try {
      const res = await fetch(`/api/notes/${noteId}`, { method: "DELETE" });
      const data = await res.json();

      if (!res.ok || !data.success) {
        toast(data.message || "Failed to delete note.", "error");
        return;
      }

      toast("Article deleted.", "success");

      if (selectedNote?.id === noteId) {
        setSelectedNote(null);
      }

      await fetchNotes();
      refreshOverview();
    } catch {
      toast("Error deleting note.", "error");
    }
  }

  async function toggleFavorite(noteId: number) {
    try {
      const res = await fetch(`/api/notes/${noteId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ toggleFavorite: true }),
      });
      const data = await res.json();

      if (data.success && data.note) {
        setNotes((prev) =>
          prev.map((n) => (n.id === noteId ? { ...n, isFavorite: data.note.isFavorite } : n))
        );
        if (selectedNote?.id === noteId) {
          setSelectedNote((prev) => (prev ? { ...prev, isFavorite: data.note.isFavorite } : null));
        }
        toast(data.note.isFavorite ? "Added to favorites" : "Removed from favorites", "info");
      }
    } catch {
      toast("Failed to update favorite.", "error");
    }
  }

  async function saveEditedNote(noteId: number, updatedData: NoteUpdateInput) {
    try {
      const res = await fetch(`/api/notes/${noteId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(updatedData),
      });
      const data = await res.json();

      if (!res.ok || !data.success) {
        toast(data.message || "Failed to save note changes.", "error");
        return;
      }

      toast("Note updated successfully!", "success");
      setSelectedNote(data.note);
      await fetchNotes();
    } catch {
      toast("Error saving note.", "error");
    }
  }

  async function createCollection(name: string, color?: string) {
    try {
      const res = await fetch("/api/collections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, color }),
      });
      const data = await res.json();

      if (data.success) {
        toast(`Folder "${name}" created!`, "success");
        await fetchCollections();
      } else {
        toast(data.message || "Failed to create collection.", "error");
      }
    } catch {
      toast("Error creating collection.", "error");
    }
  }

  async function deleteCollection(id: number) {
    try {
      const res = await fetch(`/api/collections/${id}`, { method: "DELETE" });
      const data = await res.json();

      if (data.success) {
        toast("Folder deleted.", "success");
        await fetchCollections();
      } else {
        toast(data.message || "Failed to delete collection.", "error");
      }
    } catch {
      toast("Error deleting collection.", "error");
    }
  }

  const workspace = (
    <Workspace
      note={selectedNote}
      loading={loading}
      selectedModel={selectedModel}
      onOpenReaderMode={() => setIsReaderModeOpen(true)}
      onEditNote={() => selectedNote && editNote(selectedNote)}
    />
  );

  return (
    <>
      <AppShell
        view={view}
        selectedModel={selectedModel}
        onModelChange={setSelectedModel}
        onOpenSearch={() => setIsSearchOpen(true)}
        onOpenFolders={() => setIsCollectionsModalOpen(true)}
        onOpenPlayground={() => setIsPlaygroundOpen(true)}
      >
        {view === "overview" && (
          <Overview
            dataVersion={dataVersion}
            url={url}
            onUrlChange={changeUrl}
            collections={collections}
            collectionId={scrapeCollectionId}
            onCollectionChange={setScrapeCollectionId}
            scraping={loading}
            scrapeError={scrapeError}
            onScrape={() => scrapeWebsite()}
            onCrawl={() => openCrawler(url)}
            onRetryScrape={(address) => {
              setUrl(address);
              scrapeWebsite(address);
            }}
            onOpenNote={openNote}
            onOpenDataset={openDataset}
          />
        )}

        {view === "articles" && (
          <ArticlesView
            notes={notes}
            loading={notesLoading}
            selectedNote={selectedNote}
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
            onSelectNote={setSelectedNote}
            onDeleteNote={deleteNote}
            onToggleFavorite={toggleFavorite}
            onEditNote={editNote}
          >
            {workspace}
          </ArticlesView>
        )}

        {view === "scraper" && (
          <ScraperView
            url={url}
            onUrlChange={changeUrl}
            loading={loading}
            onScrape={() => scrapeWebsite()}
            onOpenExtraction={() => setIsStructuredExtractionOpen(true)}
          >
            {workspace}
          </ScraperView>
        )}

        {view === "crawler" && (
          <CrawlerView
            initialUrl={crawlUrl}
            collections={collections}
            onArticlesChanged={() => {
              fetchNotes();
              refreshOverview();
            }}
          />
        )}

        {view === "datasets" && (
          <DatasetStudio
            openId={datasetId}
            onOpen={openDataset}
            collections={collections}
            dataVersion={dataVersion}
            onOpenDatasetBuilder={() => setIsDatasetBuilderOpen(true)}
            onAsk={(id) => {
              setAssistantTopic(`dataset:${id}`);
              goTo("assistant");
            }}
            onChanged={refreshOverview}
          />
        )}

        {view === "workflows" && <WorkflowBuilder selectedModel={selectedModel} onOpenDataset={openDataset} onChanged={refreshOverview} />}

        {view === "monitoring" && <SiteMonitorManager onChanged={refreshOverview} />}

        {view === "developer" && <ApiKeysManager onOpenPlayground={() => setIsPlaygroundOpen(true)} />}

        {view === "integrations" && <IntegrationsManager />}

        {view === "assistant" && <AiAssistant selectedModel={selectedModel} topic={assistantTopic} onTopicChange={setAssistantTopic} />}
      </AppShell>

      {isSearchOpen && (
        <GlobalSearch
          onClose={() => setIsSearchOpen(false)}
          onOpenNote={showNote}
          onOpenDataset={openDataset}
          onScrape={(address) => {
            setUrl(address);
            goTo("overview");
            scrapeWebsite(address);
          }}
          onOpenPlayground={() => setIsPlaygroundOpen(true)}
        />
      )}

      {/* Reader Mode Full Overlay */}
      {isReaderModeOpen && selectedNote && (
        <ReaderMode note={selectedNote} onClose={() => setIsReaderModeOpen(false)} />
      )}

      {/* Edit Note Modal */}
      <NoteEditModal
        isOpen={isEditModalOpen}
        onClose={() => setIsEditModalOpen(false)}
        note={noteToEdit}
        collections={collections}
        onSave={saveEditedNote}
      />

      {/* Collections / Folders Manager Modal */}
      <CollectionManager
        isOpen={isCollectionsModalOpen}
        onClose={() => setIsCollectionsModalOpen(false)}
        collections={collections}
        onCreateCollection={createCollection}
        onDeleteCollection={deleteCollection}
      />

      {/* Dataset Builder Modal */}
      {isDatasetBuilderOpen && (
        <DatasetBuilderModal
          onClose={() => setIsDatasetBuilderOpen(false)}
          collections={collections}
          selectedModel={selectedModel}
          onChanged={() => {
            fetchNotes();
            refreshOverview();
          }}
          onOpenDataset={openDataset}
        />
      )}

      {/* AI Structured Extraction Modal */}
      <StructuredExtractionModal
        isOpen={isStructuredExtractionOpen}
        onClose={() => setIsStructuredExtractionOpen(false)}
        selectedModel={selectedModel}
      />

      {/* Developer API Playground Modal */}
      <ApiPlaygroundModal
        isOpen={isPlaygroundOpen}
        onClose={() => setIsPlaygroundOpen(false)}
      />
    </>
  );
}

export default function Home() {
  return (
    <ToastProvider>
      <AuthGate>
        <MainDashboard />
      </AuthGate>
    </ToastProvider>
  );
}