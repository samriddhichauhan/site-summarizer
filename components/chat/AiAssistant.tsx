"use client";

import React, { useCallback, useEffect, useState } from "react";
import type { AiStatus } from "@/types/ai";
import {
  DATASET_QUICK_PROMPTS,
  DEFAULT_QUICK_PROMPTS,
  LIBRARY_QUICK_PROMPTS,
  type ChatScope,
  type ChatScopeOptions,
} from "@/types/chat";
import { useToast } from "../ui/Toast";
import { ChatComposer } from "./ChatComposer";
import { ChatMessages } from "./ChatMessages";
import { useAiChat } from "./useAiChat";

/** Select values are "library" or "<type>:<id>". */
function scopeFromKey(key: string): ChatScope {
  const [type, id] = key.split(":");
  return type === "library" ? { type } : { type: type as "collection" | "article" | "dataset", id: Number(id) };
}

const ABOUT: Record<ChatScope["type"], string> = {
  library: "Answers come from all your saved articles.",
  collection: "Answers come only from the articles in this folder.",
  article: "Answers come only from this article. The conversation is shared with the article reader.",
  dataset: "Answers come only from this dataset.",
};

async function getJson(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** AI Assistant tab: questions about saved articles and datasets, answered by the backend model. */
export function AiAssistant({ selectedModel }: { selectedModel: string }) {
  const [key, setKey] = useState("library");
  const [options, setOptions] = useState<ChatScopeOptions | null>(null);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const scope = scopeFromKey(key);

  const load = useCallback(async () => {
    try {
      const [scopes, models] = await Promise.all([getJson("/api/assistant/scopes"), getJson("/api/models")]);
      setOptions(scopes.scopes);
      setStatus(models);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is only set after the requests finish
    void load();
  }, [load]);

  const problem = loadFailed
    ? "The assistant could not load your saved content."
    : status && !status.available
      ? `${status.error} Start Ollama to get answers.`
      : null;

  return (
    <div className="space-y-6">
      <div className="rounded-3xl border border-white/10 bg-[#0f1117] p-6 shadow-xl space-y-3">
        <div>
          <span className="text-[10px] font-bold uppercase tracking-wider text-indigo-400">AI Assistant</span>
          <h2 className="text-lg font-bold text-white">Ask about your saved content</h2>
          <p className="text-xs text-white/50">{ABOUT[scope.type]}</p>
        </div>

        <label className="flex flex-wrap items-center gap-2 text-xs text-white/60">
          Ask about
          <select
            value={key}
            onChange={(e) => setKey(e.target.value)}
            className="max-w-full rounded-xl border border-white/10 bg-[#0a0c10] px-3 py-2 text-xs text-white outline-none focus:border-indigo-500"
          >
            <option value="library">All saved articles{options ? ` (${options.articleCount})` : ""}</option>
            {!!options?.collections.length && (
              <optgroup label="Folders">
                {options.collections.map((c) => (
                  <option key={c.id} value={`collection:${c.id}`}>
                    {c.name} ({c.articleCount})
                  </option>
                ))}
              </optgroup>
            )}
            {!!options?.datasets.length && (
              <optgroup label="Datasets">
                {options.datasets.map((d) => (
                  <option key={d.id} value={`dataset:${d.id}`}>
                    {d.name} ({d.rowCount} rows)
                  </option>
                ))}
              </optgroup>
            )}
            {!!options?.articles.length && (
              <optgroup label="One article">
                {options.articles.map((a) => (
                  <option key={a.id} value={`article:${a.id}`}>
                    {a.title.slice(0, 80)}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>

        {problem && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-200"
          >
            <span className="flex-1">{problem}</span>
            <button onClick={load} className="rounded-lg bg-rose-500/20 px-3 py-1.5 font-bold hover:bg-rose-500/40">
              Check again
            </button>
          </div>
        )}
        {status?.available && !status.embedModelInstalled && (
          <p className="text-[11px] text-amber-300/90">
            Articles are searched by keywords only. To search by meaning, run{" "}
            <code className="font-mono">ollama pull {status.embedModel}</code>.
          </p>
        )}
      </div>

      <AssistantConversation key={key} scope={scope} selectedModel={selectedModel} />
    </div>
  );
}

function AssistantConversation({ scope, selectedModel }: { scope: ChatScope; selectedModel: string }) {
  const { toast } = useToast();
  const scopeId = scope.type === "library" ? undefined : scope.id;
  const chat = useAiChat({
    historyUrl: `/api/assistant?scope=${scope.type}${scopeId ? `&scopeId=${scopeId}` : ""}`,
    sendUrl: "/api/assistant",
    payload: { scope: scope.type, scopeId },
    model: selectedModel,
  });

  async function handleClear() {
    if (await chat.clear()) toast("Chat history cleared.", "success");
    else toast("Failed to clear chat.", "error");
  }

  return (
    <div className="flex h-[560px] flex-col rounded-3xl border border-white/10 bg-[#0f1117] p-6 shadow-xl">
      {chat.messages.length > 0 && (
        <button
          onClick={handleClear}
          disabled={!!chat.pending}
          className="mb-2 self-end text-xs font-medium text-white/40 hover:text-rose-400 transition disabled:opacity-40"
        >
          Clear History
        </button>
      )}
      <ChatMessages
        chat={chat}
        empty={
          <>
            <p className="font-semibold text-white/70 mb-1">No messages yet</p>
            <p className="max-w-xs leading-relaxed">Ask a question, or start with one of the suggestions below.</p>
          </>
        }
      />
      <ChatComposer
        quickPrompts={
          scope.type === "dataset"
            ? DATASET_QUICK_PROMPTS
            : scope.type === "article"
              ? DEFAULT_QUICK_PROMPTS
              : LIBRARY_QUICK_PROMPTS
        }
        placeholder={scope.type === "dataset" ? "Ask about this dataset..." : "Ask about your saved articles..."}
        busy={!!chat.pending}
        onSend={chat.send}
      />
    </div>
  );
}
