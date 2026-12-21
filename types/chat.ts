/** What a question may be answered from. Each scope has its own context and history. */
export type ChatScope =
  | { type: "library" }
  | { type: "collection"; id: number }
  | { type: "article"; id: number }
  | { type: "dataset"; id: number };

/**
 * How the context for an answer was chosen:
 * - full-text: the whole article fitted in the context
 * - semantic: passages found with embeddings (and shared words)
 * - keyword: passages found by shared words only (embedding model not usable)
 * - overview: nothing matched the question; only titles and short summaries were given
 * - dataset: computed dataset statistics plus matching rows
 */
export type ContextMethod = "full-text" | "semantic" | "keyword" | "overview" | "dataset";

export interface ChatSource {
  /** Number used for this source in the answer, e.g. [1]. */
  n: number;
  type: "article" | "dataset";
  id: number;
  title: string;
  url?: string;
  /** Start of the passages given to the model. */
  snippets: string[];
  /** True when the answer refers to this source. */
  cited: boolean;
}

export interface ChatAnswerMeta {
  model: string;
  method: ContextMethod;
  sources: ChatSource[];
  /** Things the user should know, e.g. that only part of an article was read. */
  notices: string[];
}

export interface ChatMessageItem {
  id?: number;
  role: "user" | "assistant";
  content: string;
  createdAt?: string | Date;
  meta?: ChatAnswerMeta | null;
}

/** One line of the newline-delimited JSON stream sent by /api/chat and /api/assistant. */
export type ChatStreamEvent =
  | { type: "status"; message: string }
  | { type: "token"; text: string }
  | { type: "done"; content: string; meta: ChatAnswerMeta }
  | { type: "error"; code: string; message: string };

/** GET /api/assistant/scopes */
export interface ChatScopeOptions {
  articleCount: number;
  articles: { id: number; title: string }[];
  collections: { id: number; name: string; articleCount: number }[];
  datasets: { id: number; name: string; rowCount: number }[];
  /** Conversations with at least one answer, newest first. */
  conversations: { scope: ChatScope; title: string; questions: number; lastAt: string }[];
}

/** Text form of a scope: "library" or "<type>:<id>". */
export const scopeKey = (scope: ChatScope) => (scope.type === "library" ? "library" : `${scope.type}:${scope.id}`);

export function scopeFromKey(key: string): ChatScope {
  const [type, id] = key.split(":");
  return type === "library" ? { type } : { type: type as "collection" | "article" | "dataset", id: Number(id) };
}

export interface QuickPrompt {
  label: string;
  prompt: string;
}

export const DEFAULT_QUICK_PROMPTS: QuickPrompt[] = [
  { label: "Explain Simply", prompt: "Explain this article in simple language suitable for a beginner." },
  { label: "Interview Questions", prompt: "Generate 5 important technical interview questions and answers based on this article." },
  { label: "Exam Notes", prompt: "Create concise, high-yield exam study notes based on this article." },
  { label: "Explain in Hindi", prompt: "Explain the main points of this article in Hindi." },
  { label: "5 Bullet Summary", prompt: "Summarize the key findings of this article in exactly 5 bullet points." },
  { label: "Disadvantages & Limits", prompt: "What are the limitations, risks, or disadvantages mentioned in this article?" },
];

export const LIBRARY_QUICK_PROMPTS: QuickPrompt[] = [
  { label: "What have I saved?", prompt: "Give me an overview of the topics covered by my saved articles." },
  { label: "Key Facts", prompt: "What are the most important facts in my saved articles?" },
];

export const DATASET_QUICK_PROMPTS: QuickPrompt[] = [
  { label: "Describe Dataset", prompt: "Describe what this dataset contains and what each column means." },
  { label: "Generate SQL", prompt: "Write a SQL CREATE TABLE statement that fits this dataset's columns." },
  { label: "Find Quality Issues", prompt: "Which quality problems does this dataset have, such as missing values or duplicate rows?" },
  { label: "Suggest Preprocessing", prompt: "Suggest preprocessing steps for this dataset based on its columns and quality." },
];
