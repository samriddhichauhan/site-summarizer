import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { unprocessable } from "@/lib/api/errors";
import { optionalModel, readJsonBody } from "@/lib/api/validation";
import { assertPublicUrl } from "@/lib/security/url-guard";
import { ScraperService } from "@/services/scraper.service";
import { SummaryService } from "@/services/summary.service";
import { NoteService } from "@/services/note.service";
import { parseJsonArray } from "@/lib/utils";

export const POST = apiRoute({ access: "api", route: "/api/v1/extract" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
  await assertPublicUrl(body.url);
  const url = (body.url as string).trim();
  const model = optionalModel(body.model);

  // 1. Extract clean article data and DOM schema
  const scrapeResult = await ScraperService.processUrl(url);
  if (!scrapeResult.success || !scrapeResult.article) {
    throw unprocessable(scrapeResult.error || "Failed to scrape webpage.");
  }
  const { article } = scrapeResult;

  // 2. AI summary
  const aiResult = await SummaryService.summarize(
    article.textContent || article.content,
    article.title || "Untitled Article",
    { model }
  );

  // 3. Save
  const note = await NoteService.upsertNote({
    url,
    title: article.title || "Untitled Article",
    content: article.textContent || article.content,
    summary: aiResult.summaryText,
    tldr: aiResult.structured.tldr,
    takeaways: aiResult.structured.takeaways,
    keywords: aiResult.structured.keywords,
    difficulty: aiResult.structured.difficulty,
    wordCount: article.wordCount,
    readingTime: article.readingTime,
    domainName: article.domainName,
    author: article.byline,
    extractedData: article.smartData,
  });

  let structuredSchema = article.smartData;
  if (!structuredSchema && note.extractedData) {
    try {
      structuredSchema = JSON.parse(note.extractedData);
    } catch {
      structuredSchema = undefined;
    }
  }

  return NextResponse.json({
    success: true,
    data: {
      id: note.id,
      url: note.url,
      title: note.title,
      tldr: note.tldr,
      summary: note.summary,
      markdown: note.content,
      takeaways: parseJsonArray(note.takeaways),
      keywords: parseJsonArray(note.keywords),
      wordCount: note.wordCount,
      readingTime: note.readingTime,
      difficulty: note.difficulty,
      domainName: note.domainName,
      schema: structuredSchema,
      createdAt: note.createdAt,
    },
  });
});
