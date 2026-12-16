import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { unprocessable } from "@/lib/api/errors";
import { MAX_ID, optionalBoolean, optionalInt, optionalModel, readJsonBody } from "@/lib/api/validation";
import { assertPublicUrl } from "@/lib/security/url-guard";
import { ScraperService } from "@/services/scraper.service";
import { SummaryService } from "@/services/summary.service";
import { NoteService } from "@/services/note.service";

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
  if (!scrapeResult.success || !scrapeResult.article) {
    throw unprocessable(scrapeResult.error || "Could not extract article content from webpage.");
  }

  const article = scrapeResult.article;
  const aiResult = await SummaryService.summarize(article.textContent, article.title, { model: requestedModel });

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

  return NextResponse.json({
    success: true,
    cached: false,
    note,
    isFallback: aiResult.isFallback,
    modelUsed: aiResult.modelUsed,
    message: aiResult.isFallback
      ? "Article saved with rule-based fallback summary (Ollama model unavailable)."
      : `Article scraped and summarized successfully using ${aiResult.modelUsed}.`,
  });
});
