import { createHash } from "node:crypto";
import { embedTexts } from "@/lib/ai/client";
import { aiConfig } from "@/lib/ai/config";
import { AiCallError } from "@/lib/ai/errors";
import { isRelevant, queryTerms, rankPassages, splitIntoPassages, type RankedPassage } from "@/lib/ai/text-search";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";

export interface SearchableNote {
  id: number;
  title: string;
  content: string;
}

export interface FoundPassage extends RankedPassage {
  noteId: number;
  position: number;
  text: string;
}

const EMBED_BATCH = 8;

/** Change this when splitIntoPassages changes, so stored vectors are rebuilt. */
const SPLIT_VERSION = "1";

const hashOf = (note: SearchableNote) =>
  createHash("sha256").update(SPLIT_VERSION).update("\0").update(note.title).update("\0").update(note.content).digest("hex");

const toBytes = (vector: number[]) => new Uint8Array(new Float32Array(vector).buffer);

function toVector(bytes: Uint8Array): Float32Array {
  // Copy: the database driver's buffer may not be aligned to 4 bytes.
  return new Float32Array(new Uint8Array(bytes).buffer);
}

/** Text that is embedded and searched: the title gives a passage its topic. */
const searchText = (title: string, passage: string) => `${title}\n${passage}`;

export class RetrievalService {
  /** Index runs happen one at a time, so two requests never embed the same note. */
  private static queue: Promise<unknown> = Promise.resolve();

  private static holds = 0;
  private static resume: (() => void)[] = [];

  /**
   * Pauses indexing while the chat model is answering: on a normal computer,
   * running both at once makes answers several times slower. Call the returned
   * function to continue.
   */
  static holdIndexing(): () => void {
    this.holds++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      if (--this.holds === 0) this.resume.splice(0).forEach((go) => go());
    };
  }

  private static async staleNotes(notes: SearchableNote[], model: string): Promise<SearchableNote[]> {
    const indexed = await prisma.noteChunk.findMany({
      where: { position: 0, embeddingModel: model, noteId: { in: notes.map((n) => n.id) } },
      select: { noteId: true, contentHash: true },
    });
    const hashes = new Map(indexed.map((c) => [c.noteId, c.contentHash]));
    return notes.filter((n) => n.content.trim() && hashes.get(n.id) !== hashOf(n));
  }

  /** Embeds the notes whose text or embedding model changed since they were last indexed. */
  static async ensureIndexed(notes: SearchableNote[], onProgress?: (percent: number) => void): Promise<void> {
    const run = this.queue.then(async () => {
      const model = aiConfig.embedModel();
      const stale = await this.staleNotes(notes, model);
      const work = stale.map((note) => ({ note, passages: splitIntoPassages(note.content) }));
      // Short notes first, so most of the library is ready quickly.
      work.sort((a, b) => a.passages.length - b.passages.length);
      const total = work.reduce((n, w) => n + w.passages.length, 0);
      let done = 0;
      for (const { note, passages } of work) {
        const vectors: number[][] = [];
        for (let at = 0; at < passages.length; at += EMBED_BATCH) {
          const batch = passages.slice(at, at + EMBED_BATCH).map((p) => searchText(note.title, p));
          while (this.holds > 0) await new Promise<void>((go) => this.resume.push(go));
          onProgress?.(Math.round((done / total) * 100));
          vectors.push(...(await embedTexts(batch, { kind: "document" })).vectors);
          done += batch.length;
        }
        const contentHash = hashOf(note);
        await prisma.$transaction([
          prisma.noteChunk.deleteMany({ where: { noteId: note.id } }),
          prisma.noteChunk.createMany({
            data: vectors.map((vector, position) => ({
              noteId: note.id,
              position,
              embedding: toBytes(vector),
              embeddingModel: model,
              contentHash,
            })),
          }),
        ]);
      }
    });
    this.queue = run.catch(() => undefined);
    await run;
  }

  /**
   * Ranks every passage of the given notes against the question, best first.
   * Only these notes are searched. With `semantic` the notes must be indexed
   * first; notes without vectors are matched by shared words.
   */
  static async rank(
    question: string,
    notes: SearchableNote[],
    opts: { semantic: boolean; signal?: AbortSignal; timeoutMs?: number }
  ): Promise<FoundPassage[]> {
    const vectorsOf = new Map<number, Map<number, Float32Array>>();
    let queryVector: number[] | null = null;
    if (opts.semantic) {
      const { vectors, model } = await embedTexts([question], {
        kind: "query",
        signal: opts.signal,
        timeoutMs: opts.timeoutMs,
      });
      queryVector = vectors[0];
      const hashes = new Map(notes.map((n) => [n.id, hashOf(n)]));
      const chunks = await prisma.noteChunk.findMany({
        where: { embeddingModel: model, noteId: { in: notes.map((n) => n.id) } },
        select: { noteId: true, position: true, embedding: true, contentHash: true },
      });
      for (const c of chunks) {
        if (hashes.get(c.noteId) !== c.contentHash) continue;
        if (!vectorsOf.has(c.noteId)) vectorsOf.set(c.noteId, new Map());
        vectorsOf.get(c.noteId)!.set(c.position, toVector(c.embedding));
      }
    }

    const passages = notes.flatMap((note) =>
      splitIntoPassages(note.content).map((text, position) => ({ noteId: note.id, title: note.title, position, text }))
    );
    const ranked = rankPassages(
      question,
      passages.map((p) => searchText(p.title, p.text)),
      queryVector
        ? { query: queryVector, passages: passages.map((p) => vectorsOf.get(p.noteId)?.get(p.position) ?? null) }
        : undefined
    );
    return ranked.map((r) => ({
      ...r,
      noteId: passages[r.index].noteId,
      position: passages[r.index].position,
      text: passages[r.index].text,
    }));
  }

  /** Dashboard search: the notes related to the query, best match first. */
  static async searchNotes<T extends SearchableNote>(query: string, notes: T[]): Promise<T[]> {
    let ranked: FoundPassage[];
    try {
      ranked = await this.rank(query, notes, { semantic: true, timeoutMs: 10_000 });
      // Index in the background so typing is not blocked; until then unindexed notes match by keyword.
      void this.ensureIndexed(notes).catch((error) => logger.warn("retrieval.background_index_failed", { error }));
    } catch (error) {
      if (!(error instanceof AiCallError)) throw error;
      logger.warn("retrieval.semantic_search_unavailable", { code: error.code });
      ranked = await this.rank(query, notes, { semantic: false });
    }

    const byId = new Map(notes.map((n) => [n.id, n]));
    const found = new Set<T>();
    for (const p of ranked) if (isRelevant(p, aiConfig.minSimilarity())) found.add(byId.get(p.noteId)!);
    // A half-typed word ("sol" for "solar") has no meaning yet; match it as plain text.
    const needle = query.toLowerCase();
    if (queryTerms(query).length <= 1) {
      for (const n of notes) if (`${n.title}\n${n.content}`.toLowerCase().includes(needle)) found.add(n);
    }
    return Array.from(found);
  }
}
