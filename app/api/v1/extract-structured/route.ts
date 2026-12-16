import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { badRequest, unprocessable } from "@/lib/api/errors";
import { optionalModel, optionalString, readJsonBody, requiredString } from "@/lib/api/validation";
import { ScraperService } from "@/services/scraper.service";
import { extractCustomSchemaWithAI } from "@/lib/ollama";

export const POST = apiRoute({ access: "api", route: "/api/v1/extract-structured" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 512 * 1024 });
  const prompt = requiredString(body.prompt, "prompt", { max: 2_000 });
  const model = optionalModel(body.model);
  const url = optionalString(body.url, "url", { max: 2048 });
  let textToAnalyze = optionalString(body.content, "content", { max: 200_000 }) || "";
  let pageTitle = "Web Extraction";

  if (url) {
    const scrapeResult = await ScraperService.processUrl(url);
    if (!scrapeResult.success || !scrapeResult.article) {
      throw unprocessable(scrapeResult.error || "Failed to extract web page content.");
    }
    textToAnalyze = scrapeResult.article.textContent || scrapeResult.article.content;
    pageTitle = scrapeResult.article.title;
  }

  if (!textToAnalyze.trim()) throw badRequest("No content provided to extract from.");

  const extractedData = await extractCustomSchemaWithAI(textToAnalyze, prompt, model);
  return NextResponse.json({
    success: true,
    prompt,
    title: pageTitle,
    itemsCount: Array.isArray(extractedData) ? extractedData.length : 1,
    data: extractedData,
  });
});
