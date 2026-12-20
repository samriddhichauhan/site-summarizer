import { ApiError } from "@/lib/api/errors";
import { NoteService } from "@/services/note.service";
import { ProvenanceService } from "@/services/provenance.service";
import { SummaryService } from "@/services/summary.service";
import type { AISummarizeResult } from "@/types/ai";
import type { ScrapeResult } from "@/types/scraper";

type SavedNote = Awaited<ReturnType<typeof NoteService.upsertNote>>;
type ExistingNote = NonNullable<Awaited<ReturnType<typeof NoteService.findByUrl>>>;

/** API error for a scrape that did not produce content, carrying its trace id. */
export function scrapeFailureError(result: ScrapeResult): ApiError {
  const code = result.errorCode ?? "scrape_failed";
  const status = code === "timeout" ? 504 : 422;
  return new ApiError(status, code, result.error || "The page could not be scraped.", {
    scrapeId: result.scrapeId ?? null,
    httpStatus: result.httpStatus ?? null,
  });
}

/** User-facing description of how the summary was produced. */
export function summaryMessage(summary: AISummarizeResult): string {
  switch (summary.summaryMethod) {
    case "ai":
      return `Article scraped and summarized successfully using ${summary.modelUsed}.`;
    case "ai-unstructured":
      return `Article saved. The AI model (${summary.modelUsed}) did not return a structured summary, so only its text is shown.`;
    case "extractive":
      return `Article saved, but the AI model could not be used${summary.aiError ? `: ${summary.aiError.replace(/\.$/, "")}` : ""}. The summary shows sentences taken directly from the page.`;
    default:
      return "Article saved without a summary.";
  }
}

export interface IngestResult {
  note: SavedNote;
  summary: AISummarizeResult;
}

/**
 * Turns a successful scrape into a saved note: summarizes it, stores the
 * provenance (final URL, content hash, fetch time, summary method), and links
 * the ScrapeRecord to the note.
 */
export class IngestService {
  static async saveArticle(input: {
    /** URL the note is keyed by (as the user entered it). */
    url: string;
    scrape: ScrapeResult;
    model?: string;
    collectionId?: number;
    withTags?: boolean;
    /** Stops before anything is saved. */
    signal?: AbortSignal;
  }): Promise<IngestResult> {
    const { scrape } = input;
    if (!scrape.success || !scrape.article) throw scrapeFailureError(scrape);
    const article = scrape.article;

    const summary = await SummaryService.summarize(article.textContent, article.title, {
      model: input.model,
      signal: input.signal,
    });
    input.signal?.throwIfAborted();

    const note = await NoteService.upsertNote({
      url: input.url,
      title: article.title,
      content: article.textContent,
      summary: summary.summaryText,
      tldr: summary.structured.tldr || undefined,
      takeaways: summary.structured.takeaways,
      keywords: summary.structured.keywords,
      difficulty: summary.structured.difficulty,
      wordCount: article.wordCount,
      readingTime: article.readingTime,
      domainName: article.domainName,
      articleImage: article.articleImage,
      author: article.byline,
      collectionId: input.collectionId,
      tagNames: input.withTags ? summary.structured.keywords.slice(0, 5) : undefined,
      extractedData: article.smartData,
      finalUrl: scrape.finalUrl,
      contentHash: article.contentHash,
      scrapedAt: scrape.fetchedAt ? new Date(scrape.fetchedAt) : new Date(),
      summaryMethod: summary.summaryMethod,
    });

    await ProvenanceService.linkScrapeToNote(scrape.scrapeId, note.id);
    return { note, summary };
  }

  /**
   * Another saved note with exactly the same page text (e.g. the same article
   * under a URL with tracking parameters). The scrape is linked to it.
   */
  static async findContentDuplicate(url: string, scrape: ScrapeResult): Promise<ExistingNote | null> {
    const duplicate = await NoteService.findByContentHash(scrape.article?.contentHash, url);
    if (duplicate) await ProvenanceService.linkScrapeToNote(scrape.scrapeId, duplicate.id);
    return duplicate;
  }
}
