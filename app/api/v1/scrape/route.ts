import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { optionalBoolean, optionalModel, optionalString, readJsonBody } from "@/lib/api/validation";
import { assertPublicUrl } from "@/lib/security/url-guard";
import { ScraperService } from "@/services/scraper.service";
import { IngestService, scrapeFailureError } from "@/services/ingest.service";

export const POST = apiRoute({ access: "api", route: "/api/v1/scrape" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
  await assertPublicUrl(body.url);
  const url = (body.url as string).trim();
  const model = optionalModel(body.model);
  const useDynamicBrowser = optionalBoolean(body.useDynamicBrowser, "useDynamicBrowser") === true;
  const screenshot = optionalBoolean(body.screenshot, "screenshot") === true;
  const waitForSelector = optionalString(body.waitForSelector, "waitForSelector", { max: 200 });

  // Static scrape with optional Playwright rendering
  const scrapeResult = await ScraperService.processUrlAdvanced(url, { useDynamicBrowser, screenshot, waitForSelector });
  if (!scrapeResult.success || !scrapeResult.article) throw scrapeFailureError(scrapeResult);

  const article = scrapeResult.article;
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
      wordCount: note.wordCount,
      readingTime: note.readingTime,
      difficulty: note.difficulty,
      domainName: note.domainName,
      screenshot: scrapeResult.screenshotBase64 ? `data:image/jpeg;base64,${scrapeResult.screenshotBase64}` : null,
      schema: article.smartData,
      source: {
        url,
        finalUrl: scrapeResult.finalUrl ?? null,
        fetchMethod: scrapeResult.fetchMethod ?? null,
        fetchedAt: scrapeResult.fetchedAt ?? null,
        contentHash: article.contentHash ?? null,
        scrapeId: scrapeResult.scrapeId ?? null,
      },
      warnings: scrapeResult.warnings ?? [],
    },
  });
});
