"use client";

import React, { useEffect, useRef } from "react";
import { Button, IconButton } from "@/components/ui/Button";
import { Notice } from "@/components/ui/Field";
import { Markdown } from "@/components/ui/Markdown";
import { Skeleton } from "@/components/ui/Skeleton";
import { useCopy } from "@/lib/hooks/useCopy";
import type { ChatAnswerMeta, ChatMessageItem, ChatSource } from "@/types/chat";
import type { useAiChat } from "./useAiChat";

const METHOD_LABEL: Record<ChatAnswerMeta["method"], string> = {
  "full-text": "Read the full article",
  semantic: "Found by meaning",
  keyword: "Found by keywords",
  overview: "Titles and first lines only",
  dataset: "Dataset statistics and rows",
};

function Source({ source }: { source: ChatSource }) {
  const isLink = source.url && /^https?:\/\//i.test(source.url);
  return (
    <details className="rounded-lg border border-line bg-surface px-3 py-2">
      <summary className="text-[13px] text-ink">
        <span className="font-semibold text-accent-ink">[{source.n}]</span> {source.title}
      </summary>
      <div className="mt-2 space-y-2 text-[13px] text-ink-muted">
        {isLink && (
          <a href={source.url} target="_blank" rel="noopener noreferrer" className="block break-all text-accent-ink hover:underline">
            {source.url}
          </a>
        )}
        {source.snippets.map((s, i) => (
          <p key={i} className="border-l-2 border-line pl-2.5">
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
    <div className="mt-3 space-y-2 border-t border-line pt-3">
      {cited.length > 0 ? (
        <>
          <p className="text-xs font-medium text-ink-muted">Sources</p>
          {cited.map((s) => (
            <Source key={s.n} source={s} />
          ))}
        </>
      ) : (
        <details>
          <summary className="text-[13px] text-caution">This answer does not cite a source. Show what the model was given.</summary>
          <div className="mt-2 space-y-2">
            {meta.sources.map((s) => (
              <Source key={s.n} source={s} />
            ))}
          </div>
        </details>
      )}
      {meta.notices.map((n) => (
        <p key={n} className="text-[13px] text-caution">
          {n}
        </p>
      ))}
      <p className="text-xs text-ink-faint">
        {meta.model} · {METHOD_LABEL[meta.method]}
      </p>
    </div>
  );
}

function Bubble({ message, children }: { message: ChatMessageItem; children?: React.ReactNode }) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-xl bg-accent px-4 py-2.5 text-sm leading-relaxed text-on-accent">
          <span className="sr-only">You: </span>
          {message.content}
        </p>
      </div>
    );
  }
  return (
    <div className="max-w-full rounded-xl bg-subtle px-4 py-3 text-sm leading-relaxed text-ink sm:max-w-[90%]">
      <span className="sr-only">Assistant: </span>
      <Markdown text={message.content} />
      {children}
    </div>
  );
}

/** Conversation log with loading, streaming, error and retry states. */
export function ChatMessages({ chat, empty }: { chat: ReturnType<typeof useAiChat>; empty: React.ReactNode }) {
  const { messages, historyState, pending, failed } = chat;
  const logRef = useRef<HTMLDivElement>(null);
  const copy = useCopy();

  useEffect(() => {
    const log = logRef.current;
    if (log) log.scrollTop = log.scrollHeight;
  }, [messages, pending, failed]);

  const isEmpty = messages.length === 0 && !pending && !failed;
  return (
    <div ref={logRef} className="relative min-h-0 flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
      {historyState === "loading" && (
        <div role="status" aria-label="Loading conversation" className="space-y-4">
          <Skeleton className="ml-auto h-10 w-1/2" />
          <Skeleton className="h-24 w-4/5" />
        </div>
      )}
      {historyState === "failed" && (
        <Notice action={<Button size="sm" onClick={chat.reloadHistory}>Try again</Button>}>Earlier messages could not be loaded.</Notice>
      )}
      {historyState === "ready" && isEmpty && (
        <div className="flex h-full flex-col items-center justify-center text-center text-sm text-ink-muted">{empty}</div>
      )}

      {messages.map((m, i) => (
        <Bubble key={i} message={m}>
          {m.meta && <AnswerDetails meta={m.meta} />}
          <IconButton icon="copy" label="Copy answer" onClick={() => copy(m.content, "Answer")} className="-mb-1 -ml-2 mt-1" />
        </Bubble>
      ))}

      {pending && (
        <>
          <Bubble message={{ role: "user", content: pending.question }} />
          {pending.answer && <Bubble message={{ role: "assistant", content: pending.answer }} />}
          <div className="flex items-center gap-3 text-[13px] text-ink-muted">
            <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-accent" aria-hidden="true" />
            <span role="status">{pending.answer ? "Writing the answer…" : pending.status}</span>
            <Button size="sm" onClick={chat.stop}>
              Stop
            </Button>
          </div>
        </>
      )}

      {failed && (
        <>
          <Bubble message={{ role: "user", content: failed.question }} />
          <Notice
            action={
              <Button size="sm" icon="refresh" onClick={chat.retry}>
                Retry
              </Button>
            }
          >
            No answer: {failed.message}
          </Notice>
        </>
      )}
    </div>
  );
}
