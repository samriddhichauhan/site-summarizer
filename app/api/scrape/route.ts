import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { MAX_ID, optionalBoolean, optionalInt, optionalModel, readJsonBody } from "@/lib/api/validation";
import { assertPublicUrl } from "@/lib/security/url-guard";
import { ScraperService } from "@/services/scraper.service";
import { NoteService } from "@/services/note.service";
import { IngestService, scrapeFailureError, summaryMessage } from "@/services/ingest.service";

export const POST = apiRoute({ access: "session", route: "/api/scrape" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
  await assertPublicUrl(body.url);
  // Notes are keyed by the URL as entered, so keep that exact string after validation.
  const url = (body.url as string).trim();
  const requestedModel = optionalModel(body.model);
  const collectionId = optionalInt(body.collectionId, "collectionId", { min: 1, max: MAX_ID });
  const forceRescrape = optionalBoolean(body.forceRescrape, "forceRescrape") === true;

  // Return the saved note unless a fresh scrape was requested
  if (!forceRescrape) {
    const existing = await NoteService.findByUrl(url);
    if (existing) {
      return NextResponse.json({
        success: true,
        cached: true,
        note: existing,
        message: "Retrieved saved article from your knowledge base.",
      });
    }
  }

  const scrapeResult = await ScraperService.processUrl(url);
  if (!scrapeResult.success || !scrapeResult.article) throw scrapeFailureError(scrapeResult);

  // Same page content already saved under a different URL: reuse it instead of duplicating.
  if (!forceRescrape) {
    const duplicate = await IngestService.findContentDuplicate(url, scrapeResult);
    if (duplicate) {
      return NextResponse.json({
        success: true,
        cached: true,
        duplicate: true,
        duplicateOf: { id: duplicate.id, url: duplicate.url },
        scrapeId: scrapeResult.scrapeId ?? null,
        note: duplicate,
        message: `This page has the same content as an article you already saved (${duplicate.url}).`,
      });
    }
  }

  const { note, summary } = await IngestService.saveArticle({
    url,
    scrape: scrapeResult,
    model: requestedModel,
    collectionId,
    withTags: true,
  });

  return NextResponse.json({
    success: true,
    cached: false,
    note,
    isFallback: summary.isFallback,
    summaryMethod: summary.summaryMethod,
    modelUsed: summary.modelUsed,
    scrapeId: scrapeResult.scrapeId ?? null,
    warnings: scrapeResult.warnings ?? [],
    message: summaryMessage(summary),
  });
});
