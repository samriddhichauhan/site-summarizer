import { scrapeUrl } from "@/lib/scraper";
import { AdvancedScrapeOptions, scrapeUrlAdvanced } from "@/lib/playwright";
import { assertPublicUrl } from "@/lib/security/url-guard";
import { logger } from "@/lib/logger";
import { ScrapeOptions, ScrapeResult } from "@/types/scraper";
import { ProvenanceService } from "@/services/provenance.service";

// Failures where rendering the page in a browser can help.
const BROWSER_RETRY_CODES = new Set(["empty_content", "blocked", "parse_failed", "fetch_failed"]);

export class ScraperService {
  /**
   * Single entry point for fetching user-supplied URLs (scraper, crawler,
   * monitor, workflows). Throws a 400 UrlSafetyError for local, private or
   * otherwise unsafe targets before any request is made. Every attempt,
   * successful or not, is recorded as a ScrapeRecord (result.scrapeId).
   */
  static async processUrl(url: string, options: ScrapeOptions = {}): Promise<ScrapeResult> {
    const target = (await assertPublicUrl(url)).href;
    const started = Date.now();

    // Static scraping first (fast).
    const staticResult = await scrapeUrl(target, options);
    let result = staticResult;

    // Thin or missing content usually means a JavaScript-rendered page.
    const thin = staticResult.success && (staticResult.article?.textContent.trim().length ?? 0) < 100;
    const retry =
      thin ||
      (!staticResult.success &&
        (options.browserFallback === "no-text"
          ? staticResult.errorCode === "empty_content"
          : BROWSER_RETRY_CODES.has(staticResult.errorCode ?? "")));

    if (retry) {
      logger.info("scraper.dynamic_fallback", { host: new URL(target).host, reason: staticResult.errorCode ?? "thin" });
      try {
        const dynamicResult = await scrapeUrlAdvanced(target, {
          ...options,
          useDynamicBrowser: true,
          timeoutMs: options.browserFallback === "no-text" ? options.timeoutMs : 35000,
        });
        if (dynamicResult.success && dynamicResult.fetchMethod === "browser" && (dynamicResult.article?.textContent.trim().length ?? 0) > 50) {
          result = dynamicResult;
        }
      } catch (err) {
        options.signal?.throwIfAborted();
        logger.warn("scraper.dynamic_failed", { error: err });
      }
    }

    return ScraperService.withRecord(url, result, started);
  }

  /** Optional browser rendering and screenshots (developer API). Recorded like processUrl. */
  static async processUrlAdvanced(url: string, options: AdvancedScrapeOptions): Promise<ScrapeResult & { screenshotBase64?: string }> {
    const started = Date.now();
    const result = await scrapeUrlAdvanced(url, options);
    return ScraperService.withRecord(url, result, started);
  }

  private static async withRecord<T extends ScrapeResult>(url: string, result: T, started: number): Promise<T> {
    const scrapeId = await ProvenanceService.recordScrape(url, result, Date.now() - started);
    if (!result.success) {
      logger.info("scraper.failed", { code: result.errorCode, httpStatus: result.httpStatus, scrapeId });
    }
    return { ...result, scrapeId, fetchedAt: result.fetchedAt ?? new Date(started).toISOString() };
  }
}
