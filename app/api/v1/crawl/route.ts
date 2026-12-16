import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { MAX_ID, optionalInt, optionalModel, readJsonBody, requiredString } from "@/lib/api/validation";
import { assertPublicUrl } from "@/lib/security/url-guard";
import { CrawlerService } from "@/services/crawler.service";

export const POST = apiRoute({ access: "api", route: "/api/v1/crawl" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
  let seedUrl = requiredString(body.url, "url", { max: 2048 });
  if (!/^https?:\/\//i.test(seedUrl)) seedUrl = `https://${seedUrl}`;
  await assertPublicUrl(seedUrl);

  const maxPages = optionalInt(body.maxPages, "maxPages", { min: 1, max: 500 }) ?? 50;
  const collectionId = optionalInt(body.collectionId, "collectionId", { min: 1, max: MAX_ID });
  const model = optionalModel(body.model);

  const job = await CrawlerService.startCrawl(seedUrl, maxPages, collectionId, model);
  return NextResponse.json({
    success: true,
    message: `Started crawling ${job.domain} (limit: ${job.maxPages} pages).`,
    job,
  });
});
