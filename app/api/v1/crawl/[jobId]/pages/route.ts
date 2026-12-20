import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { optionalEnum, optionalInt } from "@/lib/api/validation";
import { crawlJobIdParam } from "@/lib/crawl/job-id";
import { CrawlerService } from "@/services/crawler.service";
import { CRAWL_PAGE_STATUSES } from "@/types/crawl";

/** Status of every page a crawl knows about. ?status= filters; ?limit= and ?offset= page through. */
export const GET = apiRoute<{ jobId: string }>(
  { access: "api", route: "/api/v1/crawl/[jobId]/pages" },
  async ({ req, params }) => {
    const query = new URL(req.url).searchParams;
    const result = await CrawlerService.listPages(crawlJobIdParam(params.jobId), {
      status: optionalEnum(query.get("status"), "status", CRAWL_PAGE_STATUSES),
      limit: optionalInt(query.get("limit"), "limit", { min: 1, max: 200 }) ?? 50,
      offset: optionalInt(query.get("offset"), "offset", { min: 0, max: 100_000 }) ?? 0,
    });
    return NextResponse.json({ success: true, ...result });
  }
);
