"use client";

import React from "react";
import { DEFAULT_QUICK_PROMPTS } from "@/types/chat";
import type { Note } from "@/types/note";
import { Conversation } from "./Conversation";

/** Chat about one article. Render with key={note.id}: each article has its own conversation. */
export function ChatPanel({ note, selectedModel }: { note: Note; selectedModel: string }) {
  return (
    <Conversation
      title="Questions about this article"
      about="Answers use only the text of this article."
      options={{ historyUrl: `/api/notes/${note.id}/chat`, sendUrl: "/api/chat", payload: { noteId: note.id }, model: selectedModel }}
      quickPrompts={DEFAULT_QUICK_PROMPTS}
      placeholder="Ask about this article"
      className="h-[65dvh] min-h-96"
    />
  );
}
