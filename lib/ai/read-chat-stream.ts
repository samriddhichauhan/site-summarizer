import type { ChatAnswerMeta, ChatStreamEvent } from "@/types/chat";

/**
 * Reads the event stream of /api/chat or /api/assistant and returns the final
 * answer. Throws an Error with a user-facing message if the request was
 * refused, the model failed, or the stream ended without a complete answer.
 */
export async function readChatStream(
  res: Response,
  onEvent: (event: ChatStreamEvent) => void
): Promise<{ content: string; meta: ChatAnswerMeta }> {
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => null);
    throw new Error(body?.message || `The request failed (HTTP ${res.status}).`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line) as ChatStreamEvent;
      if (event.type === "error") throw new Error(event.message);
      if (event.type === "done") return { content: event.content, meta: event.meta };
      onEvent(event);
    }
    if (done) throw new Error("The connection closed before the answer was complete.");
  }
}
