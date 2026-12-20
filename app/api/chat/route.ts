import { apiRoute } from "@/lib/api/handler";
import { abortWith, chatStreamResponse } from "@/lib/api/chat-stream";
import { optionalModel, readJsonBody, requiredId, requiredString } from "@/lib/api/validation";
import { AssistantService } from "@/services/assistant.service";

/** Chat about one article (reader panel). Streams ChatStreamEvent lines. */
export const POST = apiRoute({ access: "session", route: "/api/chat" }, async ({ req, requestId }) => {
  const body = await readJsonBody(req, { maxBytes: 32 * 1024 });
  const id = requiredId(body.noteId, "noteId");
  const question = requiredString(body.message, "message", { max: 4_000 });
  const model = optionalModel(body.model);

  const abort = abortWith(req);
  const events = await AssistantService.ask({
    scope: { type: "article", id },
    question,
    model,
    signal: abort.signal,
    requestId,
  });
  return chatStreamResponse(events, abort);
});
