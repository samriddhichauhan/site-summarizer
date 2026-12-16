import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { optionalModel, readJsonBody } from "@/lib/api/validation";
import { assertPublicUrl } from "@/lib/security/url-guard";
import { ScraperService } from "@/services/scraper.service";
import { IngestService, scrapeFailureError } from "@/services/ingest.service";
import { parseJsonArray } from "@/lib/utils";

export const POST = apiRoute({ access: "api", route: "/api/v1/extract" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
  await assertPublicUrl(body.url);
  const url = (body.url as string).trim();
  const model = optionalModel(body.model);

  // 1. Fetch and parse the page (recorded as a ScrapeRecord)
  const scrapeResult = await ScraperService.processUrl(url);
  if (!scrapeResult.success || !scrapeResult.article) throw scrapeFailureError(scrapeResult);
  const { article } = scrapeResult;

  // 2. Summarize and save
  const { note, summary } = await IngestService.saveArticle({ url, scrape: scrapeResult, model });

  return NextResponse.json({
    success: true,
    data: {
      id: note.id,
      url: note.url,
      title: note.title,
      tldr: note.tldr,
      summary: note.summary,
      summaryMethod: summary.summaryMethod,
      summaryError: summary.aiError ?? null,
      markdown: note.content,
      takeaways: parseJsonArray(note.takeaways),
      keywords: parseJsonArray(note.keywords),
      wordCount: note.wordCount,
      readingTime: note.readingTime,
      difficulty: note.difficulty,
      domainName: note.domainName,
      schema: article.smartData ?? null,
      source: {
        url,
        finalUrl: scrapeResult.finalUrl ?? null,
        fetchMethod: scrapeResult.fetchMethod ?? null,
        fetchedAt: scrapeResult.fetchedAt ?? null,
        contentHash: article.contentHash ?? null,
        scrapeId: scrapeResult.scrapeId ?? null,
      },
      warnings: scrapeResult.warnings ?? [],
      createdAt: note.createdAt,
    },
  });
});
