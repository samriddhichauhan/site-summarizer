import { randomUUID } from "node:crypto";
import type { CrawlJobRecord, CrawlPage, Prisma } from "@prisma/client";
import { publicMessage } from "@/lib/api/errors";
import { logger } from "@/lib/logger";
import { prisma } from "@/lib/prisma";
import { RedirectRefusedError } from "@/lib/security/safe-http";
import { UrlSafetyError } from "@/lib/security/url-guard";
import { IngestService } from "@/services/ingest.service";
import { ScraperService } from "@/services/scraper.service";
import type { ScrapeResult } from "@/types/scraper";
import { CRAWLER_USER_AGENT, fetchRobots, isAllowed, type RobotsRules } from "./robots";
import { cleanUrl, isCrawlable, isSameSite, urlKey } from "./urls";

/**
 * Background crawling inside the server process.
 *
 * The database is the only source of truth: the job row says what should happen
 * and the CrawlPage rows are the queue. A runner re-reads the job before every
 * request and may only act while the job is "crawling" under its own runId.
 * Pausing or canceling changes the row first and then aborts the open request,
 * so it also works when another process did it, and a restart loses nothing.
 *
 * One job sends one page request at a time, which keeps the delay, the page
 * limit and the depth exact. Different sites are crawled side by side.
 */

const MAX_RUNNING_JOBS = 2;
export const MAX_ATTEMPTS = 3;
/** The site seems down or refuses us; asking for every remaining page would not help. */
export const STOP_AFTER_FAILURES = 8;
/** Addresses remembered per job, as a multiple of maxPages. */
export const QUEUE_FACTOR = 10;
const MAX_WAIT_MS = 5 * 60_000;
const POLL_MS = 1_000;
const ROBOTS_TTL_MS = 24 * 60 * 60_000;
export const CANCELED_MESSAGE = "Not read because the crawl was canceled.";

export const crawlTiming = {
  /** Wait before the second and the third try. */
  retryMs: [3_000, 15_000],
};

interface RunnerState {
  running: Map<number, { domain: string; abort: AbortController }>;
  filling: Promise<void>;
}

// On globalThis because Next.js bundles routes and instrumentation separately, so this module
// can be loaded more than once in one process.
const store = globalThis as { __dataforgeCrawler?: RunnerState };
const state = (store.__dataforgeCrawler ??= { running: new Map(), filling: Promise.resolve() });

/** Starts waiting jobs while there is room. Two jobs for one site never run together. */
export function schedule(): Promise<void> {
  state.filling = state.filling.then(fill).catch((error) => logger.error("crawler.schedule_failed", { error }));
  return state.filling;
}

async function fill() {
  while (state.running.size < MAX_RUNNING_JOBS) {
    const waiting = await prisma.crawlJobRecord.findMany({
      where: { status: "queued", id: { notIn: [...state.running.keys()] } },
      orderBy: { id: "asc" },
      select: { id: true, domain: true, startedAt: true },
    });
    const busy = new Set([...state.running.values()].map((r) => r.domain));
    const job = waiting.find((j) => !busy.has(j.domain));
    if (!job) return;

    const runId = randomUUID();
    const claimed = await prisma.crawlJobRecord.updateMany({
      where: { id: job.id, status: "queued" },
      data: { status: "crawling", runId, message: null, startedAt: job.startedAt ?? new Date() },
    });
    if (claimed.count === 0) continue;

    const abort = new AbortController();
    state.running.set(job.id, { domain: job.domain, abort });
    void new CrawlRun(job.id, runId, abort.signal).run().finally(() => {
      state.running.delete(job.id);
      void schedule();
    });
  }
}

/** Aborts the job's open request in this process. The job row must already say why. */
export function interrupt(jobId: number) {
  state.running.get(jobId)?.abort.abort(new Error("The crawl was paused or canceled."));
}

/** True while a runner in this process still works on the job. */
export const isRunning = (jobId: number) => state.running.has(jobId);

/**
 * Continues jobs that a server stop cut off. Called once at startup. Taking a job
 * over gives it a new runId, so a runner elsewhere that still had it stops.
 */
export async function recoverInterruptedJobs(): Promise<number> {
  const mine = [...state.running.keys()];
  // Jobs of earlier versions have no page list to continue from.
  await prisma.crawlJobRecord.updateMany({
    where: { status: { in: ["idle", "crawling", "queued"] }, id: { notIn: mine }, pages: { none: {} } },
    data: { status: "failed", message: "This crawl was interrupted and cannot be continued.", finishedAt: new Date() },
  });
  const { count } = await prisma.crawlJobRecord.updateMany({
    where: { status: "crawling", id: { notIn: mine } },
    data: { status: "queued", runId: null },
  });
  if (count > 0) logger.info("crawler.recovered", { jobs: count });
  await schedule();
  return count;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}

const later = (ms: number) => new Date(Date.now() + Math.min(ms, MAX_WAIT_MS));

/** An address that is refused for safety stays refused; a failed name lookup may work later. */
const isRefused = (error: unknown) => error instanceof UrlSafetyError;

class CrawlRun {
  private readonly robots = new Map<string, { rules: RobotsRules; at: number }>();
  private robotsFailures = 0;
  private failuresInARow = 0;

  constructor(
    private readonly id: number,
    private readonly runId: string,
    private readonly signal: AbortSignal
  ) {}

  async run(): Promise<void> {
    try {
      // A server stop can leave a page marked as being read. Its attempt stays counted,
      // so a page that crashes the server is not tried forever.
      await this.releasePages();
      for (;;) {
        const job = await this.owned();
        if (!job || !(await this.step(job))) return;
      }
    } catch (error) {
      logger.error("crawler.run_failed", { jobId: this.id, error });
      await this.releasePages().catch(() => undefined);
      await this.fail("The crawl stopped because of an internal error. You can resume it.").catch(() => undefined);
    }
  }

  /** The job, or null once this runner may no longer act on it. */
  private async owned(): Promise<CrawlJobRecord | null> {
    const job = await prisma.crawlJobRecord.findUnique({ where: { id: this.id } });
    return job && job.status === "crawling" && job.runId === this.runId && !this.signal.aborted ? job : null;
  }

  private async updateJob(data: Prisma.CrawlJobRecordUpdateManyMutationInput): Promise<boolean> {
    const { count } = await prisma.crawlJobRecord.updateMany({
      where: { id: this.id, runId: this.runId, status: "crawling" },
      data,
    });
    return count > 0;
  }

  private fail(message: string) {
    return this.updateJob({ status: "failed", message, finishedAt: new Date() });
  }

  private async releasePages() {
    await prisma.crawlPage.updateMany({ where: { jobId: this.id, status: "fetching" }, data: { status: "pending" } });
  }

  private countRequested() {
    return prisma.crawlPage.count({ where: { jobId: this.id, attempts: { gt: 0 } } });
  }

  /** Reads at most one page. Returns false when the job has ended. */
  private async step(job: CrawlJobRecord): Promise<boolean> {
    const wait = (job.nextRequestAt?.getTime() ?? 0) - Date.now();
    if (wait > 0) {
      await sleep(Math.min(wait, POLL_MS), this.signal);
      return true;
    }

    const page = await this.nextPage(job);
    if (page === "wait") {
      await sleep(POLL_MS / 4, this.signal);
      return true;
    }
    if (!page) {
      await this.finish(job);
      return false;
    }

    const url = new URL(page.url);
    const robots = this.robots.get(url.origin);
    if (!robots || Date.now() - robots.at > ROBOTS_TTL_MS) return this.loadRobots(job, url.origin);
    if (!isAllowed(robots.rules, url)) {
      await this.settle(page, {
        status: "skipped",
        errorCode: "robots_disallowed",
        errorMessage: "The website's robots.txt does not allow this page to be crawled.",
      });
      return true;
    }

    const claimed = await prisma.crawlPage.updateMany({
      where: { id: page.id, status: "pending" },
      data: { status: "fetching", attempts: { increment: 1 }, nextAttemptAt: null },
    });
    if (claimed.count === 0) return true;
    // Asked again after claiming: a job stopped in between must not send the request.
    if (!(await this.owned())) {
      await this.giveBack(page);
      return false;
    }

    const delay = Math.max(job.delayMs, robots.rules.crawlDelayMs);
    try {
      const retryAfterMs = await this.process(job, page);
      await this.updateJob({
        nextRequestAt: later(Math.max(delay, retryAfterMs)),
        visitedCount: await this.countRequested(),
      });
    } catch (error) {
      if (!this.signal.aborted) throw error;
      await this.giveBack(page);
      // Keeps the pause between requests even if the job is resumed at once.
      await prisma.crawlJobRecord.updateMany({ where: { id: this.id }, data: { nextRequestAt: later(delay) } });
      return false;
    }
    if (this.failuresInARow >= STOP_AFTER_FAILURES) {
      await this.fail(
        `Stopped because ${STOP_AFTER_FAILURES} pages in a row could not be read. The website may be down or refusing automated access. You can resume later.`
      );
      return false;
    }
    return true;
  }

  /** Nearest to the start page first. Only pages never requested before count against maxPages. */
  private async nextPage(job: CrawlJobRecord): Promise<CrawlPage | "wait" | null> {
    const candidates: Prisma.CrawlPageWhereInput = {
      jobId: this.id,
      status: "pending",
      ...((await this.countRequested()) >= job.maxPages ? { attempts: { gt: 0 } } : {}),
    };
    const ready = await prisma.crawlPage.findFirst({
      where: { ...candidates, OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lte: new Date() } }] },
      orderBy: [{ depth: "asc" }, { id: "asc" }],
    });
    if (ready && ready.attempts >= MAX_ATTEMPTS) {
      await this.settle(ready, {
        status: "failed",
        errorCode: "interrupted",
        errorMessage: "The server stopped each time while reading this page.",
      });
      return this.nextPage(job);
    }
    if (ready) return ready;
    return (await prisma.crawlPage.count({ where: candidates })) > 0 ? "wait" : null;
  }

  private async readRobots(job: CrawlJobRecord, origin: string): Promise<RobotsRules> {
    const rules = await fetchRobots(origin, { timeoutMs: job.timeoutMs, signal: this.signal });
    this.robots.set(origin, { rules, at: Date.now() });
    return rules;
  }

  private async loadRobots(job: CrawlJobRecord, origin: string): Promise<boolean> {
    try {
      const rules = await this.readRobots(job, origin);
      this.robotsFailures = 0;
      await this.updateJob({ nextRequestAt: later(Math.max(job.delayMs, rules.crawlDelayMs)) });
      return true;
    } catch (error) {
      if (this.signal.aborted) return false;
      logger.warn("crawler.robots_failed", { jobId: this.id, error });
      if (isRefused(error) || ++this.robotsFailures >= MAX_ATTEMPTS) {
        const reason = publicMessage(error, "The website returned an error.");
        await this.fail(
          `The website's robots.txt could not be read, so it is not known which pages may be crawled. ${reason}`
        );
        return false;
      }
      const wait = crawlTiming.retryMs[this.robotsFailures - 1];
      await this.updateJob({ nextRequestAt: later(Math.max(job.delayMs, wait)) });
      return true;
    }
  }

  /** A redirect must stay on the site and be allowed by robots.txt, like a link. */
  private async checkRedirect(job: CrawlJobRecord, url: URL) {
    if (!isSameSite(url, job.seedUrl)) {
      throw new RedirectRefusedError("offsite_redirect", `The page redirects to another website (${url.host}).`);
    }
    const rules = this.robots.get(url.origin)?.rules ?? (await this.readRobots(job, url.origin));
    if (!isAllowed(rules, url)) {
      throw new RedirectRefusedError(
        "robots_disallowed",
        "The page redirects to an address that the website's robots.txt does not allow."
      );
    }
  }

  /** Requests and saves one page. Returns how long the website asked us to wait. Rejects when aborted. */
  private async process(job: CrawlJobRecord, page: CrawlPage): Promise<number> {
    let result: ScrapeResult;
    try {
      result = await ScraperService.processUrl(page.url, {
        timeoutMs: job.timeoutMs,
        signal: this.signal,
        customHeaders: { "User-Agent": CRAWLER_USER_AGENT },
        browserFallback: "no-text",
        collectLinks: true,
        beforeRedirect: (url) => this.checkRedirect(job, url),
      });
    } catch (error) {
      this.signal.throwIfAborted();
      if (error instanceof RedirectRefusedError) {
        await this.settle(page, { status: "skipped", errorCode: error.code, errorMessage: error.message });
        return 0;
      }
      const refused = isRefused(error);
      if (!refused) logger.warn("crawler.page_failed", { jobId: this.id, error });
      await this.failed(page, {
        errorCode: error instanceof UrlSafetyError ? error.code : "fetch_failed",
        errorMessage: publicMessage(error, "The page could not be fetched."),
        temporary: !refused,
      });
      return 0;
    }
    this.signal.throwIfAborted();

    const finalUrl = cleanUrl(result.finalUrl ?? page.url);
    if (!isSameSite(finalUrl, job.seedUrl)) {
      await this.settle(page, {
        status: "skipped",
        errorCode: "offsite_redirect",
        errorMessage: `The page leads to another website (${finalUrl.host}).`,
      });
      return 0;
    }
    if (result.pageLinks) await this.addLinks(job, page, result.pageLinks);

    if (!result.success || !result.article) {
      await this.failed(page, {
        errorCode: result.errorCode ?? "fetch_failed",
        errorMessage: result.error ?? "The page could not be read.",
        httpStatus: result.httpStatus,
        temporary: result.temporary ?? false,
        retryAfterMs: result.retryAfterMs,
      });
      return result.retryAfterMs ?? 0;
    }
    this.failuresInARow = 0;

    const duplicate = await IngestService.findContentDuplicate(page.url, result);
    this.signal.throwIfAborted();
    const note = duplicate ?? (await this.save(job, page, result));
    if (!note) return 0;

    const outcome = { title: note.title, noteId: note.id, httpStatus: result.httpStatus ?? null };
    await this.settle(page, {
      ...outcome,
      status: duplicate ? "duplicate" : "saved",
      errorCode: null,
      errorMessage: duplicate ? "An article with the same text is already saved." : null,
    });
    await this.markRedirectTarget(page, finalUrl, outcome);
    return 0;
  }

  private async save(job: CrawlJobRecord, page: CrawlPage, scrape: ScrapeResult) {
    // The folder may have been deleted since the crawl started.
    const folder = job.collectionId
      ? await prisma.collection.findUnique({ where: { id: job.collectionId }, select: { id: true } })
      : null;
    try {
      const { note } = await IngestService.saveArticle({
        url: page.url,
        scrape,
        model: job.model ?? undefined,
        collectionId: folder?.id,
        withTags: true,
        signal: this.signal,
      });
      return note;
    } catch (error) {
      this.signal.throwIfAborted();
      logger.error("crawler.save_failed", { jobId: this.id, error });
      await this.settle(page, {
        status: "failed",
        errorCode: "save_failed",
        errorMessage: "The page was read but could not be saved.",
      });
      return null;
    }
  }

  /** After a redirect, the page it led to has been read as well and is not requested again. */
  private async markRedirectTarget(
    page: CrawlPage,
    finalUrl: URL,
    outcome: { title: string; noteId: number; httpStatus: number | null }
  ) {
    const key = urlKey(finalUrl);
    if (key === page.urlKey) return;
    const data = {
      ...outcome,
      status: "duplicate",
      errorMessage: "Already read through a redirect from another page.",
      finishedAt: new Date(),
    };
    const known = await prisma.crawlPage.findUnique({ where: { jobId_urlKey: { jobId: this.id, urlKey: key } } });
    if (known) {
      await prisma.crawlPage.updateMany({ where: { id: known.id, status: "pending", attempts: 0 }, data });
    } else {
      await prisma.crawlPage.create({
        data: { ...data, jobId: this.id, url: finalUrl.href, urlKey: key, depth: page.depth, foundOn: page.url },
      });
    }
  }

  private async addLinks(job: CrawlJobRecord, page: CrawlPage, links: string[]) {
    if (page.depth >= job.maxDepth) return;
    const found = new Map<string, string>();
    for (const link of links) {
      const url = cleanUrl(link);
      if (!isSameSite(url, job.seedUrl) || !isCrawlable(url)) continue;
      const key = urlKey(url);
      if (!found.has(key)) found.set(key, url.href);
    }
    const known = await prisma.crawlPage.findMany({ where: { jobId: this.id }, select: { urlKey: true } });
    for (const { urlKey: key } of known) found.delete(key);
    const room = Math.max(0, job.maxPages * QUEUE_FACTOR - known.length);
    const data = [...found]
      .slice(0, room)
      .map(([key, url]) => ({ jobId: this.id, url, urlKey: key, depth: page.depth + 1, foundOn: page.url }));
    if (data.length > 0) await prisma.crawlPage.createMany({ data });
  }

  private async failed(
    page: CrawlPage,
    failure: {
      errorCode: string;
      errorMessage: string;
      httpStatus?: number;
      temporary: boolean;
      retryAfterMs?: number;
    }
  ) {
    const { temporary, retryAfterMs = 0, ...error } = failure;
    const attempts = page.attempts + 1; // `page` was read before this attempt was counted
    if (temporary && attempts < MAX_ATTEMPTS) {
      await prisma.crawlPage.updateMany({
        where: { id: page.id, status: "fetching" },
        data: {
          ...error,
          status: "pending",
          nextAttemptAt: later(Math.max(crawlTiming.retryMs[attempts - 1], retryAfterMs)),
        },
      });
      return;
    }
    this.failuresInARow = temporary || error.errorCode === "blocked" ? this.failuresInARow + 1 : 0;
    await this.settle(page, { ...error, status: "failed" });
  }

  private async settle(page: CrawlPage, data: Prisma.CrawlPageUncheckedUpdateManyInput) {
    await prisma.crawlPage.updateMany({
      where: { id: page.id, status: { in: ["pending", "fetching"] } },
      data: { ...data, nextAttemptAt: null, finishedAt: new Date() },
    });
  }

  /** Undoes a claim whose request was stopped, so the page is read after a resume. */
  private async giveBack(page: CrawlPage) {
    const job = await prisma.crawlJobRecord.findUnique({ where: { id: this.id }, select: { status: true } });
    if (job?.status === "canceled") {
      await this.settle(page, { status: "skipped", errorCode: "canceled", errorMessage: CANCELED_MESSAGE });
      return;
    }
    await prisma.crawlPage.updateMany({
      where: { id: page.id, status: "fetching" },
      data: { status: "pending", attempts: page.attempts },
    });
  }

  private async finish(job: CrawlJobRecord) {
    const saved = await prisma.crawlPage.count({
      where: { jobId: this.id, status: { in: ["saved", "duplicate"] } },
    });
    const left = await prisma.crawlPage.count({ where: { jobId: this.id, status: "pending" } });
    const seed = await prisma.crawlPage.findFirst({ where: { jobId: this.id }, orderBy: { id: "asc" } });
    let message: string | null = null;
    if (saved === 0) message = `No pages could be saved. ${seed?.errorMessage ?? ""}`.trim();
    else if (left > 0) {
      message = `Reached the limit of ${job.maxPages} pages. ${left} more known ${left === 1 ? "page was" : "pages were"} not read.`;
    }
    const done = await this.updateJob({
      status: saved === 0 ? "failed" : "completed",
      message,
      finishedAt: new Date(),
      progressPercent: 100,
      visitedCount: await this.countRequested(),
    });
    if (!done) return;
    await prisma.crawlPage.updateMany({
      where: { jobId: this.id, status: "pending" },
      data: {
        status: "skipped",
        errorCode: "page_limit",
        errorMessage: "Not read because the page limit was reached.",
        finishedAt: new Date(),
      },
    });
  }
}
