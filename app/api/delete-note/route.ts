import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { badRequest } from "@/lib/api/errors";
import { MAX_ID, optionalInt, optionalString, readJsonBody } from "@/lib/api/validation";
import { NoteService } from "@/services/note.service";

export const POST = apiRoute({ access: "session", route: "/api/delete-note" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 8 * 1024 });
  const id = optionalInt(body.id, "id", { min: 1, max: MAX_ID });
  const url = optionalString(body.url, "url", { max: 2048 });
  if (id === undefined && !url) throw badRequest("Note URL or ID is required.");

  await NoteService.deleteNote(id ?? (url as string));
  return NextResponse.json({ success: true, message: "Note deleted successfully." });
});
