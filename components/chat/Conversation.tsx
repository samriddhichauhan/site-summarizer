"use client";

import React from "react";
import { Button } from "@/components/ui/Button";
import { useConfirm } from "@/components/ui/Confirm";
import { useToast } from "@/components/ui/Toast";
import type { QuickPrompt } from "@/types/chat";
import { ChatComposer } from "./ChatComposer";
import { ChatMessages } from "./ChatMessages";
import { useAiChat } from "./useAiChat";

interface ConversationProps {
  title: string;
  /** Says what the answers are based on. */
  about: string;
  options: Parameters<typeof useAiChat>[0];
  quickPrompts: QuickPrompt[];
  placeholder: string;
  onCleared?: () => void;
  className?: string;
}

/** One conversation with its header, messages and question field. Mount it with a key per conversation. */
export function Conversation({ title, about, options, quickPrompts, placeholder, onCleared, className = "" }: ConversationProps) {
  const { toast } = useToast();
  const confirm = useConfirm();
  const chat = useAiChat(options);

  async function clear() {
    const ok = await confirm({
      title: "Clear this conversation?",
      body: "All questions and answers in it will be deleted. This cannot be undone.",
      action: "Clear conversation",
    });
    if (!ok) return;
    if (await chat.clear()) onCleared?.();
    else toast("The conversation could not be cleared.", "error");
  }

  return (
    <div className={`flex flex-col overflow-hidden rounded-xl border border-line bg-surface ${className}`}>
      <div className="flex min-h-13 items-center justify-between gap-3 border-b border-line py-2 pl-4 pr-2 sm:pl-5">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-ink">{title}</h2>
          <p className="truncate text-xs text-ink-faint" title={about}>
            {about}
          </p>
        </div>
        {chat.messages.length > 0 && (
          <Button variant="ghost" size="sm" icon="trash" onClick={clear} disabled={!!chat.pending}>
            Clear
          </Button>
        )}
      </div>
      <ChatMessages
        chat={chat}
        empty={
          <>
            <p className="font-medium text-ink">No questions yet</p>
            <p className="mt-1 max-w-xs leading-relaxed">Write your own question, or choose a suggestion below.</p>
          </>
        }
      />
      <ChatComposer quickPrompts={quickPrompts} placeholder={placeholder} busy={!!chat.pending} onSend={chat.send} />
    </div>
  );
}
