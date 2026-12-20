"use client";

import React from "react";
import { Note } from "@/types/note";
import { DEFAULT_QUICK_PROMPTS } from "@/types/chat";
import { useToast } from "../ui/Toast";
import { ChatComposer } from "./ChatComposer";
import { ChatMessages } from "./ChatMessages";
import { useAiChat } from "./useAiChat";

interface ChatPanelProps {
  note: Note;
  selectedModel: string;
}

/** Chat about one article. Render with key={note.id}: each article has its own conversation. */
export function ChatPanel({ note, selectedModel }: ChatPanelProps) {
  const { toast } = useToast();
  const chat = useAiChat({
    historyUrl: `/api/notes/${note.id}/chat`,
    sendUrl: "/api/chat",
    payload: { noteId: note.id },
    model: selectedModel,
  });

  async function handleClear() {
    if (await chat.clear()) toast("Chat history cleared.", "success");
    else toast("Failed to clear chat.", "error");
  }

  return (
    <div className="flex flex-col h-[520px] rounded-2xl border border-white/10 bg-black/40 p-4">
      <div className="flex items-center justify-between border-b border-white/10 pb-3 mb-3 text-xs">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-white">AI Article Assistant</span>
          {selectedModel && <span className="text-[10px] text-white/40 font-mono">({selectedModel})</span>}
        </div>
        {chat.messages.length > 0 && (
          <button
            onClick={handleClear}
            disabled={!!chat.pending}
            className="text-white/40 hover:text-rose-400 text-xs font-medium transition disabled:opacity-40"
          >
            Clear History
          </button>
        )}
      </div>

      <ChatMessages
        chat={chat}
        empty={
          <>
            <p className="font-semibold text-white/70 mb-1">Ask questions about this article</p>
            <p className="max-w-xs leading-relaxed">
              AI will answer using only the content of &quot;{note.title}&quot;.
            </p>
          </>
        }
      />
      <ChatComposer
        quickPrompts={DEFAULT_QUICK_PROMPTS}
        placeholder="Ask anything about this article..."
        busy={!!chat.pending}
        onSend={chat.send}
      />
    </div>
  );
}
