"use client";

import React, { useState } from "react";
import { Button } from "@/components/ui/Button";
import { textareaClass } from "@/components/ui/Field";
import type { QuickPrompt } from "@/types/chat";

interface ChatComposerProps {
  quickPrompts: QuickPrompt[];
  placeholder: string;
  busy: boolean;
  onSend: (text: string) => void;
}

export function ChatComposer({ quickPrompts, placeholder, busy, onSend }: ChatComposerProps) {
  const [text, setText] = useState("");

  function send() {
    if (busy || !text.trim()) return;
    onSend(text);
    setText("");
  }

  return (
    <div className="space-y-3 border-t border-line p-3 sm:p-4">
      <div className="flex gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Suggested questions">
        {quickPrompts.map((qp) => (
          <Button key={qp.label} size="sm" onClick={() => onSend(qp.prompt)} disabled={busy} title={qp.prompt} className="shrink-0">
            {qp.label}
          </Button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
        className="flex items-end gap-2"
      >
        <textarea
          aria-label={placeholder}
          placeholder={placeholder}
          rows={Math.min(5, Math.max(1, text.split("\n").length))}
          value={text}
          maxLength={4000}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            send();
          }}
          className={`${textareaClass} min-w-0 flex-1 resize-none`}
        />
        <Button type="submit" variant="primary" icon="send" disabled={busy || !text.trim()} className="h-11!">
          Send
        </Button>
      </form>
    </div>
  );
}
