import { prisma } from "@/lib/prisma";
import { logger } from "@/lib/logger";
import type { ExtractionOutcome } from "@/lib/extraction";
import type { ScrapeResult } from "@/types/scraper";

const MAX_RAW_TEXT = 200_000;

/**
 * Records every scrape attempt and extraction run, so each stored result can
 * be traced to the page, time, and method it came from, including failures.
 * Recording is best-effort: a database problem never turns a successful
 * scrape into a failed request.
 */
export class ProvenanceService {
  static async recordScrape(requestedUrl: string, result: ScrapeResult, durationMs: number): Promise<number | undefined> {
    try {
      const article = result.article;
      const record = await prisma.scrapeRecord.create({
        data: {
          url: requestedUrl.slice(0, 2048),
          finalUrl: result.finalUrl?.slice(0, 2048),
          status: result.success ? "success" : "failed",
          errorCode: result.success ? null : result.errorCode ?? "fetch_failed",
          errorMessage: result.success ? null : result.error ?? null,
          httpStatus: result.httpStatus,
          contentType: result.contentType?.slice(0, 100),
          fetchMethod: result.fetchMethod,
          title: article?.title?.slice(0, 500),
          rawText: (article?.pageText || article?.textContent)?.slice(0, MAX_RAW_TEXT),
          contentHash: article?.contentHash,
          wordCount: article?.wordCount ?? 0,
          durationMs: Math.max(0, Math.round(durationMs)),
          warningsJson: result.warnings?.length ? JSON.stringify(result.warnings) : null,
        },
        select: { id: true },
      });
      return record.id;
    } catch (err) {
      logger.error("provenance.scrape_record_failed", { error: err });
      return undefined;
    }
  }

  static async linkScrapeToNote(scrapeId: number | undefined, noteId: number): Promise<void> {
    if (!scrapeId) return;
    try {
      await prisma.scrapeRecord.update({ where: { id: scrapeId }, data: { noteId } });
    } catch (err) {
      logger.error("provenance.link_failed", { scrapeId, noteId, error: err });
    }
  }

  static async recordExtraction(input: {
    scrapeRecordId?: number;
    sourceUrl?: string | null;
    instruction: string;
    outcome: ExtractionOutcome;
    startedAt: Date;
  }): Promise<number | undefined> {
    const { outcome } = input;
    try {
      const record = await prisma.extractionRecord.create({
        data: {
          scrapeRecordId: input.scrapeRecordId ?? null,
          sourceUrl: input.sourceUrl?.slice(0, 2048) ?? null,
          instruction: input.instruction.slice(0, 2000),
          schemaType: outcome.schemaType,
          method: outcome.method,
          model: outcome.model,
          status: outcome.status,
          itemsJson: JSON.stringify(outcome.items),
          itemCount: outcome.items.length,
          duplicatesRemoved: outcome.duplicatesRemoved,
          droppedCount: outcome.droppedCount,
          errorCode: outcome.errorCode ?? null,
          errorMessage: outcome.errorMessage ?? null,
          warningsJson: outcome.warnings.length ? JSON.stringify(outcome.warnings) : null,
          startedAt: input.startedAt,
          completedAt: new Date(),
        },
        select: { id: true },
      });
      return record.id;
    } catch (err) {
      logger.error("provenance.extraction_record_failed", { error: err });
      return undefined;
    }
  }

  static async listExtractions(limit: number) {
    const rows = await prisma.extractionRecord.findMany({
      orderBy: { startedAt: "desc" },
      take: limit,
      include: { scrapeRecord: { select: { id: true, url: true, finalUrl: true, contentHash: true, createdAt: true } } },
    });
    return rows.map(ProvenanceService.toPublicExtraction);
  }

  static async getExtraction(id: number) {
    const row = await prisma.extractionRecord.findUnique({
      where: { id },
      include: { scrapeRecord: { select: { id: true, url: true, finalUrl: true, contentHash: true, createdAt: true } } },
    });
    return row ? ProvenanceService.toPublicExtraction(row) : null;
  }

  private static toPublicExtraction(row: Awaited<ReturnType<typeof prisma.extractionRecord.findFirst>> & object & {
    scrapeRecord?: { id: number; url: string; finalUrl: string | null; contentHash: string | null; createdAt: Date } | null;
  }) {
    const parse = (json: string | null) => {
      if (!json) return [];
      try {
        return JSON.parse(json);
      } catch {
        return [];
      }
    };
    return {
      id: row.id,
      status: row.status,
      method: row.method,
      schemaType: row.schemaType,
      model: row.model,
      instruction: row.instruction,
      itemCount: row.itemCount,
      duplicatesRemoved: row.duplicatesRemoved,
      droppedCount: row.droppedCount,
      errorCode: row.errorCode,
      errorMessage: row.errorMessage,
      warnings: parse(row.warningsJson),
      items: parse(row.itemsJson),
      startedAt: row.startedAt,
      completedAt: row.completedAt,
      source: {
        url: row.sourceUrl,
        finalUrl: row.scrapeRecord?.finalUrl ?? null,
        scrapeId: row.scrapeRecordId,
        contentHash: row.scrapeRecord?.contentHash ?? null,
        scrapedAt: row.scrapeRecord?.createdAt ?? null,
      },
    };
  }
}
