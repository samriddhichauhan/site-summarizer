import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { abortWith, chatStreamResponse } from "@/lib/api/chat-stream";
import { optionalEnum, optionalModel, readJsonBody, requiredId, requiredString } from "@/lib/api/validation";
import { AssistantService } from "@/services/assistant.service";
import { ChatService } from "@/services/chat.service";
import type { ChatScope } from "@/types/chat";

const SCOPE_TYPES = ["library", "collection", "article", "dataset"] as const;

function parseScope(type: unknown, id: unknown): ChatScope {
  const scope = optionalEnum(type, "scope", SCOPE_TYPES) ?? "library";
  return scope === "library" ? { type: scope } : { type: scope, id: requiredId(id, "scopeId") };
}

function scopeFromUrl(req: Request): ChatScope {
  const { searchParams } = new URL(req.url);
  return parseScope(searchParams.get("scope"), searchParams.get("scopeId"));
}

/** Asks the AI Assistant about the saved content in one scope. Streams ChatStreamEvent lines. */
export const POST = apiRoute({ access: "session", route: "/api/assistant" }, async ({ req, requestId }) => {
  const body = await readJsonBody(req, { maxBytes: 32 * 1024 });
  const scope = parseScope(body.scope, body.scopeId);
  const question = requiredString(body.message, "message", { max: 4_000 });
  const model = optionalModel(body.model);

  const abort = abortWith(req);
  const events = await AssistantService.ask({ scope, question, model, signal: abort.signal, requestId });
  return chatStreamResponse(events, abort);
});

export const GET = apiRoute({ access: "session", route: "/api/assistant" }, async ({ req }) => {
  const messages = await ChatService.getHistory(scopeFromUrl(req));
  return NextResponse.json({ success: true, messages });
});

export const DELETE = apiRoute({ access: "session", route: "/api/assistant" }, async ({ req }) => {
  await ChatService.clearHistory(scopeFromUrl(req));
  return NextResponse.json({ success: true, message: "Chat history cleared." });
});
