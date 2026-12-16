import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { notFound } from "@/lib/api/errors";
import {
  idParam,
  optionalBoolean,
  optionalNullableId,
  optionalString,
  optionalStringArray,
  readJsonBody,
} from "@/lib/api/validation";
import { NoteService } from "@/services/note.service";
import type { NoteUpdateInput } from "@/types/note";

type Params = { id: string };

export const GET = apiRoute<Params>({ access: "session", route: "/api/notes/[id]" }, async ({ params }) => {
  const note = await NoteService.findById(idParam(params.id));
  if (!note) throw notFound("Note not found.");
  return NextResponse.json({ success: true, note });
});

export const PATCH = apiRoute<Params>({ access: "session", route: "/api/notes/[id]" }, async ({ req, params }) => {
  const noteId = idParam(params.id);
  const body = await readJsonBody(req, { maxBytes: 256 * 1024 });

  if (optionalBoolean(body.toggleFavorite, "toggleFavorite")) {
    const updated = await NoteService.toggleFavorite(noteId);
    return NextResponse.json({ success: true, note: updated });
  }

  // Only these fields can be changed by clients.
  const update: NoteUpdateInput = {
    title: optionalString(body.title, "title", { max: 500 }),
    summary: optionalString(body.summary, "summary", { max: 50_000 }),
    tldr: optionalString(body.tldr, "tldr", { max: 2_000 }),
    takeaways: optionalStringArray(body.takeaways, "takeaways", { maxItems: 50, maxLength: 1_000 }),
    keywords: optionalStringArray(body.keywords, "keywords", { maxItems: 50, maxLength: 100 }),
    difficulty: optionalString(body.difficulty, "difficulty", { max: 30 }) as NoteUpdateInput["difficulty"],
    isFavorite: optionalBoolean(body.isFavorite, "isFavorite"),
    collectionId: optionalNullableId(body.collectionId, "collectionId"),
    tagNames: optionalStringArray(body.tagNames, "tagNames", { maxItems: 30, maxLength: 50 }),
  };

  const updatedNote = await NoteService.updateNote(noteId, update);
  return NextResponse.json({ success: true, note: updatedNote });
});

export const DELETE = apiRoute<Params>({ access: "session", route: "/api/notes/[id]" }, async ({ params }) => {
  await NoteService.deleteNote(idParam(params.id));
  return NextResponse.json({ success: true, message: "Note deleted successfully." });
});
