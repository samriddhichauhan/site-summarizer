import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { ApiError, badRequest } from "@/lib/api/errors";
import { optionalModel, optionalString, readJsonBody, requiredString } from "@/lib/api/validation";
import { extractStructuredData, type ExtractionOutcome } from "@/lib/extraction";
import { ScraperService } from "@/services/scraper.service";
import { ProvenanceService } from "@/services/provenance.service";
import { scrapeFailureError } from "@/services/ingest.service";
import type { ScrapeResult } from "@/types/scraper";

const FAILURE_STATUS: Record<string, number> = {
  ai_unavailable: 503,
  ai_model_missing: 503,
  ai_timeout: 504,
  ai_invalid_output: 502,
  ai_error: 502,
  no_content: 422,
};

function sourceOf(url: string | undefined, scrape: ScrapeResult | null) {
  return {
    url: url ?? null,
    finalUrl: scrape?.finalUrl ?? null,
    fetchMethod: scrape?.fetchMethod ?? null,
    fetchedAt: scrape?.fetchedAt ?? null,
    contentHash: scrape?.article?.contentHash ?? null,
    scrapeId: scrape?.scrapeId ?? null,
    providedContent: !url,
  };
}

function extractionMeta(outcome: ExtractionOutcome, extractionId: number | undefined) {
  return {
    id: extractionId ?? null,
    status: outcome.status,
    method: outcome.method,
    schemaType: outcome.schemaType,
    model: outcome.model,
    candidateCount: outcome.candidateCount,
    droppedCount: outcome.droppedCount,
    duplicatesRemoved: outcome.duplicatesRemoved,
  };
}

/**
 * Prompt-guided structured extraction. Records are read from the page's own
 * schema.org data or extracted by the AI model and checked against the page.
 * When neither works, the request fails with an explicit error; no sample or
 * placeholder records are ever returned.
 */
export const POST = apiRoute({ access: "api", route: "/api/v1/extract-structured" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 512 * 1024 });
  const prompt = requiredString(body.prompt, "prompt", { max: 2_000 });
  const model = optionalModel(body.model);
  const url = optionalString(body.url, "url", { max: 2048 });
  const providedContent = optionalString(body.content, "content", { max: 200_000 });

  if (!url && !providedContent?.trim()) throw badRequest("Provide a 'url' to extract from, or the page 'content'.");

  let scrape: ScrapeResult | null = null;
  let text = providedContent ?? "";
  let pageTitle = "Provided content";

  if (url) {
    scrape = await ScraperService.processUrl(url);
    if (!scrape.success || !scrape.article) throw scrapeFailureError(scrape);
    text = scrape.article.pageText || scrape.article.textContent;
    pageTitle = scrape.article.title;
  }

  const startedAt = new Date();
  const outcome = await extractStructuredData({
    text,
    instruction: prompt,
    model,
    baseUrl: scrape?.finalUrl ?? url,
    smartData: scrape?.article?.smartData,
  });
  const extractionId = await ProvenanceService.recordExtraction({
    scrapeRecordId: scrape?.scrapeId,
    sourceUrl: url ?? null,
    instruction: prompt,
    outcome,
    startedAt,
  });

  const source = sourceOf(url, scrape);
  if (outcome.status === "failed" || outcome.status === "unavailable") {
    throw new ApiError(
      FAILURE_STATUS[outcome.errorCode ?? "ai_error"] ?? 502,
      outcome.errorCode ?? "extraction_failed",
      `${outcome.errorMessage ?? "Extraction failed."} No data was extracted.`,
      { extraction: extractionMeta(outcome, extractionId), source }
    );
  }

  return NextResponse.json({
    success: true,
    prompt,
    title: pageTitle,
    itemsCount: outcome.items.length,
    data: outcome.items,
    status: outcome.status,
    message:
      outcome.status === "empty"
        ? "No matching items were found on the page."
        : `Extracted ${outcome.items.length} item(s).`,
    warnings: outcome.warnings,
    extraction: extractionMeta(outcome, extractionId),
    source,
  });
});
