import { apiRoute } from "@/lib/api/handler";
import { notFound } from "@/lib/api/errors";
import { optionalModel, readJsonBody, requiredId, requiredString } from "@/lib/api/validation";
import { logger } from "@/lib/logger";
import { NoteService } from "@/services/note.service";
import { ChatService } from "@/services/chat.service";
import { streamArticleChat } from "@/lib/ollama";

export const POST = apiRoute({ access: "session", route: "/api/chat" }, async ({ req, requestId }) => {
  const body = await readJsonBody(req, { maxBytes: 32 * 1024 });
  const noteId = requiredId(body.noteId, "noteId");
  const message = requiredString(body.message, "message", { max: 4_000 });
  const model = optionalModel(body.model);

  const note = await NoteService.findById(noteId);
  if (!note) throw notFound("Article note not found.");

  // 1. Save the user message
  await ChatService.saveMessage({ noteId: note.id, role: "user", content: message });

  // 2. Earlier conversation, without the message just saved
  const history = await ChatService.getHistory(note.id);
  const pastHistory = history.slice(0, -1).map((m) => ({ role: m.role, content: m.content }));

  // 3. Stream the answer
  const encoder = new TextEncoder();
  let fullAssistantResponse = "";

  const stream = new ReadableStream({
    async start(controller) {
      try {
        for await (const chunk of streamArticleChat(note.content, note.title, pastHistory, message, model)) {
          fullAssistantResponse += chunk;
          controller.enqueue(encoder.encode(chunk));
        }

        // 4. Save the full assistant answer
        if (fullAssistantResponse.trim()) {
          await ChatService.saveMessage({ noteId: note.id, role: "assistant", content: fullAssistantResponse });
        }
        controller.close();
      } catch (err) {
        logger.error("chat.stream_failed", { requestId, noteId: note.id, error: err });
        controller.error(new Error("Chat stream failed."));
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
});
