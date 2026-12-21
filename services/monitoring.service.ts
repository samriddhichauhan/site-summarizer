import crypto from "crypto";
import type { Prisma } from "@prisma/client";
import { conflict, notFound, publicMessage, unprocessable } from "@/lib/api/errors";
import { logger } from "@/lib/logger";
import { diffText } from "@/lib/monitoring/diff";
import { prisma } from "@/lib/prisma";
import { assertPublicUrl } from "@/lib/security/url-guard";
import { ScraperService } from "@/services/scraper.service";
import type { MonitoredSite, SiteCheck } from "@/types/monitor";

const CHECKS_LISTED = 20;
const MAX_STORED_TEXT = 200_000;
const HOUR_MS = 3_600_000;

const checkFields = {
  id: true, snapshotAt: true, hasChanges: true, wordCount: true, error: true, diffSummary: true, addedJson: true, removedJson: true,
} satisfies Prisma.SiteSnapshotSelect;

type CheckRow = Prisma.SiteSnapshotGetPayload<{ select: typeof checkFields }>;

const toCheck = (s: CheckRow): SiteCheck => ({
  id: s.id,
  at: s.snapshotAt.toISOString(),
  result: s.error ? "failed" : s.hasChanges ? "changed" : "unchanged",
  wordCount: s.wordCount,
  error: s.error,
  summary: s.diffSummary,
  added: s.addedJson ? JSON.parse(s.addedJson) : [],
  removed: s.removedJson ? JSON.parse(s.removedJson) : [],
});

const siteInclude = {
  snapshots: { take: CHECKS_LISTED, orderBy: { id: "desc" as const }, select: checkFields },
} satisfies Prisma.MonitoredSiteInclude;

function toSite(s: Prisma.MonitoredSiteGetPayload<{ include: typeof siteInclude }>): MonitoredSite {
  const next = s.pausedAt ? null : s.lastCheckedAt ? new Date(s.lastCheckedAt.getTime() + s.frequencyHours * HOUR_MS) : new Date();
  return {
    id: s.id,
    url: s.url,
    name: s.name,
    frequencyHours: s.frequencyHours,
    paused: s.pausedAt !== null,
    unreviewedChange: s.status === "alert",
    lastError: s.lastError,
    changesCount: s.changesCount,
    lastCheckedAt: s.lastCheckedAt?.toISOString() ?? null,
    nextCheckAt: next?.toISOString() ?? null,
    createdAt: s.createdAt.toISOString(),
    checks: s.snapshots.map(toCheck),
  };
}

/** Sites being checked right now, so the timer and a click never check one twice at once. */
const store = globalThis as { __dataforgeMonitorChecks?: Set<number> };
const checking = (store.__dataforgeMonitorChecks ??= new Set());

export class MonitoringService {
  static computeContentHash(text: string): string {
    return crypto.createHash("md5").update(text.trim()).digest("hex");
  }

  static async addMonitoredSite(url: string, name?: string, frequencyHours: number = 24): Promise<MonitoredSite> {
    const cleanUrl = (await assertPublicUrl(url)).href;
    const siteName = name?.trim() || new URL(cleanUrl).hostname;
    const site = await prisma.monitoredSite.upsert({
      where: { url: cleanUrl },
      update: { name: siteName, frequencyHours, pausedAt: null },
      create: { url: cleanUrl, name: siteName, frequencyHours },
      include: siteInclude,
    });
    return toSite(site);
  }

  static async listMonitoredSites(): Promise<MonitoredSite[]> {
    const sites = await prisma.monitoredSite.findMany({ orderBy: { createdAt: "desc" }, include: siteInclude });
    return sites.map(toSite);
  }

  private static async getSite(id: number): Promise<MonitoredSite> {
    const site = await prisma.monitoredSite.findUnique({ where: { id }, include: siteInclude });
    if (!site) throw notFound("Monitored site not found.");
    return toSite(site);
  }

  /** Reads the page and compares it with the check before. A failed check is recorded, then thrown. */
  static async checkSiteChanges(siteId: number): Promise<{ site: MonitoredSite; snapshot: SiteCheck; hasChanges: boolean }> {
    const site = await prisma.monitoredSite.findUnique({ where: { id: siteId } });
    if (!site) throw notFound("Monitored site not found.");
    if (checking.has(siteId)) throw conflict("This page is being checked right now.");
    checking.add(siteId);
    try {
      let text: string;
      let wordCount: number;
      try {
        const scrape = await ScraperService.processUrl(site.url);
        if (!scrape.success || !scrape.article) throw unprocessable(scrape.error || "The page could not be read.");
        text = scrape.article.textContent;
        wordCount = scrape.article.wordCount;
      } catch (error) {
        const message = publicMessage(error, "The page could not be read.");
        await prisma.$transaction([
          prisma.siteSnapshot.create({ data: { siteId, contentHash: "", rawText: "", error: message } }),
          prisma.monitoredSite.update({ where: { id: siteId }, data: { lastCheckedAt: new Date(), lastError: message } }),
        ]);
        throw error;
      }

      const hash = this.computeContentHash(text);
      const hasChanges = site.lastHash !== null && site.lastHash !== hash;
      const previous = hasChanges
        ? await prisma.siteSnapshot.findFirst({ where: { siteId, error: null, rawText: { not: "" } }, orderBy: { id: "desc" } })
        : null;
      const diff = previous ? diffText(previous.rawText, text) : null;

      const [, snapshot] = await prisma.$transaction([
        // Only the latest text is needed for the next comparison.
        prisma.siteSnapshot.updateMany({ where: { siteId, rawText: { not: "" } }, data: { rawText: "" } }),
        prisma.siteSnapshot.create({
          data: {
            siteId,
            contentHash: hash,
            rawText: text.slice(0, MAX_STORED_TEXT),
            wordCount,
            hasChanges,
            diffSummary: hasChanges ? (diff?.summary ?? "The page text changed.") : null,
            addedJson: diff ? JSON.stringify(diff.added) : null,
            removedJson: diff ? JSON.stringify(diff.removed) : null,
          },
          select: checkFields,
        }),
        prisma.monitoredSite.update({
          where: { id: siteId },
          data: {
            lastCheckedAt: new Date(),
            lastHash: hash,
            lastError: null,
            // An alert stays until someone has looked at it.
            ...(hasChanges ? { status: "alert", changesCount: { increment: 1 } } : {}),
          },
        }),
      ]);
      return { site: await this.getSite(siteId), snapshot: toCheck(snapshot), hasChanges };
    } finally {
      checking.delete(siteId);
    }
  }

  static async control(id: number, action: "pause" | "resume" | "acknowledge"): Promise<MonitoredSite> {
    const data = action === "pause" ? { pausedAt: new Date() } : action === "resume" ? { pausedAt: null } : { status: "active" };
    const { count } = await prisma.monitoredSite.updateMany({ where: { id }, data });
    if (count === 0) throw notFound("Monitored site not found.");
    return this.getSite(id);
  }

  /** Checks every site whose interval has passed, one after the other. */
  static async checkDueSites(now = new Date()): Promise<number> {
    const sites = await prisma.monitoredSite.findMany({
      where: { pausedAt: null },
      select: { id: true, lastCheckedAt: true, frequencyHours: true },
    });
    const due = sites.filter((s) => !s.lastCheckedAt || s.lastCheckedAt.getTime() + s.frequencyHours * HOUR_MS <= now.getTime());
    for (const { id } of due) {
      try {
        await this.checkSiteChanges(id);
      } catch (error) {
        logger.info("monitor.check_failed", { siteId: id, reason: publicMessage(error) });
      }
    }
    return due.length;
  }

  static async deleteMonitoredSite(id: number) {
    const { count } = await prisma.monitoredSite.deleteMany({ where: { id } });
    if (count === 0) throw notFound("Monitored site not found.");
  }
}
