export type CrawlStatus = "queued" | "crawling" | "paused" | "completed" | "failed" | "canceled";

export const CRAWL_PAGE_STATUSES = ["pending", "fetching", "saved", "duplicate", "failed", "skipped"] as const;
export type CrawlPageStatus = (typeof CRAWL_PAGE_STATUSES)[number];

export const CRAWL_ACTION_NAMES = ["pause", "resume", "cancel"] as const;
export type CrawlAction = (typeof CRAWL_ACTION_NAMES)[number];

/** Allowed values and defaults of the crawl settings. */
export const CRAWL_LIMITS = {
  maxPages: { min: 1, max: 500, default: 50 },
  maxDepth: { min: 0, max: 10, default: 3 },
  delayMs: { min: 500, max: 60_000, default: 1_000 },
  timeoutMs: { min: 5_000, max: 60_000, default: 25_000 },
} as const;

/** Which actions a job accepts in each state. */
export const CRAWL_ACTIONS: Record<CrawlStatus, CrawlAction[]> = {
  queued: ["pause", "cancel"],
  crawling: ["pause", "cancel"],
  paused: ["resume", "cancel"],
  failed: ["resume", "cancel"],
  completed: [],
  canceled: [],
};

export interface CrawlJob {
  jobId: string;
  seedUrl: string;
  domain: string;
  status: CrawlStatus;
  /** Why the job failed or ended early. */
  message: string | null;
  maxPages: number;
  maxDepth: number;
  delayMs: number;
  timeoutMs: number;
  /** Pages requested so far. This is what maxPages limits. */
  visitedCount: number;
  /** Pages waiting, including retries. */
  queueCount: number;
  /** Pages that will still be requested if nothing new is found. */
  remainingCount: number;
  /** Share of the pages known so far; it can fall when new links are found. */
  progressPercent: number;
  pageCounts: Record<CrawlPageStatus, number>;
  currentUrl?: string;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface CrawlJobDetail extends CrawlJob {
  crawledPages: { id: number; title: string; url: string }[];
  errors: { url: string; error: string; code?: string }[];
}

export interface CrawlPageItem {
  id: number;
  url: string;
  title: string | null;
  depth: number;
  foundOn: string | null;
  status: CrawlPageStatus;
  attempts: number;
  /** Set while a temporary failure waits for its next try. */
  nextAttemptAt: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  httpStatus: number | null;
  noteId: number | null;
  finishedAt: string | null;
}
