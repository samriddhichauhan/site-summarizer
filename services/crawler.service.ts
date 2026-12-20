import { randomBytes } from "node:crypto";
import type { CrawlJobRecord } from "@prisma/client";
import { badRequest, conflict, notFound } from "@/lib/api/errors";
import { CANCELED_MESSAGE, interrupt, schedule } from "@/lib/crawl/runner";
import { cleanUrl, urlKey } from "@/lib/crawl/urls";
import { prisma } from "@/lib/prisma";
import {
  CRAWL_ACTIONS,
  CRAWL_LIMITS,
  CRAWL_PAGE_STATUSES,
  type CrawlAction,
  type CrawlJob,
  type CrawlJobDetail,
  type CrawlPageItem,
  type CrawlPageStatus,
  type CrawlStatus,
} from "@/types/crawl";

const MAX_DETAIL_ITEMS = 500;
const PAST_TENSE: Record<CrawlAction, string> = { pause: "paused", resume: "resumed", cancel: "canceled" };

/** Page failures that get another chance when a failed crawl is resumed. */
const RETRYABLE_CODES = ["timeout", "fetch_failed", "http_error", "blocked", "interrupted", "save_failed"];

export interface CrawlSettings {
  maxPages?: number;
  maxDepth?: number;
  delayMs?: number;
  timeoutMs?: number;
  collectionId?: number;
  model?: string;
}

/** Creates crawl jobs, controls them and reports their state. lib/crawl/runner does the crawling. */
export class CrawlerService {
  /** `seedUrl` must already have passed assertPublicUrl. */
  static async startCrawl(seedUrl: string, settings: CrawlSettings = {}): Promise<CrawlJobDetail> {
    const seed = cleanUrl(seedUrl);
    if (settings.collectionId !== undefined) {
      const folder = await prisma.collection.findUnique({
        where: { id: settings.collectionId },
        select: { id: true },
      });
      if (!folder) throw badRequest("The folder for this crawl does not exist.");
    }
    const job = await prisma.crawlJobRecord.create({
      data: {
        jobId: `crawl_${Date.now()}_${randomBytes(4).toString("hex")}`,
        seedUrl: seed.href,
        domain: seed.hostname.replace(/^www\./, ""),
        status: "queued",
        maxPages: settings.maxPages ?? CRAWL_LIMITS.maxPages.default,
        maxDepth: settings.maxDepth ?? CRAWL_LIMITS.maxDepth.default,
        delayMs: settings.delayMs ?? CRAWL_LIMITS.delayMs.default,
        timeoutMs: settings.timeoutMs ?? CRAWL_LIMITS.timeoutMs.default,
        collectionId: settings.collectionId,
        model: settings.model,
        pages: { create: { url: seed.href, urlKey: urlKey(seed), depth: 0 } },
      },
    });
    await schedule();
    return this.getJob(job.jobId);
  }

  static async control(jobId: string, action: CrawlAction): Promise<CrawlJobDetail> {
    const job = await this.find(jobId);
    if (!CRAWL_ACTIONS[job.status as CrawlStatus]?.includes(action)) {
      throw conflict(`This crawl is ${job.status}, so it cannot be ${PAST_TENSE[action]}.`);
    }
    if (action === "resume") await this.resume(job);
    else await this.stop(job, action);
    return this.getJob(jobId);
  }

  private static async stop(job: CrawlJobRecord, action: "pause" | "cancel") {
    const from = (Object.keys(CRAWL_ACTIONS) as CrawlStatus[]).filter((s) => CRAWL_ACTIONS[s].includes(action));
    const { progressPercent } = await this.summarize(job);
    // The row changes first: from here on no runner may start another request.
    const { count } = await prisma.crawlJobRecord.updateMany({
      where: { id: job.id, status: { in: from } },
      data:
        action === "pause"
          ? { status: "paused" }
          : { status: "canceled", message: null, progressPercent, finishedAt: new Date() },
    });
    if (count === 0) throw conflict("This crawl has just finished.");
    interrupt(job.id);
    if (action === "cancel") {
      await prisma.crawlPage.updateMany({
        where: { jobId: job.id, status: { in: ["pending", "fetching"] } },
        data: {
          status: "skipped",
          errorCode: "canceled",
          errorMessage: CANCELED_MESSAGE,
          nextAttemptAt: null,
          finishedAt: new Date(),
        },
      });
    }
  }

  private static async resume(job: CrawlJobRecord) {
    if (job.status === "failed") {
      await prisma.crawlPage.updateMany({
        where: { jobId: job.id, status: "failed", errorCode: { in: RETRYABLE_CODES } },
        data: { status: "pending", attempts: 0, finishedAt: null },
      });
      const left = await prisma.crawlPage.count({
        where: { jobId: job.id, status: { in: ["pending", "fetching"] } },
      });
      if (left === 0) throw conflict("This crawl has no pages left to try. Start a new crawl instead.");
    }
    const { count } = await prisma.crawlJobRecord.updateMany({
      where: { id: job.id, status: { in: ["paused", "failed"] } },
      data: { status: "queued", message: null, finishedAt: null },
    });
    if (count === 0) throw conflict("This crawl was changed at the same time. Try again.");
    await schedule();
  }

  private static async find(jobId: string): Promise<CrawlJobRecord> {
    const job = await prisma.crawlJobRecord.findUnique({ where: { jobId } });
    if (!job) throw notFound("Crawl job not found.");
    return job;
  }

  static async listJobs(limit: number): Promise<CrawlJob[]> {
    const jobs = await prisma.crawlJobRecord.findMany({ orderBy: { id: "desc" }, take: limit });
    return Promise.all(jobs.map((job) => this.summarize(job)));
  }

  static async getJob(jobId: string): Promise<CrawlJobDetail> {
    const job = await this.find(jobId);
    const [summary, saved, failed] = await Promise.all([
      this.summarize(job),
      prisma.crawlPage.findMany({
        where: { jobId: job.id, noteId: { not: null } },
        orderBy: { id: "asc" },
        take: MAX_DETAIL_ITEMS,
        distinct: ["noteId"],
        select: { url: true, noteId: true, title: true },
      }),
      prisma.crawlPage.findMany({
        where: { jobId: job.id, status: "failed" },
        orderBy: { id: "asc" },
        take: MAX_DETAIL_ITEMS,
        select: { url: true, errorMessage: true, errorCode: true },
      }),
    ]);
    return {
      ...summary,
      crawledPages: saved.map((p) => ({ id: p.noteId!, title: p.title ?? p.url, url: p.url })),
      errors: failed.map((p) => ({
        url: p.url,
        error: p.errorMessage ?? "The page could not be read.",
        code: p.errorCode ?? undefined,
      })),
    };
  }

  static async listPages(
    jobId: string,
    { status, limit, offset }: { status?: CrawlPageStatus; limit: number; offset: number }
  ): Promise<{ total: number; pages: CrawlPageItem[] }> {
    const job = await this.find(jobId);
    const where = { jobId: job.id, status };
    const [total, pages] = await Promise.all([
      prisma.crawlPage.count({ where }),
      prisma.crawlPage.findMany({
        where,
        orderBy: [{ depth: "asc" }, { id: "asc" }],
        take: limit,
        skip: offset,
      }),
    ]);
    return {
      total,
      pages: pages.map((p) => ({
        id: p.id,
        url: p.url,
        title: p.title,
        depth: p.depth,
        foundOn: p.foundOn,
        status: p.status as CrawlPageStatus,
        attempts: p.attempts,
        nextAttemptAt: p.nextAttemptAt?.toISOString() ?? null,
        errorCode: p.errorCode,
        errorMessage: p.errorMessage,
        httpStatus: p.httpStatus,
        noteId: p.noteId,
        finishedAt: p.finishedAt?.toISOString() ?? null,
      })),
    };
  }

  private static async summarize(job: CrawlJobRecord): Promise<CrawlJob> {
    const [groups, requested, retries, current] = await Promise.all([
      prisma.crawlPage.groupBy({ by: ["status"], where: { jobId: job.id }, _count: { _all: true } }),
      prisma.crawlPage.count({ where: { jobId: job.id, attempts: { gt: 0 } } }),
      prisma.crawlPage.count({ where: { jobId: job.id, status: "pending", attempts: { gt: 0 } } }),
      prisma.crawlPage.findFirst({ where: { jobId: job.id, status: "fetching" }, select: { url: true } }),
    ]);
    const pageCounts = Object.fromEntries(CRAWL_PAGE_STATUSES.map((s) => [s, 0])) as Record<CrawlPageStatus, number>;
    for (const g of groups) pageCounts[g.status as CrawlPageStatus] = g._count._all;

    const status = job.status as CrawlStatus;
    const ended = status === "completed" || status === "canceled";
    const unfinished = retries + pageCounts.fetching;
    const fresh = Math.max(0, Math.min(pageCounts.pending - retries, job.maxPages - requested));
    const known = requested + fresh;
    let progressPercent = job.progressPercent;
    if (!ended) progressPercent = known === 0 ? 0 : Math.min(99, Math.floor(((requested - unfinished) / known) * 100));
    return {
      jobId: job.jobId,
      seedUrl: job.seedUrl,
      domain: job.domain,
      status,
      message: job.message,
      maxPages: job.maxPages,
      maxDepth: job.maxDepth,
      delayMs: job.delayMs,
      timeoutMs: job.timeoutMs,
      visitedCount: requested,
      queueCount: pageCounts.pending,
      remainingCount: ended ? 0 : unfinished + fresh,
      progressPercent,
      pageCounts,
      currentUrl: status === "crawling" ? current?.url : undefined,
      createdAt: job.createdAt.toISOString(),
      startedAt: job.startedAt?.toISOString() ?? null,
      finishedAt: job.finishedAt?.toISOString() ?? null,
    };
  }
}
