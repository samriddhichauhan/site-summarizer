import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { MAX_ID, optionalInt, optionalModel, readJsonBody, requiredString } from "@/lib/api/validation";
import { assertPublicUrl } from "@/lib/security/url-guard";
import { CrawlerService } from "@/services/crawler.service";
import { CRAWL_LIMITS } from "@/types/crawl";

/** Most recent crawls, newest first. */
export const GET = apiRoute({ access: "api", route: "/api/v1/crawl" }, async ({ req }) => {
  const limit = optionalInt(new URL(req.url).searchParams.get("limit"), "limit", { min: 1, max: 100 }) ?? 20;
  return NextResponse.json({ success: true, jobs: await CrawlerService.listJobs(limit) });
});

export const POST = apiRoute({ access: "api", route: "/api/v1/crawl" }, async ({ req }) => {
  const body = await readJsonBody(req, { maxBytes: 16 * 1024 });
  let seedUrl = requiredString(body.url, "url", { max: 2048 });
  if (!/^https?:\/\//i.test(seedUrl)) seedUrl = `https://${seedUrl}`;
  const settings = {
    maxPages: optionalInt(body.maxPages, "maxPages", CRAWL_LIMITS.maxPages),
    maxDepth: optionalInt(body.maxDepth, "maxDepth", CRAWL_LIMITS.maxDepth),
    delayMs: optionalInt(body.delayMs, "delayMs", CRAWL_LIMITS.delayMs),
    timeoutMs: optionalInt(body.timeoutMs, "timeoutMs", CRAWL_LIMITS.timeoutMs),
    collectionId: optionalInt(body.collectionId, "collectionId", { min: 1, max: MAX_ID }),
    model: optionalModel(body.model),
  };
  const seed = await assertPublicUrl(seedUrl);

  const job = await CrawlerService.startCrawl(seed.href, settings);
  return NextResponse.json({
    success: true,
    message:
      job.status === "queued"
        ? `The crawl of ${job.domain} will start when another crawl finishes.`
        : `Started crawling ${job.domain}.`,
    job,
  });
});
