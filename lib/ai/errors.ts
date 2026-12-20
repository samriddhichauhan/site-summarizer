export type AiErrorCode =
  | "ai_unavailable"
  | "ai_model_missing"
  | "ai_insufficient_memory"
  | "ai_timeout"
  | "ai_invalid_output"
  | "ai_cancelled"
  | "ai_error";

/** An AI failure whose message is safe to show to the user. */
export class AiCallError extends Error {
  constructor(
    readonly code: AiErrorCode,
    message: string
  ) {
    super(message);
    this.name = "AiCallError";
  }
}

export const AI_HTTP_STATUS: Record<AiErrorCode, number> = {
  ai_unavailable: 503,
  ai_model_missing: 503,
  ai_insufficient_memory: 503,
  ai_timeout: 504,
  ai_invalid_output: 502,
  ai_cancelled: 499,
  ai_error: 502,
};

/** Maps whatever the Ollama client threw to a stable code and a client-safe message. */
export function classifyOllamaError(err: unknown, model: string): AiCallError {
  if (err instanceof AiCallError) return err;
  const e = err as { message?: string; status_code?: number; cause?: { code?: string }; code?: string; name?: string };
  const message = String(e?.message ?? "");
  const code = e?.cause?.code ?? e?.code;
  if (e?.status_code === 404 || /model .*not found|pull the model|no such model/i.test(message)) {
    return new AiCallError(
      "ai_model_missing",
      `The AI model "${model}" is not installed in Ollama. Install it with: ollama pull ${model}`
    );
  }
  if (/more system memory|out of memory|insufficient memory/i.test(message)) {
    return new AiCallError(
      "ai_insufficient_memory",
      `There is not enough free memory to run "${model}". Close other programs or choose a smaller model.`
    );
  }
  if (e?.name === "AbortError" || /timed out|timeout/i.test(message) || code === "UND_ERR_HEADERS_TIMEOUT") {
    return new AiCallError("ai_timeout", "The AI model did not respond in time.");
  }
  if (
    code === "ECONNREFUSED" ||
    code === "ENOTFOUND" ||
    code === "ECONNRESET" ||
    code === "EHOSTUNREACH" ||
    /fetch failed|ECONNREFUSED|connect|network|socket hang up/i.test(message)
  ) {
    return new AiCallError("ai_unavailable", "The local AI service (Ollama) is not reachable.");
  }
  if (/did not receive done|terminated/i.test(message)) {
    return new AiCallError("ai_error", "The AI model stopped before finishing its answer.");
  }
  return new AiCallError("ai_error", "The AI model failed to process the request.");
}
