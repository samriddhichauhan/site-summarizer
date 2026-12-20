/**
 * AI settings, all read from environment variables (see .env.example).
 * Values are read on every call; invalid numbers fall back to the default.
 */
function numberFromEnv(name: string, fallback: number, min: number, max: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
}

// Node's fetch gives up on a silent server after 300 s, so no timeout may exceed that.
const MAX_TIMEOUT_MS = 290_000;

export const aiConfig = {
  /** Model used when the request does not name one. */
  chatModel: () => process.env.OLLAMA_MODEL?.trim() || "phi:latest",
  embedModel: () => process.env.OLLAMA_EMBED_MODEL?.trim() || "nomic-embed-text",

  /** Address of the Ollama server. 0.0.0.0 is a listen address, not one to connect to. */
  host: () => (process.env.OLLAMA_HOST?.trim() || "http://127.0.0.1:11434").replace("0.0.0.0", "127.0.0.1"),

  /** Context window (tokens) requested from the model. */
  numCtx: () => Math.round(numberFromEnv("OLLAMA_NUM_CTX", 4096, 1024, 131_072)),
  /** Longest chat answer, in tokens. */
  maxAnswerTokens: () => Math.round(numberFromEnv("AI_CHAT_MAX_TOKENS", 700, 50, 8192)),

  /** Wait for the first word (includes loading the model and reading the prompt). */
  firstTokenTimeoutMs: () => numberFromEnv("AI_CHAT_TIMEOUT_MS", 240_000, 1_000, MAX_TIMEOUT_MS),
  /** Longest pause between two words once the answer has started. */
  idleTimeoutMs: () => numberFromEnv("AI_CHAT_IDLE_TIMEOUT_MS", 60_000, 1_000, MAX_TIMEOUT_MS),
  summaryTimeoutMs: () => numberFromEnv("AI_SUMMARY_TIMEOUT_MS", 45_000, 1_000, MAX_TIMEOUT_MS),
  extractionTimeoutMs: () => numberFromEnv("AI_EXTRACTION_TIMEOUT_MS", 90_000, 1_000, MAX_TIMEOUT_MS),
  embedTimeoutMs: () => numberFromEnv("AI_EMBED_TIMEOUT_MS", 60_000, 1_000, MAX_TIMEOUT_MS),

  /** How long a question waits for new articles to be indexed before matching them by keywords. */
  indexWaitMs: () => numberFromEnv("AI_INDEX_WAIT_MS", 20_000, 0, MAX_TIMEOUT_MS),

  /** Saved text given to the model per question, in characters. */
  contextChars: () => Math.round(numberFromEnv("AI_CONTEXT_CHARS", 4_000, 1_000, 200_000)),
  /** Passages retrieved per question. */
  topK: () => Math.round(numberFromEnv("AI_RETRIEVAL_TOP_K", 6, 1, 30)),
  /** Cosine similarity below which a passage counts as unrelated. Depends on the embedding model. */
  minSimilarity: () => numberFromEnv("AI_RETRIEVAL_MIN_SIMILARITY", 0.6, 0, 1),
};

/** Ollama treats "name" and "name:latest" as the same model. */
export function sameModel(a: string, b: string): boolean {
  const full = (m: string) => (m.includes(":") ? m : `${m}:latest`);
  return full(a) === full(b);
}
