"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { readChatStream } from "@/lib/ai/read-chat-stream";
import type { ChatMessageItem } from "@/types/chat";

interface UseAiChatOptions {
  /** GET returns the saved messages, DELETE clears them. */
  historyUrl: string;
  sendUrl: string;
  /** Fields sent along with every message (scope, noteId...). */
  payload: Record<string, unknown>;
  model: string;
  /** Called after an answer was saved. */
  onAnswered?: () => void;
}

/**
 * Chat state for one conversation. Mount it with a `key` per conversation, so
 * switching conversations starts clean and stops a running answer.
 */
export function useAiChat({ historyUrl, sendUrl, payload, model, onAnswered }: UseAiChatOptions) {
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [historyState, setHistoryState] = useState<"loading" | "ready" | "failed">("loading");
  const [pending, setPending] = useState<{ question: string; answer: string; status: string } | null>(null);
  const [failed, setFailed] = useState<{ question: string; message: string } | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const loadHistory = useCallback(
    async (signal?: AbortSignal) => {
      try {
        const res = await fetch(historyUrl, { signal });
        const data = await res.json();
        if (!res.ok || !data.success) throw new Error("history failed");
        setMessages(data.messages);
        setHistoryState("ready");
      } catch {
        if (!signal?.aborted) setHistoryState("failed");
      }
    },
    [historyUrl]
  );

  useEffect(() => {
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is only set after the request finishes
    void loadHistory(controller.signal);
    return () => {
      controller.abort();
      abortRef.current?.abort();
    };
  }, [loadHistory]);

  async function send(text: string) {
    const question = text.trim();
    if (!question || abortRef.current) return;
    const controller = new AbortController();
    abortRef.current = controller;
    setFailed(null);
    setPending({ question, answer: "", status: "Connecting…" });

    try {
      const res = await fetch(sendUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, message: question, model: model || undefined }),
        signal: controller.signal,
      });
      const { content, meta } = await readChatStream(res, (event) => {
        if (event.type === "status") setPending((p) => p && { ...p, status: event.message });
        else if (event.type === "token") setPending((p) => p && { ...p, answer: p.answer + event.text });
      });
      setMessages((prev) => [...prev, { role: "user", content: question }, { role: "assistant", content, meta }]);
      onAnswered?.();
    } catch (err) {
      // A partial answer is dropped: it is not saved and may be misleading.
      setFailed({
        question,
        message: controller.signal.aborted
          ? "You stopped this answer."
          : err instanceof TypeError
            ? "The server could not be reached."
            : (err as Error).message,
      });
    } finally {
      abortRef.current = null;
      setPending(null);
    }
  }

  async function clear(): Promise<boolean> {
    try {
      const res = await fetch(historyUrl, { method: "DELETE" });
      if (!res.ok) return false;
      setMessages([]);
      setFailed(null);
      return true;
    } catch {
      return false;
    }
  }

  return {
    messages,
    historyState,
    reloadHistory: () => {
      setHistoryState("loading");
      void loadHistory();
    },
    /** The question being answered, with the answer so far; null when idle. */
    pending,
    /** The last question that got no answer, with the reason. */
    failed,
    send,
    retry: () => {
      if (failed) void send(failed.question);
    },
    stop: () => abortRef.current?.abort(),
    clear,
  };
}
