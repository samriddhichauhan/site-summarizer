import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// No real browser in tests: the browser fallback reports that it could not help.
vi.mock("@/lib/playwright", () => ({
  scrapeUrlAdvanced: vi.fn(async () => ({ success: false, error: "browser unavailable", fetchMethod: "static" })),
}));

import axios from "axios";
import { Ollama } from "ollama";
import * as crawlRoute from "@/app/api/v1/crawl/route";
import * as jobRoute from "@/app/api/v1/crawl/[jobId]/route";
import * as pagesRoute from "@/app/api/v1/crawl/[jobId]/pages/route";
import {
  crawlTiming,
  isRunning,
  MAX_ATTEMPTS,
  QUEUE_FACTOR,
  recoverInterruptedJobs,
  STOP_AFTER_FAILURES,
} from "@/lib/crawl/runner";
import { prisma } from "@/lib/prisma";
import { CrawlerService, type CrawlSettings } from "@/services/crawler.service";
import type { CrawlPageItem } from "@/types/crawl";
import { createKey, ctx, htmlResponse, makeRequest, ollamaDownError, resetAuthTables, resetContentTables } from "./helpers";

const SITE = "http://1.1.1.1";
type Reply = { status: number; headers: Record<string, string>; data: string };
type Handler = Reply | (() => Reply | Promise<Reply>);

let site: Record<string, Handler>;
let robots: Handler;
/** Page requests in order, without robots.txt. */
let requests: string[];
let requestTimes: number[];
let robotsRequests: number;
let userAgents: Set<string>;

/** A page with its own text, so that pages are not duplicates of each other. */
function page(name: string, links: string[] = [], extra = ""): Reply {
  const body = `This is the page called ${name}. `.repeat(8);
  return htmlResponse(
    `<html><head><title>${name}</title>${extra}</head><body><main><h1>${name}</h1><p>${body}</p>${links
      .map((l) => `<a href="${l}">${l}</a>`)
      .join(" ")}</main></body></html>`
  );
}
const status = (code: number, headers: Record<string, string> = {}): Reply => ({
  status: code,
  headers: { "content-type": "text/html", ...headers },
  data: "<html><body>error</body></html>",
});
const robotsTxt = (text: string): Reply => htmlResponse(text, 200, "text/plain");

/** A reply that never comes; only an abort ends the request. */
const never = () => new Promise<Reply>(() => undefined);

const realRetryMs = crawlTiming.retryMs;

beforeEach(async () => {
  await resetAuthTables();
  await prisma.crawlJobRecord.deleteMany();
  await resetContentTables();
  site = {};
  robots = status(404);
  requests = [];
  requestTimes = [];
  robotsRequests = 0;
  userAgents = new Set();
  crawlTiming.retryMs = [5, 5];
  vi.spyOn(axios, "get").mockImplementation((async (
    url: string,
    config: { signal: AbortSignal; headers: Record<string, string> }
  ) => {
    userAgents.add(config.headers["User-Agent"]);
    let handler: Handler;
    if (url.endsWith("/robots.txt")) {
      robotsRequests++;
      handler = robots;
    } else {
      requests.push(url.replace(SITE, ""));
      requestTimes.push(Date.now());
      handler = site[url.replace(SITE, "")] ?? status(404);
    }
    const aborted = new Promise<never>((_, reject) => {
      const fail = () => reject(Object.assign(new Error("canceled"), { code: "ERR_CANCELED" }));
      if (config.signal.aborted) fail();
      else config.signal.addEventListener("abort", fail, { once: true });
    });
    return Promise.race([typeof handler === "function" ? handler() : handler, aborted]);
  }) as never);
  vi.spyOn(Ollama.prototype, "chat").mockRejectedValue(ollamaDownError());
});

afterEach(async () => {
  for (const job of await prisma.crawlJobRecord.findMany({ where: { status: { in: ["queued", "crawling"] } } })) {
    await CrawlerService.control(job.jobId, "cancel").catch(() => undefined);
    await idle(job.jobId);
  }
  crawlTiming.retryMs = realRetryMs;
  vi.restoreAllMocks();
});

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function until(what: string, check: () => boolean | Promise<boolean>) {
  for (let i = 0; i < 1000; i++) {
    if (await check()) return;
    await wait(10);
  }
  throw new Error(`Timed out waiting until ${what}`);
}

const start = (settings: CrawlSettings = {}, path = "/") => CrawlerService.startCrawl(`${SITE}${path}`, { delayMs: 1, ...settings });
const rowOf = (jobId: string) => prisma.crawlJobRecord.findUniqueOrThrow({ where: { jobId } });

/** Waits until no runner works on the job any more. */
async function idle(jobId: string) {
  const { id } = await rowOf(jobId);
  await until("the runner stopped", () => !isRunning(id));
}
async function ended(jobId: string) {
  await until("the job ended", async () => ["completed", "failed", "canceled"].includes((await rowOf(jobId)).status));
  await idle(jobId);
  return CrawlerService.getJob(jobId);
}
async function pagesOf(jobId: string): Promise<Record<string, CrawlPageItem>> {
  const { pages } = await CrawlerService.listPages(jobId, { limit: 200, offset: 0 });
  return Object.fromEntries(pages.map((p) => [p.url.replace(SITE, ""), p]));
}

describe("limits", () => {
  it("never requests more pages than maxPages and says what was left out", async () => {
    site["/"] = page("home", ["/a", "/b", "/c", "/d"]);
    for (const n of ["a", "b", "c", "d"]) site[`/${n}`] = page(n);
    const { jobId } = await start({ maxPages: 3 });
    const job = await ended(jobId);
    expect(requests).toEqual(["/", "/a", "/b"]);
    expect(job).toMatchObject({ status: "completed", visitedCount: 3, progressPercent: 100, remainingCount: 0 });
    expect(job.message).toMatch(/limit of 3 pages. 2 more known pages were not read/);
    expect((await pagesOf(jobId))["/d"]).toMatchObject({ status: "skipped", errorCode: "page_limit" });
  });

  it("accepts a limit of one page", async () => {
    site["/"] = page("home", ["/a"]);
    await ended((await start({ maxPages: 1 })).jobId);
    expect(requests).toEqual(["/"]);
  });

  it("counts failing pages, so a site full of broken links cannot crawl on", async () => {
    site["/"] = page("home", Array.from({ length: 20 }, (_, i) => `/missing${i}`));
    const job = await ended((await start({ maxPages: 5 })).jobId);
    expect(requests).toHaveLength(5);
    expect(job.errors).toHaveLength(4);
    expect(job.errors[0].code).toBe("not_found");
  });

  it("follows links only up to maxDepth", async () => {
    site["/"] = page("home", ["/1"]);
    site["/1"] = page("one", ["/2"]);
    site["/2"] = page("two", ["/3"]);
    site["/3"] = page("three");
    const { jobId } = await start({ maxDepth: 2 });
    await ended(jobId);
    expect(requests).toEqual(["/", "/1", "/2"]);
    const pages = await pagesOf(jobId);
    expect(pages["/2"]).toMatchObject({ depth: 2, foundOn: `${SITE}/1` });
    expect(pages["/3"]).toBeUndefined();

    requests.length = 0;
    await ended((await start({ maxDepth: 0 })).jobId);
    expect(requests).toEqual(["/"]);
  });

  it("stops on a site that generates new links forever", async () => {
    let n = 0;
    const endless = () => page(`endless ${++n}`, Array.from({ length: 30 }, (_, i) => `/p${n}-${i}`));
    site = new Proxy({}, { get: () => endless });
    const { jobId } = await start({ maxPages: 6, maxDepth: 10 });
    await ended(jobId);
    expect(requests).toHaveLength(6);
    expect(Object.keys(await pagesOf(jobId)).length).toBeLessThanOrEqual(6 * QUEUE_FACTOR);
  });

  it("waits the delay between requests", async () => {
    site["/"] = page("home", ["/a", "/b"]);
    site["/a"] = page("a");
    site["/b"] = page("b");
    await ended((await start({ delayMs: 200 })).jobId);
    expect(requestTimes).toHaveLength(3);
    expect(requestTimes[1] - requestTimes[0]).toBeGreaterThanOrEqual(200);
    expect(requestTimes[2] - requestTimes[1]).toBeGreaterThanOrEqual(200);
  });

  it("gives up on a page that does not answer within the timeout", async () => {
    site["/"] = never;
    const { jobId } = await start({ timeoutMs: 30 });
    const job = await ended(jobId);
    expect(job.status).toBe("failed");
    expect((await pagesOf(jobId))["/"]).toMatchObject({ status: "failed", errorCode: "timeout", attempts: MAX_ATTEMPTS });
  });
});

describe("duplicate prevention", () => {
  it("requests a page once however its address is written", async () => {
    site["/"] = page("home", ["/a", "/a/", "/a#part", "/a?utm_source=x&gclid=1", "//1.1.1.1/a", "/#top", "/b?y=2&x=1", "/b?x=1&y=2"]);
    site["/a"] = page("a", ["/", "/a"]);
    site["/b?y=2&x=1"] = page("b");
    await ended((await start()).jobId);
    expect(requests).toEqual(["/", "/a", "/b?y=2&x=1"]);
  });

  it("does not request the target of a redirect again", async () => {
    site["/"] = page("home", ["/old", "/new"]);
    site["/old"] = status(301, { location: "/new" });
    site["/new"] = page("new");
    const { jobId } = await start();
    await ended(jobId);
    expect(requests).toEqual(["/", "/old", "/new"]);
    expect((await pagesOf(jobId))["/new"].status).toBe("duplicate");
  });

  it("saves the same text under two addresses once", async () => {
    site["/"] = page("home", ["/a", "/copy"]);
    site["/a"] = page("same");
    site["/copy"] = page("same");
    const { jobId } = await start();
    const job = await ended(jobId);
    expect(job.pageCounts).toMatchObject({ saved: 2, duplicate: 1 });
    expect(await prisma.note.count()).toBe(2);
  });

  it("skips files, other sites and links that repeat themselves", async () => {
    site["/"] = page("home", ["/report.pdf", "https://example.com/x", "mailto:a@b.c", "/x/y/x/y/x/y"]);
    const { jobId } = await start();
    await ended(jobId);
    expect(Object.keys(await pagesOf(jobId))).toEqual(["/"]);
  });
});

describe("cancel", () => {
  it("stops the open request, makes no more, and saves nothing afterwards", async () => {
    site["/"] = page("home", ["/slow", "/b"]);
    site["/slow"] = never;
    site["/b"] = page("b");
    const { jobId } = await start();
    await until("the slow page is requested", () => requests.includes("/slow"));
    const job = await CrawlerService.control(jobId, "cancel");
    expect(job).toMatchObject({ status: "canceled", remainingCount: 0 });
    await idle(jobId);
    await wait(150);
    expect(requests).toEqual(["/", "/slow"]);
    expect(await prisma.note.count()).toBe(1);
    const pages = await pagesOf(jobId);
    expect(pages["/slow"]).toMatchObject({ status: "skipped", errorCode: "canceled" });
    expect(pages["/b"]).toMatchObject({ status: "skipped", errorCode: "canceled" });
    await expect(CrawlerService.control(jobId, "resume")).rejects.toMatchObject({ status: 409 });
  });

  it("also stops while the AI summary is being written", async () => {
    site["/"] = page("home", ["/a"]);
    const chat = vi.spyOn(Ollama.prototype, "chat").mockImplementation(() => new Promise(() => undefined) as never);
    const { jobId } = await start();
    await until("the summary started", () => chat.mock.calls.length > 0);
    await CrawlerService.control(jobId, "cancel");
    await idle(jobId);
    expect(requests).toEqual(["/"]);
    expect(await prisma.note.count()).toBe(0);
  });

  it("stops a runner when another process canceled the job", async () => {
    site["/"] = page("home", ["/a", "/b"]);
    const { jobId } = await start({ delayMs: 300 });
    await until("the first page is saved", async () => (await pagesOf(jobId))["/"].status === "saved");
    await prisma.crawlJobRecord.update({ where: { jobId }, data: { status: "canceled" } });
    await idle(jobId);
    expect(requests).toEqual(["/"]);
  });
});

describe("pause and resume", () => {
  it("stops requests while paused and then finishes without repeating pages", async () => {
    let slow = true;
    site["/"] = page("home", ["/a", "/b"]);
    site["/a"] = () => (slow ? never() : page("a"));
    site["/b"] = page("b");
    const { jobId } = await start();
    await until("the slow page is requested", () => requests.includes("/a"));
    const paused = await CrawlerService.control(jobId, "pause");
    expect(paused.status).toBe("paused");
    await idle(jobId);
    await wait(150);
    expect(requests).toEqual(["/", "/a"]);
    // The stopped request is not held against the page.
    expect((await pagesOf(jobId))["/a"]).toMatchObject({ status: "pending", attempts: 0 });

    slow = false;
    await CrawlerService.control(jobId, "resume");
    const job = await ended(jobId);
    expect(job).toMatchObject({ status: "completed", visitedCount: 3 });
    expect(job.pageCounts.saved).toBe(3);
    expect(requests).toEqual(["/", "/a", "/a", "/b"]);
  });

  it("survives quick pause and resume clicks with one runner", async () => {
    site["/"] = page("home", ["/a", "/b", "/c"]);
    for (const n of ["a", "b", "c"]) site[`/${n}`] = page(n);
    const { jobId } = await start({ delayMs: 30 });
    for (let i = 0; i < 3; i++) {
      await CrawlerService.control(jobId, "pause");
      await CrawlerService.control(jobId, "resume");
    }
    const job = await ended(jobId);
    expect(job.status).toBe("completed");
    expect(job.pageCounts).toMatchObject({ saved: 4, fetching: 0, pending: 0 });
  });

  it("refuses actions that do not fit the state", async () => {
    site["/"] = page("home");
    const { jobId } = await start();
    await ended(jobId);
    for (const action of ["pause", "resume", "cancel"] as const) {
      await expect(CrawlerService.control(jobId, action)).rejects.toMatchObject({ status: 409 });
    }
  });
});

describe("recovery after a restart", () => {
  /** A job as a killed server leaves it: "crawling", with a page marked as being read. */
  async function interruptedJob(attempts = 1, jobStatus = "crawling") {
    return prisma.crawlJobRecord.create({
      data: {
        jobId: "crawl_1_dead",
        seedUrl: `${SITE}/`,
        domain: "1.1.1.1",
        status: jobStatus,
        runId: "old-server",
        delayMs: 1,
        pages: {
          create: [
            { url: `${SITE}/`, urlKey: "1.1.1.1/", depth: 0, status: "saved", attempts: 1 },
            { url: `${SITE}/a`, urlKey: "1.1.1.1/a", depth: 1, status: "fetching", attempts },
            { url: `${SITE}/b`, urlKey: "1.1.1.1/b", depth: 1 },
          ],
        },
      },
    });
  }

  beforeEach(() => {
    site["/a"] = page("a");
    site["/b"] = page("b");
  });

  it("continues where the crawl stopped, without reading finished pages again", async () => {
    const { jobId } = await interruptedJob();
    expect(await recoverInterruptedJobs()).toBe(1);
    const job = await ended(jobId);
    expect(job).toMatchObject({ status: "completed", visitedCount: 3 });
    expect(requests).toEqual(["/a", "/b"]);
  });

  it("does not start paused jobs, which can still be resumed", async () => {
    const { jobId } = await interruptedJob(1, "paused");
    expect(await recoverInterruptedJobs()).toBe(0);
    await wait(100);
    expect(requests).toEqual([]);
    await CrawlerService.control(jobId, "resume");
    expect((await ended(jobId)).status).toBe("completed");
    expect(requests).toEqual(["/a", "/b"]);
  });

  it("gives up on a page that was being read at every crash", async () => {
    const { jobId } = await interruptedJob(MAX_ATTEMPTS);
    await recoverInterruptedJobs();
    await ended(jobId);
    expect(requests).toEqual(["/b"]);
    expect((await pagesOf(jobId))["/a"]).toMatchObject({ status: "failed", errorCode: "interrupted" });
  });

  it("leaves jobs alone that this server is working on", async () => {
    site["/"] = never;
    const { jobId } = await start();
    await until("the page is requested", () => requests.length === 1);
    expect(await recoverInterruptedJobs()).toBe(0);
    expect((await rowOf(jobId)).status).toBe("crawling");
  });

  it("marks jobs of the old crawler, which have no page list, as failed", async () => {
    await prisma.crawlJobRecord.create({
      data: { jobId: "crawl_1_old", seedUrl: `${SITE}/`, domain: "1.1.1.1", status: "crawling" },
    });
    await recoverInterruptedJobs();
    expect(await rowOf("crawl_1_old")).toMatchObject({ status: "failed", message: expect.stringMatching(/interrupted/) });
  });
});

describe("retries and failures", () => {
  it("tries temporary failures again and counts the page once", async () => {
    let calls = 0;
    site["/"] = () => (++calls < 3 ? status(503) : page("home"));
    const { jobId } = await start();
    const job = await ended(jobId);
    expect(job).toMatchObject({ status: "completed", visitedCount: 1 });
    expect((await pagesOf(jobId))["/"]).toMatchObject({ status: "saved", attempts: 3, errorCode: null });
  });

  it("does not retry permanent failures and records why", async () => {
    site["/"] = page("home", ["/gone", "/private", "/data"]);
    site["/gone"] = status(410);
    site["/private"] = status(403);
    site["/data"] = htmlResponse("{}", 200, "application/json");
    const { jobId } = await start();
    const job = await ended(jobId);
    expect(requests).toHaveLength(4);
    expect(job.status).toBe("completed");
    expect(job.errors.map((e) => e.code)).toEqual(["not_found", "blocked", "unsupported_content"]);
    expect((await pagesOf(jobId))["/private"]).toMatchObject({ status: "failed", httpStatus: 403, attempts: 1 });
  });

  it("waits as long as Retry-After asks before any further request", async () => {
    let calls = 0;
    site["/"] = page("home", ["/a", "/b"]);
    site["/a"] = () => (++calls === 1 ? status(429, { "retry-after": "1" }) : page("a"));
    site["/b"] = page("b");
    await ended((await start()).jobId);
    expect(requestTimes[2] - requestTimes[1]).toBeGreaterThanOrEqual(950);
  });

  it("reports a crawl that saved nothing as failed, and can retry it", async () => {
    site["/"] = status(500);
    const { jobId } = await start();
    const job = await ended(jobId);
    expect(job.status).toBe("failed");
    expect(job.message).toMatch(/No pages could be saved.*HTTP 500/);
    site["/"] = page("home");
    await CrawlerService.control(jobId, "resume");
    expect((await ended(jobId)).status).toBe("completed");
  });

  it("stops when many pages in a row fail", async () => {
    site["/"] = page("home", Array.from({ length: 30 }, (_, i) => `/x${i}`));
    for (let i = 0; i < 30; i++) site[`/x${i}`] = status(403);
    const job = await ended((await start()).jobId);
    expect(job.status).toBe("failed");
    expect(requests).toHaveLength(1 + STOP_AFTER_FAILURES);
  });
});

describe("robots.txt and website restrictions", () => {
  it("skips disallowed pages without requesting them, and names itself", async () => {
    robots = robotsTxt("User-agent: *\nDisallow: /private\nAllow: /private/ok");
    site["/"] = page("home", ["/private/x", "/private/ok", "/a"]);
    site["/private/ok"] = page("ok");
    site["/a"] = page("a");
    const { jobId } = await start();
    await ended(jobId);
    expect(requests).toEqual(["/", "/private/ok", "/a"]);
    expect((await pagesOf(jobId))["/private/x"]).toMatchObject({ status: "skipped", errorCode: "robots_disallowed" });
    expect(robotsRequests).toBe(1);
    expect([...userAgents]).toEqual([expect.stringContaining("DataForgeBot")]);
  });

  it("does not follow a redirect to a disallowed page or another site", async () => {
    robots = robotsTxt("User-agent: *\nDisallow: /secret");
    site["/"] = page("home", ["/r1", "/r2"]);
    site["/r1"] = status(302, { location: "/secret" });
    site["/r2"] = status(302, { location: "http://8.8.8.8/" });
    const { jobId } = await start();
    await ended(jobId);
    expect(requests).toEqual(["/", "/r1", "/r2"]);
    const pages = await pagesOf(jobId);
    expect(pages["/r1"]).toMatchObject({ status: "skipped", errorCode: "robots_disallowed" });
    expect(pages["/r2"]).toMatchObject({ status: "skipped", errorCode: "offsite_redirect" });
  });

  it("requests no page when robots.txt cannot be read", async () => {
    robots = status(500);
    site["/"] = page("home");
    const job = await ended((await start()).jobId);
    expect(job.status).toBe("failed");
    expect(job.message).toMatch(/robots.txt could not be read/);
    expect(requests).toEqual([]);
  });

  it("uses a longer Crawl-delay instead of the chosen delay", async () => {
    robots = robotsTxt("User-agent: *\nCrawl-delay: 0.3");
    site["/"] = page("home", ["/a"]);
    site["/a"] = page("a");
    await ended((await start()).jobId);
    expect(requestTimes[1] - requestTimes[0]).toBeGreaterThanOrEqual(300);
  });

  it("respects nofollow on links and pages", async () => {
    site["/"] = htmlResponse(
      `<html><body><main><p>${"Some readable text here. ".repeat(10)}</p><a rel="nofollow" href="/x">x</a><a href="/a">a</a></main></body></html>`
    );
    site["/a"] = page("a", ["/y"], `<meta name="robots" content="noindex, nofollow">`);
    await ended((await start()).jobId);
    expect(requests).toEqual(["/", "/a"]);
  });
});

describe("address protection", () => {
  it("never requests a private address that a redirect points to", async () => {
    site["/"] = page("home", ["/r"]);
    site["/r"] = status(302, { location: "http://169.254.169.254/latest/meta-data/" });
    const { jobId } = await start();
    await ended(jobId);
    expect(requests).toEqual(["/", "/r"]);
    expect((await pagesOf(jobId))["/r"]).toMatchObject({ status: "failed", errorCode: "unsafe_url", attempts: 1 });
  });

  it("refuses a robots.txt that redirects to a private address", async () => {
    robots = status(302, { location: "http://127.0.0.1/" });
    const job = await ended((await start()).jobId);
    expect(job.status).toBe("failed");
    expect(requests).toEqual([]);
  });
});

describe("scheduling", () => {
  it("never runs two crawls of one site together", async () => {
    site["/"] = never;
    const first = await start();
    const second = await start();
    expect([first.status, second.status]).toEqual(["crawling", "queued"]);
    site["/"] = page("home");
    await CrawlerService.control(first.jobId, "cancel");
    expect((await ended(second.jobId)).status).toBe("completed");
  });
});

describe("crawl API", () => {
  const post = (path: string, body: unknown) => makeRequest(path, { method: "POST", session: true, body });

  it("starts, lists, pauses and cancels a crawl", async () => {
    site["/"] = never;
    const res = await crawlRoute.POST(post("/api/v1/crawl", { url: SITE, maxPages: 7, maxDepth: 1, delayMs: 500, timeoutMs: 5000 }), ctx());
    expect(res.status).toBe(200);
    const { job } = await res.json();
    expect(job).toMatchObject({ maxPages: 7, maxDepth: 1, delayMs: 500, timeoutMs: 5000, status: "crawling" });

    const list = await (await crawlRoute.GET(makeRequest("/api/v1/crawl", { session: true }), ctx())).json();
    expect(list.jobs.map((j: { jobId: string }) => j.jobId)).toEqual([job.jobId]);

    const path = `/api/v1/crawl/${job.jobId}`;
    const act = (action: string) => jobRoute.POST(post(path, { action }), ctx({ jobId: job.jobId }));
    expect((await (await act("pause")).json()).job.status).toBe("paused");
    expect((await act("pause")).status).toBe(409);
    expect((await act("explode")).status).toBe(400);
    expect((await (await act("cancel")).json()).job.status).toBe("canceled");

    const pages = await pagesRoute.GET(makeRequest(`${path}/pages?status=skipped`, { session: true }), ctx({ jobId: job.jobId }));
    expect(await pages.json()).toMatchObject({ success: true, total: 1, pages: [{ url: `${SITE}/`, errorCode: "canceled" }] });
  });

  it.each([
    { maxPages: 0 }, { maxPages: 501 }, { maxDepth: -1 }, { maxDepth: 11 }, { delayMs: 0 }, { timeoutMs: 100 }, { collectionId: 999999 },
  ])("refuses %o", async (settings) => {
    const res = await crawlRoute.POST(post("/api/v1/crawl", { url: SITE, ...settings }), ctx());
    expect(res.status).toBe(400);
    expect(await prisma.crawlJobRecord.count()).toBe(0);
  });

  it("does not let a read-only key control crawls", async () => {
    const { rawKey } = await createKey(["read"]);
    const res = await jobRoute.POST(
      makeRequest("/api/v1/crawl/crawl_1_abc", { method: "POST", apiKey: rawKey, body: { action: "cancel" } }),
      ctx({ jobId: "crawl_1_abc" })
    );
    expect(res.status).toBe(403);
  });
});
