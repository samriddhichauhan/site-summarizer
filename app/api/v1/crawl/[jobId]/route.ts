import { NextResponse } from "next/server";
import { apiRoute } from "@/lib/api/handler";
import { badRequest, notFound } from "@/lib/api/errors";
import { CrawlerService } from "@/services/crawler.service";

const JOB_ID_PATTERN = /^crawl_\d{1,16}_[a-z0-9]{1,16}$/;

export const GET = apiRoute<{ jobId: string }>(
  { access: "api", route: "/api/v1/crawl/[jobId]" },
  async ({ params }) => {
    if (!params.jobId || !JOB_ID_PATTERN.test(params.jobId)) throw badRequest("A valid crawl job ID is required.");
    const job = await CrawlerService.getJobStatus(params.jobId);
    if (!job) throw notFound("Crawl job not found or expired.");
    return NextResponse.json({ success: true, job });
  }
);
