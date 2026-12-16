import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { unprocessable } from "@/lib/api/errors";
import { optionalBoolean, optionalModel, optionalString, readJsonBody } from "@/lib/api/validation";
import { assertPublicUrl } from "@/lib/security/url-guard";
import { scrapeUrlAdvanced } from "@/lib/playwright";
import { SummaryService } from "@/services/summary.service";
import { NoteService } from "@/services/note.service";

export const POST = apiRoute({ access: "api", route: "/api/v1/scrape" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
  await assertPublicUrl(body.url);
  const url = (body.url as string).trim();
  const model = optionalModel(body.model);
  const useDynamicBrowser = optionalBoolean(body.useDynamicBrowser, "useDynamicBrowser") === true;
  const screenshot = optionalBoolean(body.screenshot, "screenshot") === true;
  const waitForSelector = optionalString(body.waitForSelector, "waitForSelector", { max: 200 });

  // Static scrape with optional Playwright rendering
  const scrapeResult = await scrapeUrlAdvanced(url, { useDynamicBrowser, screenshot, waitForSelector });
  if (!scrapeResult.success || !scrapeResult.article) {
    throw unprocessable(scrapeResult.error || "Failed to extract web page content.");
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
    extractedData: article.smartData,
  });

  return NextResponse.json({
    success: true,
    data: {
      id: note.id,
      url: note.url,
      title: note.title,
      tldr: note.tldr,
      summary: note.summary,
      markdown: note.content,
      wordCount: note.wordCount,
      readingTime: note.readingTime,
      difficulty: note.difficulty,
      domainName: note.domainName,
      screenshot: scrapeResult.screenshotBase64 ? `data:image/jpeg;base64,${scrapeResult.screenshotBase64}` : null,
      schema: article.smartData,
    },
  });
});
