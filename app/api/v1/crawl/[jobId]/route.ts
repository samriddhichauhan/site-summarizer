import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { badRequest } from "@/lib/api/errors";
import { optionalEnum, readJsonBody } from "@/lib/api/validation";
import { crawlJobIdParam } from "@/lib/crawl/job-id";
import { CrawlerService } from "@/services/crawler.service";
import { CRAWL_ACTION_NAMES } from "@/types/crawl";

export const GET = apiRoute<{ jobId: string }>(
  { access: "api", route: "/api/v1/crawl/[jobId]" },
  async ({ params }) => {
    const job = await CrawlerService.getJob(crawlJobIdParam(params.jobId));
    return NextResponse.json({ success: true, job });
  }
);

/** Pauses, resumes or cancels a crawl. 409 when its current state does not allow that. */
export const POST = apiRoute<{ jobId: string }>(
  { access: "api", route: "/api/v1/crawl/[jobId]" },
  async ({ req, params }) => {
    const jobId = crawlJobIdParam(params.jobId);
    const body = await readJsonBody(req, { maxBytes: 1024 });
    const action = optionalEnum(body.action, "action", CRAWL_ACTION_NAMES);
    if (!action) throw badRequest("'action' is required: pause, resume or cancel.");
    return NextResponse.json({ success: true, job: await CrawlerService.control(jobId, action) });
  }
);
