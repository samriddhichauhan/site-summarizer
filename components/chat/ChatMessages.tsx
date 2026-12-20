"use client";

import React, { useEffect, useRef } from "react";
import type { ChatAnswerMeta, ChatMessageItem, ChatSource } from "@/types/chat";
import { useToast } from "../ui/Toast";
import type { useAiChat } from "./useAiChat";

const METHOD_LABEL: Record<ChatAnswerMeta["method"], string> = {
  "full-text": "Read the full article",
  semantic: "Found by meaning (embeddings)",
  keyword: "Found by keywords",
  overview: "Titles and first lines only",
  dataset: "Dataset statistics and rows",
};

function Source({ source }: { source: ChatSource }) {
  const isLink = source.url && /^https?:\/\//i.test(source.url);
  return (
    <details className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5">
      <summary className="cursor-pointer text-[11px] text-white/80">
        <span className="font-bold text-indigo-300">[{source.n}]</span> {source.title}
      </summary>
      <div className="mt-1.5 space-y-1.5 text-[11px] text-white/50">
        {isLink && (
          <a
            href={source.url}
            target="_blank"
            rel="noopener noreferrer"
            className="block break-all text-indigo-300 hover:underline"
          >
            {source.url}
          </a>
        )}
        {source.snippets.map((s, i) => (
          <p key={i} className="border-l border-white/10 pl-2">
            {s}
          </p>
        ))}
      </div>
    </details>
  );
}

function AnswerDetails({ meta }: { meta: ChatAnswerMeta }) {
  const cited = meta.sources.filter((s) => s.cited);
  return (
    <div className="mt-3 space-y-2 border-t border-white/10 pt-2">
      {cited.length > 0 ? (
        <>
          <p className="text-[10px] font-bold uppercase tracking-wider text-white/40">Sources</p>
          {cited.map((s) => (
            <Source key={s.n} source={s} />
          ))}
        </>
      ) : (
        <details>
          <summary className="cursor-pointer text-[11px] text-amber-300/90">
            This answer does not cite a source. Show what the model was given.
          </summary>
          <div className="mt-2 space-y-2">
            {meta.sources.map((s) => (
              <Source key={s.n} source={s} />
            ))}
          </div>
        </details>
      )}
      {meta.notices.map((n) => (
        <p key={n} className="text-[11px] text-amber-300/80">
          {n}
        </p>
      ))}
      <p className="font-mono text-[10px] text-white/30">
        {meta.model} · {METHOD_LABEL[meta.method]}
      </p>
    </div>
  );
}

function Bubble({ message, children }: { message: ChatMessageItem; children?: React.ReactNode }) {
  const isUser = message.role === "user";
  return (
    <div className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}>
      <div
        className={`group relative max-w-[85%] rounded-2xl p-3.5 text-xs leading-relaxed ${
          isUser
            ? "bg-indigo-600 text-white rounded-br-none"
            : "bg-white/[0.05] border border-white/10 text-slate-200 rounded-bl-none"
        }`}
      >
        <div className="whitespace-pre-wrap break-words font-sans">{message.content}</div>
        {children}
      </div>
      <span className="text-[9px] text-white/30 mt-1 px-1">{isUser ? "You" : "AI"}</span>
    </div>
  );
}

/** Conversation log with loading, streaming, error and retry states. */
export function ChatMessages({ chat, empty }: { chat: ReturnType<typeof useAiChat>; empty: React.ReactNode }) {
  const { messages, historyState, pending, failed } = chat;
  const logRef = useRef<HTMLDivElement>(null);
  const { toast } = useToast();

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages, pending, failed]);

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast("Copied message to clipboard!", "success");
    } catch {
      toast("Copy failed.", "error");
    }
  }

  const isEmpty = messages.length === 0 && !pending && !failed;
  return (
    <div ref={logRef} className="flex-1 overflow-y-auto space-y-3 pr-2 mb-3">
      {historyState === "loading" && <p className="py-6 text-center text-xs text-white/40">Loading history...</p>}
      {historyState === "failed" && (
        <p className="text-center text-xs text-rose-300">
          Earlier messages could not be loaded.{" "}
          <button onClick={chat.reloadHistory} className="font-bold underline">
            Try again
          </button>
        </p>
      )}
      {historyState === "ready" && isEmpty && (
        <div className="flex flex-col items-center justify-center h-full text-center text-xs text-white/40 p-4">
          {empty}
        </div>
      )}

      {messages.map((m, i) => (
        <Bubble key={i} message={m}>
          {m.role === "assistant" && (
            <>
              {m.meta && <AnswerDetails meta={m.meta} />}
              <button
                onClick={() => copy(m.content)}
                className="mt-2 opacity-0 group-hover:opacity-100 focus:opacity-100 text-[10px] text-white/50 hover:text-white transition"
              >
                Copy Response
              </button>
            </>
          )}
        </Bubble>
      ))}

      {pending && (
        <>
          <Bubble message={{ role: "user", content: pending.question }} />
          {pending.answer && <Bubble message={{ role: "assistant", content: pending.answer }} />}
          <div role="status" className="flex items-center gap-2 text-xs text-indigo-400 font-medium">
            <span className="h-2 w-2 rounded-full bg-indigo-400 animate-pulse" />
            {pending.answer ? "AI is writing..." : pending.status}
            <button onClick={chat.stop} className="ml-2 text-white/50 underline hover:text-white">
              Stop
            </button>
          </div>
        </>
      )}

      {failed && (
        <>
          <Bubble message={{ role: "user", content: failed.question }} />
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
          >
            <span className="flex-1">No answer: {failed.message}</span>
            <button
              onClick={chat.retry}
              className="rounded-lg bg-rose-500/20 px-3 py-1.5 font-bold hover:bg-rose-500/40 transition"
            >
              Retry
            </button>
          </div>
        </>
      )}
    </div>
  );
}
