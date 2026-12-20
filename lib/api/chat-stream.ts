import type { ChatStreamEvent } from "@/types/chat";

/** Sends chat events as newline-delimited JSON; stops the producer when the client disconnects. */
export function chatStreamResponse(
  events: AsyncGenerator<ChatStreamEvent, void, void>,
  abort: AbortController
): Response {
  // Nobody reads on after a disconnect, so the producer must be told to finish and clean up.
  const finish = () => void events.return().catch(() => undefined);
  if (abort.signal.aborted) finish();
  else abort.signal.addEventListener("abort", finish, { once: true });

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      const { value, done } = await events.next();
      if (done) controller.close();
      else controller.enqueue(encoder.encode(`${JSON.stringify(value)}\n`));
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** Aborts with the request, or when the response stream is cancelled. */
export function abortWith(req: Request): AbortController {
  const abort = new AbortController();
  if (req.signal.aborted) abort.abort();
  else req.signal.addEventListener("abort", () => abort.abort(), { once: true });
  return abort;
}
