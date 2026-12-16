import { StructuredSummary } from "./note";

export interface OllamaModel {
  name: string;
  size?: number;
  digest?: string;
  modified_at?: string;
}

export interface AISummarizeOptions {
  model?: string;
  timeoutMs?: number;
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
