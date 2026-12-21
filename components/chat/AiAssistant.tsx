"use client";

import React from "react";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Field, inputClass, Notice } from "@/components/ui/Field";
import { PageHeader } from "@/components/ui/Page";
import { timeAgo } from "@/lib/format";
import { useApi } from "@/lib/hooks/useApi";
import type { AiStatus } from "@/types/ai";
import {
  DATASET_QUICK_PROMPTS,
  DEFAULT_QUICK_PROMPTS,
  LIBRARY_QUICK_PROMPTS,
  scopeFromKey,
  scopeKey,
  type ChatScope,
  type ChatScopeOptions,
} from "@/types/chat";
import { Conversation } from "./Conversation";

const ABOUT: Record<ChatScope["type"], string> = {
  library: "Answers use all your saved articles.",
  collection: "Answers use only the articles in this folder.",
  article: "Answers use only the text of this article.",
  dataset: "Answers use only this dataset.",
};

function titleOf(scope: ChatScope, options: ChatScopeOptions | undefined): string {
  if (scope.type === "library") return "All saved articles";
  const { id } = scope;
  if (scope.type === "article") return options?.articles.find((a) => a.id === id)?.title ?? "Article";
  if (scope.type === "collection") return options?.collections.find((c) => c.id === id)?.name ?? "Folder";
  return options?.datasets.find((d) => d.id === id)?.name ?? "Dataset";
}

interface AiAssistantProps {
  selectedModel: string;
  /** What is being asked about, see scopeKey. */
  topic: string;
  onTopicChange: (key: string) => void;
}

/** Questions about saved articles and datasets, answered by the backend model. */
export function AiAssistant({ selectedModel, topic, onTopicChange }: AiAssistantProps) {
  const scopes = useApi<{ scopes: ChatScopeOptions }>("/api/assistant/scopes", 30_000);
  const models = useApi<AiStatus>("/api/models");
  const options = scopes.data?.scopes;
  const status = models.data;
  const scope = scopeFromKey(topic);
  const id = scope.type === "library" ? undefined : scope.id;

  const problem = scopes.error
    ? `Your saved content could not be loaded. ${scopes.error}`
    : status && !status.available
      ? `${status.error} Start Ollama to get answers.`
      : models.error;

  return (
    <div className="ui space-y-6">
      <PageHeader title="AI Assistant" description="Ask questions about what you have collected. Answers name the sources they are based on." />

      {problem && (
        <Notice
          action={
            <Button
              size="sm"
              icon="refresh"
              onClick={() => {
                void scopes.reload();
                void models.reload();
              }}
            >
              Check again
            </Button>
          }
        >
          {problem}
        </Notice>
      )}
      {status?.available && !status.embedModelInstalled && (
        <Notice tone="caution">
          Articles are searched by keywords only. To search by meaning, run <code className="font-mono">ollama pull {status.embedModel}</code>.
        </Notice>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[280px_minmax(0,1fr)]">
        <div className="space-y-6">
          <Field label="Ask about">
            <select value={topic} onChange={(e) => onTopicChange(e.target.value)} className={inputClass}>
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
          </Field>

          {!!options?.conversations.length && (
            <Card>
              <CardHeader title="Earlier conversations" />
              <ul className="max-h-48 divide-y divide-line overflow-y-auto lg:max-h-[50dvh]">
                {options.conversations.map((c) => {
                  const key = scopeKey(c.scope);
                  return (
                    <li key={key}>
                      <button
                        type="button"
                        aria-current={key === topic || undefined}
                        onClick={() => onTopicChange(key)}
                        className={`block w-full px-5 py-2.5 text-left -outline-offset-2! hover:bg-subtle ${key === topic ? "bg-subtle" : ""}`}
                      >
                        <span className="block truncate text-sm text-ink">{c.title}</span>
                        <span className="block text-xs text-ink-faint">
                          {c.questions} {c.questions === 1 ? "question" : "questions"} · {timeAgo(c.lastAt)}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>

        <Conversation
          key={topic}
          title={titleOf(scope, options)}
          about={ABOUT[scope.type]}
          options={{
            historyUrl: `/api/assistant?scope=${scope.type}${id ? `&scopeId=${id}` : ""}`,
            sendUrl: "/api/assistant",
            payload: { scope: scope.type, scopeId: id },
            model: selectedModel,
            onAnswered: scopes.reload,
          }}
          onCleared={scopes.reload}
          quickPrompts={scope.type === "dataset" ? DATASET_QUICK_PROMPTS : scope.type === "article" ? DEFAULT_QUICK_PROMPTS : LIBRARY_QUICK_PROMPTS}
          placeholder={scope.type === "dataset" ? "Ask about this dataset" : "Ask about your saved articles"}
          className="h-[70dvh] min-h-[28rem] shadow-card"
        />
      </div>
    </div>
  );
}
