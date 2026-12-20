import { Ollama, type ChatResponse, type Message } from "ollama";
import type { OllamaModel } from "@/types/ai";
import { aiConfig, sameModel } from "./config";
import { AiCallError, classifyOllamaError } from "./errors";

/** Ollama client for one call: aborting the signal closes the connection, which stops the model. */
function ollamaClient(signal: AbortSignal): Ollama {
  return new Ollama({
    host: aiConfig.host(),
    fetch: (input, init) =>
      fetch(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, signal]) : signal }),
  });
}

/** An abort signal that fires on timeout or when the caller's own signal fires. */
class Deadline {
  private readonly controller = new AbortController();
  private timer: NodeJS.Timeout | undefined;
  private readonly onParentAbort = () =>
    this.controller.abort(new AiCallError("ai_cancelled", "The request was cancelled."));

  constructor(private readonly parent?: AbortSignal) {
    if (parent?.aborted) this.onParentAbort();
    else parent?.addEventListener("abort", this.onParentAbort, { once: true });
  }

  get signal(): AbortSignal {
    return this.controller.signal;
  }

  arm(ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(
      () => this.controller.abort(new AiCallError("ai_timeout", "The AI model did not respond in time.")),
      ms
    );
  }

  /** Settles like `work`, but rejects as soon as the deadline fires. */
  async race<T>(work: Promise<T>): Promise<T> {
    let onAbort: () => void = () => undefined;
    const aborted = new Promise<never>((_, reject) => {
      onAbort = () => reject(this.signal.reason);
      if (this.signal.aborted) onAbort();
      else this.signal.addEventListener("abort", onAbort, { once: true });
    });
    try {
      return await Promise.race([work, aborted]);
    } finally {
      this.signal.removeEventListener("abort", onAbort);
    }
  }

  dispose() {
    clearTimeout(this.timer);
    this.parent?.removeEventListener("abort", this.onParentAbort);
  }
}

async function callOllama<T>(
  model: string,
  timeoutMs: number,
  signal: AbortSignal | undefined,
  run: (client: Ollama) => Promise<T>
): Promise<T> {
  const deadline = new Deadline(signal);
  deadline.arm(timeoutMs);
  try {
    return await deadline.race(run(ollamaClient(deadline.signal)));
  } catch (err) {
    throw classifyOllamaError(err, model);
  } finally {
    deadline.dispose();
  }
}

/** One complete reply. Throws AiCallError on any failure. */
export async function chatOnce(opts: {
  model: string;
  prompt: string;
  temperature: number;
  timeoutMs: number;
  json?: boolean;
  signal?: AbortSignal;
}): Promise<string> {
  const response = await callOllama(opts.model, opts.timeoutMs, opts.signal, (client) =>
    client.chat({
      model: opts.model,
      messages: [{ role: "user", content: opts.prompt }],
      ...(opts.json ? { format: "json" } : {}),
      options: { temperature: opts.temperature, num_ctx: aiConfig.numCtx() },
    })
  );
  return String(response?.message?.content ?? "").trim();
}

/**
 * Streams a reply piece by piece. Returns whether it was cut off at the length
 * limit. Throws AiCallError on any failure, including an empty reply.
 */
export async function* streamChat(opts: {
  model: string;
  messages: Message[];
  signal?: AbortSignal;
}): AsyncGenerator<string, { truncated: boolean }, void> {
  const deadline = new Deadline(opts.signal);
  deadline.arm(aiConfig.firstTokenTimeoutMs());
  let gotText = false;
  let truncated = false;
  try {
    const stream = await deadline.race(
      ollamaClient(deadline.signal).chat({
        model: opts.model,
        messages: opts.messages,
        stream: true,
        options: {
          temperature: 0.1,
          num_ctx: aiConfig.numCtx(),
          num_predict: aiConfig.maxAnswerTokens(),
        },
      })
    );
    const iterator: AsyncIterator<ChatResponse> = stream[Symbol.asyncIterator]();
    for (;;) {
      const { value, done } = await deadline.race(iterator.next());
      if (done) break;
      deadline.arm(aiConfig.idleTimeoutMs());
      const text = value.message?.content;
      if (value.done) truncated = value.done_reason === "length";
      if (text) {
        if (text.trim()) gotText = true;
        yield text;
      }
    }
  } catch (err) {
    throw classifyOllamaError(err, opts.model);
  } finally {
    deadline.dispose();
  }
  if (!gotText) throw new AiCallError("ai_invalid_output", "The AI model returned an empty answer.");
  return { truncated };
}

/**
 * Prepares text for the embedding model. These models only know lower-case,
 * accent-free text, and Ollama (seen in 0.22) does not convert it for them:
 * words with capitals or accents become "unknown" and unrelated texts look alike.
 */
function embeddingInput(model: string, text: string, kind?: "query" | "document"): string {
  const isNomic = /^nomic-embed-text(:|$)/.test(model);
  const uncased = isNomic || /^(mxbai-embed-large|all-minilm)(:|$)/.test(model);
  const input = uncased ? text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase() : text;
  // nomic-embed-text is trained with these task prefixes.
  return isNomic && kind ? `search_${kind}: ${input}` : input;
}

export interface EmbeddingBatch {
  model: string;
  vectors: number[][];
}

/**
 * Real embeddings from the embedding model; throws AiCallError when they
 * cannot be produced. There is no substitute vector: a hash or another model's
 * vector looks valid but cannot be compared with the stored ones.
 */
export async function embedTexts(
  texts: string[],
  opts: { model?: string; kind?: "query" | "document"; signal?: AbortSignal; timeoutMs?: number } = {}
): Promise<EmbeddingBatch> {
  const model = opts.model || aiConfig.embedModel();
  const response = await callOllama(model, opts.timeoutMs ?? aiConfig.embedTimeoutMs(), opts.signal, (client) =>
    client.embed({ model, input: texts.map((t) => embeddingInput(model, t, opts.kind)) })
  );
  const vectors = response?.embeddings;
  const size = vectors?.[0]?.length ?? 0;
  if (
    !Array.isArray(vectors) ||
    vectors.length !== texts.length ||
    size === 0 ||
    !vectors.every((v) => v.length === size && v.every(Number.isFinite))
  ) {
    throw new AiCallError("ai_invalid_output", "The embedding model returned an invalid result.");
  }
  return { model, vectors };
}

/** Models installed in Ollama. Throws AiCallError when Ollama cannot be reached. */
export async function listInstalledModels(signal?: AbortSignal): Promise<OllamaModel[]> {
  const list = await callOllama("", 5_000, signal, (client) => client.list());
  return (list?.models ?? []).map((m) => ({
    name: m.name,
    size: m.size,
    modified_at: String(m.modified_at),
    kind: /embed|bert|bge-|minilm/i.test(`${m.name} ${m.details?.family ?? ""}`) ? "embedding" : "chat",
  }));
}

export function isInstalled(models: OllamaModel[], name: string): boolean {
  return models.some((m) => sameModel(m.name, name));
}
