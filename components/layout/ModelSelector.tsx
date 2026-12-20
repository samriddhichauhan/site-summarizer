"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Tooltip } from "@/components/ui/Tooltip";
import type { AiStatus } from "@/types/ai";

interface ModelSelectorProps {
  collapsed: boolean;
  selectedModel: string;
  onModelChange: (model: string) => void;
}

const fullName = (name: string) => (name.includes(":") ? name : `${name}:latest`);

/** Shows whether Ollama answers right now and picks the model used for summaries and chat. */
export function ModelSelector({ collapsed, selectedModel, onModelChange }: ModelSelectorProps) {
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [checking, setChecking] = useState(true);
  const selected = useRef(selectedModel);
  useEffect(() => {
    selected.current = selectedModel;
  }, [selectedModel]);

  const check = useCallback(async () => {
    try {
      const res = await fetch("/api/models");
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error();
      const status = data as AiStatus;
      setAi(status);
      // Keep the choice if it is installed; otherwise the configured model, then the first one.
      const names = status.models.filter((m) => m.kind !== "embedding").map((m) => m.name);
      if (names.length > 0 && !names.includes(selected.current)) {
        onModelChange(names.find((n) => fullName(n) === fullName(status.defaultModel)) ?? names[0]);
      }
    } catch {
      setAi(null);
    } finally {
      setChecking(false);
    }
  }, [onModelChange]);

  useEffect(() => {
    void Promise.resolve().then(check);
  }, [check]);

  const models = (ai?.models ?? []).filter((m) => m.kind !== "embedding");
  const ready = Boolean(ai?.available && models.length > 0);
  const label = checking ? "Checking local AI" : ready ? "Local AI ready" : ai?.available ? "No AI model installed" : "Local AI is offline";
  const dot = <span className={`h-2 w-2 shrink-0 rounded-full ${ready ? "bg-positive" : "bg-ink-faint"}`} aria-hidden="true" />;

  function recheck() {
    setChecking(true);
    void check();
  }

  if (collapsed) {
    return (
      <Tooltip label={`${label}. Click to check again.`}>
        <button
          type="button"
          onClick={recheck}
          aria-label={`${label}. Check again`}
          className="flex h-9 w-full items-center justify-center rounded-lg hover:bg-subtle"
        >
          {dot}
        </button>
      </Tooltip>
    );
  }

  return (
    <div>
      <div className="flex items-center gap-2 pl-1 text-xs text-ink-muted">
        {dot}
        <span className="flex-1" aria-live="polite">
          {label}
        </span>
        <button
          type="button"
          onClick={recheck}
          disabled={checking}
          aria-label="Check local AI again"
          title="Check again"
          className="rounded p-1 text-ink-faint hover:bg-subtle hover:text-ink"
        >
          <Icon name="refresh" className={`h-3.5 w-3.5 ${checking ? "animate-spin" : ""}`} />
        </button>
      </div>
      {ready ? (
        <select
          aria-label="AI model"
          value={selectedModel}
          onChange={(e) => onModelChange(e.target.value)}
          className="mt-2 h-8 w-full rounded-lg border border-line bg-surface px-2 text-[13px] text-ink"
        >
          {models.map((m) => (
            <option key={m.name} value={m.name}>
              {m.name}
            </option>
          ))}
        </select>
      ) : (
        !checking && (
          <p className="mt-1 pl-1 text-xs leading-relaxed text-ink-faint">
            {ai?.available ? "Run “ollama pull phi” to add one." : "Start Ollama to use AI summaries and chat."}
          </p>
        )
      )}
    </div>
  );
}
