import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { badRequest, publicMessage } from "@/lib/api/errors";
import { MAX_ID, optionalInt, optionalModel, readJsonBody } from "@/lib/api/validation";
import { logger } from "@/lib/logger";
import { ScraperService } from "@/services/scraper.service";
import { SummaryService } from "@/services/summary.service";
import { NoteService } from "@/services/note.service";

const MAX_URLS = 50;

export const POST = apiRoute({ access: "api", route: "/api/v1/batch-scrape" }, async ({ req, requestId }) => {
  const body = await readJsonBody(req, { maxBytes: 256 * 1024 });
  const model = optionalModel(body.model);
  const collectionId = optionalInt(body.collectionId, "collectionId", { min: 1, max: MAX_ID });

  if (!Array.isArray(body.urls) || body.urls.length === 0) {
    throw badRequest("An array of URL strings is required.");
  }
  const cleanUrls = Array.from(
    new Set(body.urls.map((u: unknown) => (typeof u === "string" ? u.trim() : "")).filter((u) => u.length > 0))
  );
  if (cleanUrls.length === 0) throw badRequest("No valid URLs provided.");
  if (cleanUrls.length > MAX_URLS) throw badRequest(`At most ${MAX_URLS} URLs can be processed per request.`);

  const results: unknown[] = [];
  const errors: { url: string; error: string }[] = [];

  // Process URLs in batches of 3 concurrently
  const batchSize = 3;
  for (let i = 0; i < cleanUrls.length; i += batchSize) {
    const chunk = cleanUrls.slice(i, i + batchSize);
    const chunkResults = await Promise.all(
      chunk.map(async (url) => {
        try {
          const existing = await NoteService.findByUrl(url);
          if (existing) return { success: true as const, note: existing };

          // Throws a 400 error for private/internal targets; reported per URL below.
          const scrapeResult = await ScraperService.processUrl(url);
          if (!scrapeResult.success || !scrapeResult.article) {
            return { success: false as const, url, error: scrapeResult.error || "Failed to extract article content." };
          }

          const article = scrapeResult.article;
          const aiResult = await SummaryService.summarize(article.textContent, article.title, { model });
          const note = await NoteService.upsertNote({
            url,
            title: article.title,
            content: article.textContent,
            summary: aiResult.summaryText,
            tldr: aiResult.structured.tldr,
            takeaways: aiResult.structured.takeaways,
            keywords: aiResult.structured.keywords,
            difficulty: aiResult.structured.difficulty,
            wordCount: article.wordCount,
            readingTime: article.readingTime,
            domainName: article.domainName,
            articleImage: article.articleImage,
            author: article.byline,
            collectionId,
            tagNames: aiResult.structured.keywords.slice(0, 5),
            extractedData: article.smartData,
          });
          return { success: true as const, note };
        } catch (err) {
          logger.warn("batch_scrape.url_failed", { requestId, error: err });
          return { success: false as const, url, error: publicMessage(err, "Extraction error.") };
        }
      })
    );

    for (const r of chunkResults) {
      if (r.success) results.push(r.note);
      else errors.push({ url: r.url, error: r.error });
    }
  }

  return NextResponse.json({
    success: true,
    totalRequested: cleanUrls.length,
    successfullyProcessed: results.length,
    failedCount: errors.length,
    results,
    errors,
  });
});
