import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { MAX_ID, optionalEnum, optionalInt, optionalString } from "@/lib/api/validation";
import { NoteService } from "@/services/note.service";

const SORT_OPTIONS = ["newest", "oldest", "title", "readingTime"] as const;

/**
 * Lists leave out the article text, the extracted page data and the embedding: together they are
 * over 90% of the size, and only an opened article needs them (GET /api/notes/[id]).
 */
function listItem<T extends { content: string; extractedData: string | null; embedding: string | null }>(note: T) {
  const rest: Omit<T, "content" | "extractedData" | "embedding"> & Partial<T> = { ...note };
  delete rest.content;
  delete rest.extractedData;
  delete rest.embedding;
  return rest;
}

export const GET = apiRoute({ access: "session", route: "/api/notes" }, async ({ req }) => {
  const { searchParams } = new URL(req.url);

  if (searchParams.get("stats") === "true") {
    const stats = await NoteService.getStats();
    return NextResponse.json({ success: true, stats });
  }

  const isFavoriteParam = searchParams.get("isFavorite");
  const notes = await NoteService.getAllNotes({
    search: optionalString(searchParams.get("search"), "search", { max: 500 }),
    collectionId: optionalInt(searchParams.get("collectionId"), "collectionId", { min: 1, max: MAX_ID }),
    tag: optionalString(searchParams.get("tag"), "tag", { max: 100 }),
    isFavorite: isFavoriteParam === "true" ? true : isFavoriteParam === "false" ? false : undefined,
    difficulty: optionalString(searchParams.get("difficulty"), "difficulty", { max: 30 }),
    isSemantic: searchParams.get("semantic") === "true",
    sortBy: optionalEnum(searchParams.get("sortBy"), "sortBy", SORT_OPTIONS) ?? "newest",
  });

  // Response shape kept as a bare array for the existing dashboard.
  return NextResponse.json(notes.map(listItem));
});
