/**
 * AI settings, all read from environment variables (see .env.example).
 * Values are read on every call; invalid numbers fall back to the default.
 */
// Node's fetch gives up on a silent server after 300 s, so no timeout may exceed that.
const MAX_TIMEOUT_MS = 290_000;

/** Numeric AI settings: default and allowed range. The startup check reports values outside it. */
export const AI_NUMBER_SETTINGS = {
  OLLAMA_NUM_CTX: { fallback: 4096, min: 1024, max: 131_072 },
  AI_CHAT_MAX_TOKENS: { fallback: 700, min: 50, max: 8192 },
  AI_CHAT_TIMEOUT_MS: { fallback: 240_000, min: 1_000, max: MAX_TIMEOUT_MS },
  AI_CHAT_IDLE_TIMEOUT_MS: { fallback: 60_000, min: 1_000, max: MAX_TIMEOUT_MS },
  AI_SUMMARY_TIMEOUT_MS: { fallback: 45_000, min: 1_000, max: MAX_TIMEOUT_MS },
  AI_EXTRACTION_TIMEOUT_MS: { fallback: 90_000, min: 1_000, max: MAX_TIMEOUT_MS },
  AI_EMBED_TIMEOUT_MS: { fallback: 60_000, min: 1_000, max: MAX_TIMEOUT_MS },
  AI_INDEX_WAIT_MS: { fallback: 20_000, min: 0, max: MAX_TIMEOUT_MS },
  AI_CONTEXT_CHARS: { fallback: 4_000, min: 1_000, max: 200_000 },
  AI_RETRIEVAL_TOP_K: { fallback: 6, min: 1, max: 30 },
  AI_RETRIEVAL_MIN_SIMILARITY: { fallback: 0.6, min: 0, max: 1 },
} as const;

export type AiNumberSetting = keyof typeof AI_NUMBER_SETTINGS;

/** The configured value, or the default when it is missing, not a number or out of range. */
export function aiNumber(name: AiNumberSetting, env: NodeJS.ProcessEnv = process.env): number {
  const { fallback, min, max } = AI_NUMBER_SETTINGS[name];
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

export const aiConfig = {
  /** Model used when the request does not name one. */
  chatModel: () => process.env.OLLAMA_MODEL?.trim() || "phi:latest",
  embedModel: () => process.env.OLLAMA_EMBED_MODEL?.trim() || "nomic-embed-text",

  /** Address of the Ollama server. 0.0.0.0 is a listen address, not one to connect to. */
  host: () => (process.env.OLLAMA_HOST?.trim() || "http://127.0.0.1:11434").replace("0.0.0.0", "127.0.0.1"),

  /** Context window (tokens) requested from the model. */
  numCtx: () => Math.round(aiNumber("OLLAMA_NUM_CTX")),
  /** Longest chat answer, in tokens. */
  maxAnswerTokens: () => Math.round(aiNumber("AI_CHAT_MAX_TOKENS")),

  /** Wait for the first word (includes loading the model and reading the prompt). */
  firstTokenTimeoutMs: () => aiNumber("AI_CHAT_TIMEOUT_MS"),
  /** Longest pause between two words once the answer has started. */
  idleTimeoutMs: () => aiNumber("AI_CHAT_IDLE_TIMEOUT_MS"),
  summaryTimeoutMs: () => aiNumber("AI_SUMMARY_TIMEOUT_MS"),
  extractionTimeoutMs: () => aiNumber("AI_EXTRACTION_TIMEOUT_MS"),
  embedTimeoutMs: () => aiNumber("AI_EMBED_TIMEOUT_MS"),

  /** How long a question waits for new articles to be indexed before matching them by keywords. */
  indexWaitMs: () => aiNumber("AI_INDEX_WAIT_MS"),

  /** Saved text given to the model per question, in characters. */
  contextChars: () => Math.round(aiNumber("AI_CONTEXT_CHARS")),
  /** Passages retrieved per question. */
  topK: () => Math.round(aiNumber("AI_RETRIEVAL_TOP_K")),
  /** Cosine similarity below which a passage counts as unrelated. Depends on the embedding model. */
  minSimilarity: () => aiNumber("AI_RETRIEVAL_MIN_SIMILARITY"),
};

/** Ollama treats "name" and "name:latest" as the same model. */
export function sameModel(a: string, b: string): boolean {
  const full = (m: string) => (m.includes(":") ? m : `${m}:latest`);
  return full(a) === full(b);
}
