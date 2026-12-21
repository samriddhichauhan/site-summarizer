import { prisma } from "@/lib/prisma";
import type { ActivityItem, ActivityStatus, DashboardData, DashboardStats, RecentDataset } from "@/types/dashboard";

const ACTIVITY_ITEMS = 8;
const DATASET_ITEMS = 5;
const MAX_SOURCES = 5;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** A job saved as running that has not reported for this long was cut off, e.g. by a server restart. */
const STALE_MS = 15 * 60 * 1000;

function webUrl(raw: string | null | undefined): URL | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

const hostOf = (raw: string | null | undefined) => webUrl(raw)?.hostname.replace(/^www\./, "") ?? null;

const plural = (n: number, word: string) => `${n.toLocaleString("en")} ${word}${n === 1 ? "" : "s"}`;

function jobStatus(status: string, lastSeen: Date): ActivityStatus {
  if (status === "completed" || status === "success") return "completed";
  if (status === "failed") return "failed";
  if (status === "canceled" || status === "paused") return "interrupted";
  return Date.now() - lastSeen.getTime() > STALE_MS ? "interrupted" : "running";
}

function sourcesOf(dataJson: string): string[] {
  let rows: unknown;
  try {
    rows = JSON.parse(dataJson);
  } catch {
    return [];
  }
  if (!Array.isArray(rows)) return [];
  const hosts = new Set<string>();
  for (const row of rows) {
    const { sourceUrl, url } = (row ?? {}) as Record<string, unknown>;
    const host = [sourceUrl, url].map((v) => (typeof v === "string" ? hostOf(v) : null)).find(Boolean);
    if (host) hosts.add(host);
    if (hosts.size === MAX_SOURCES) break;
  }
  return [...hosts];
}

/** Numbers and lists for the dashboard home page. Everything is read from the database. */
export class DashboardService {
  static async getOverview(): Promise<DashboardData> {
    const [stats, activity, datasets] = await Promise.all([this.stats(), this.activity(), this.recentDatasets()]);
    return { stats, activity, datasets };
  }

  private static async stats(): Promise<DashboardStats> {
    const since = { gte: new Date(Date.now() - WEEK_MS) };
    const [
      savedArticles,
      unsavedPages,
      datasets,
      extractions,
      crawls,
      activeCrawls,
      activeWorkflows,
      totalWorkflows,
      monitoredSites,
      sitesChanged,
      sitesFailing,
      ...recent
    ] = await Promise.all([
      prisma.note.count(),
      // Pages that were scraped through the API or whose article was deleted
      prisma.scrapeRecord.findMany({
        where: { status: "success", noteId: null },
        distinct: ["url"],
        select: { url: true },
      }),
      prisma.datasetRecord.aggregate({ _count: true, _sum: { rowCount: true } }),
      prisma.extractionRecord.aggregate({ _count: true, _sum: { itemCount: true } }),
      prisma.crawlJobRecord.aggregate({ _count: true, _sum: { visitedCount: true } }),
      prisma.crawlJobRecord.count({ where: { status: { in: ["queued", "crawling"] } } }),
      prisma.workflowPipeline.count({ where: { isActive: true } }),
      prisma.workflowPipeline.count(),
      prisma.monitoredSite.count(),
      prisma.monitoredSite.count({ where: { status: "alert" } }),
      prisma.monitoredSite.count({ where: { lastError: { not: null } } }),
      prisma.scrapeRecord.count({ where: { createdAt: since } }),
      prisma.note.count({ where: { createdAt: since, scrapes: { none: {} } } }),
      prisma.crawlJobRecord.count({ where: { createdAt: since } }),
      prisma.extractionRecord.count({ where: { startedAt: since } }),
      prisma.workflowExecution.count({ where: { startedAt: since } }),
      prisma.siteSnapshot.count({ where: { snapshotAt: since } }),
    ]);

    const saved = await prisma.note.findMany({
      where: { url: { in: unsavedPages.map((p) => p.url) } },
      select: { url: true },
    });

    return {
      scrapedPages: savedArticles + unsavedPages.length - saved.length,
      savedArticles,
      datasets: datasets._count,
      datasetRows: datasets._sum.rowCount ?? 0,
      extractedRecords: extractions._sum.itemCount ?? 0,
      extractionRuns: extractions._count,
      crawls: crawls._count,
      crawledPages: crawls._sum.visitedCount ?? 0,
      activeCrawls,
      activeWorkflows,
      totalWorkflows,
      monitoredSites,
      sitesChanged,
      sitesFailing,
      activityLast7Days: recent.reduce((sum, n) => sum + n, 0),
    };
  }

  private static async activity(): Promise<ActivityItem[]> {
    const take = ACTIVITY_ITEMS;
    const [scrapes, notes, crawls, extractions, executions, snapshots] = await Promise.all([
      prisma.scrapeRecord.findMany({
        take,
        orderBy: { createdAt: "desc" },
        select: {
          id: true, url: true, title: true, status: true, errorMessage: true, wordCount: true, createdAt: true, noteId: true,
        },
      }),
      // Articles saved before scrapes were recorded
      prisma.note.findMany({
        take,
        where: { scrapes: { none: {} } },
        orderBy: { createdAt: "desc" },
        select: { id: true, url: true, title: true, wordCount: true, createdAt: true },
      }),
      prisma.crawlJobRecord.findMany({
        take,
        orderBy: { createdAt: "desc" },
        select: { id: true, seedUrl: true, domain: true, status: true, visitedCount: true, createdAt: true, updatedAt: true },
      }),
      prisma.extractionRecord.findMany({
        take,
        orderBy: { startedAt: "desc" },
        select: { id: true, sourceUrl: true, instruction: true, status: true, itemCount: true, errorMessage: true, startedAt: true },
      }),
      prisma.workflowExecution.findMany({
        take,
        orderBy: { startedAt: "desc" },
        select: {
          id: true, status: true, targetUrl: true, errorMessage: true, startedAt: true, pipeline: { select: { name: true } },
        },
      }),
      prisma.siteSnapshot.findMany({
        take,
        orderBy: { snapshotAt: "desc" },
        select: { id: true, hasChanges: true, error: true, diffSummary: true, snapshotAt: true, site: { select: { name: true, url: true } } },
      }),
    ]);

    const page = (raw: string | null) => ({ url: webUrl(raw)?.href ?? null, domain: hostOf(raw) });

    const items: ActivityItem[] = [
      ...scrapes.map((s): ActivityItem => ({
        id: `scrape-${s.id}`,
        kind: "scrape",
        title: s.title || s.url,
        ...page(s.url),
        status: s.status === "success" ? "completed" : "failed",
        detail: s.status === "success" ? plural(s.wordCount, "word") : s.errorMessage,
        at: s.createdAt.toISOString(),
        noteId: s.noteId,
      })),
      ...notes.map((n): ActivityItem => ({
        id: `note-${n.id}`,
        kind: "scrape",
        title: n.title || n.url,
        ...page(n.url),
        status: "completed",
        detail: plural(n.wordCount, "word"),
        at: n.createdAt.toISOString(),
        noteId: n.id,
      })),
      ...crawls.map((c): ActivityItem => ({
        id: `crawl-${c.id}`,
        kind: "crawl",
        title: `Crawl of ${c.domain}`,
        ...page(c.seedUrl),
        status: jobStatus(c.status, c.updatedAt),
        detail: `${plural(c.visitedCount, "page")} visited`,
        at: c.createdAt.toISOString(),
        noteId: null,
      })),
      ...extractions.map((e): ActivityItem => ({
        id: `extraction-${e.id}`,
        kind: "extraction",
        title: e.instruction,
        ...page(e.sourceUrl),
        status: e.status === "success" ? "completed" : e.status === "empty" ? "empty" : "failed",
        detail: e.status === "success" ? plural(e.itemCount, "record") : e.errorMessage,
        at: e.startedAt.toISOString(),
        noteId: null,
      })),
      ...executions.map((x): ActivityItem => ({
        id: `workflow-${x.id}`,
        kind: "workflow",
        title: x.pipeline.name,
        ...page(x.targetUrl),
        status: jobStatus(x.status, x.startedAt),
        detail: x.errorMessage,
        at: x.startedAt.toISOString(),
        noteId: null,
      })),
      ...snapshots.map((s): ActivityItem => ({
        id: `monitor-${s.id}`,
        kind: "monitor",
        title: s.site.name,
        ...page(s.site.url),
        status: s.error ? "failed" : s.hasChanges ? "changed" : "completed",
        detail: s.error ?? (s.hasChanges ? (s.diffSummary ?? "Content changed") : "No changes"),
        at: s.snapshotAt.toISOString(),
        noteId: null,
      })),
    ];
    return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, ACTIVITY_ITEMS);
  }

  private static async recentDatasets(): Promise<RecentDataset[]> {
    const records = await prisma.datasetRecord.findMany({
      take: DATASET_ITEMS,
      orderBy: { updatedAt: "desc" },
      select: { id: true, name: true, rowCount: true, dataJson: true, updatedAt: true },
    });
    return records.map(({ dataJson, updatedAt, ...d }) => ({
      ...d,
      sources: sourcesOf(dataJson),
      updatedAt: updatedAt.toISOString(),
    }));
  }
}
