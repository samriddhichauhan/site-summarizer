"use client";

import React, { useState } from "react";
import type { QuickPrompt } from "@/types/chat";

interface ChatComposerProps {
  quickPrompts: QuickPrompt[];
  placeholder: string;
  busy: boolean;
  onSend: (text: string) => void;
}

export function ChatComposer({ quickPrompts, placeholder, busy, onSend }: ChatComposerProps) {
  const [text, setText] = useState("");
  return (
    <>
      <div className="flex flex-wrap gap-1.5 mb-3">
        {quickPrompts.map((qp) => (
          <button
            key={qp.label}
            onClick={() => onSend(qp.prompt)}
            disabled={busy}
            className="rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-white/70 hover:bg-white/10 hover:text-white transition disabled:opacity-40"
          >
            {qp.label}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (busy || !text.trim()) return;
          onSend(text);
          setText("");
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          aria-label={placeholder}
          placeholder={placeholder}
          value={text}
          maxLength={4000}
          onChange={(e) => setText(e.target.value)}
          className="h-11 flex-1 min-w-0 rounded-xl border border-white/10 bg-black/50 px-3.5 text-xs text-white placeholder:text-white/30 outline-none focus:border-indigo-500/50"
        />
        <button
          type="submit"
          disabled={busy || !text.trim()}
          className="h-11 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-xs font-bold text-white transition disabled:opacity-40 shrink-0"
        >
          Send
        </button>
      </form>
    </>
  );
}
