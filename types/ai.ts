import { StructuredSummary } from "./note";

export interface OllamaModel {
  name: string;
  size?: number;
  digest?: string;
  modified_at?: string;
  /** Embedding models turn text into vectors and cannot chat. */
  kind?: "chat" | "embedding";
}

/** GET /api/models */
export interface AiStatus {
  /** Whether Ollama answered. */
  available: boolean;
  error?: string;
  models: OllamaModel[];
  defaultModel: string;
  defaultModelInstalled: boolean;
  embedModel: string;
  embedModelInstalled: boolean;
}

export interface AISummarizeOptions {
  model?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

/**
 * How a summary was produced:
 * - ai: structured JSON from the model
 * - ai-unstructured: the model answered in prose; structured fields left empty
 * - extractive: model unavailable; sentences/terms taken verbatim from the page
 * - none: there was no content to summarize
 */
export type SummaryMethod = "ai" | "ai-unstructured" | "extractive" | "none";

export interface AISummarizeResult {
  summaryText: string;
  structured: StructuredSummary;
  modelUsed: string;
  /** True when the AI model was not used (extractive or none). */
  isFallback: boolean;
  summaryMethod: SummaryMethod;
  /** Client-safe reason the AI model could not be used. */
  aiError?: string;
}
