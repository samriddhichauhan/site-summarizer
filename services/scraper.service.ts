import { scrapeUrl } from "@/lib/scraper";
import { scrapeUrlAdvanced } from "@/lib/playwright";
import { assertPublicUrl } from "@/lib/security/url-guard";
import { logger } from "@/lib/logger";
import { ScrapeOptions, ScrapeResult } from "@/types/scraper";

export class ScraperService {
  /**
   * Single entry point for fetching user-supplied URLs (scraper, crawler,
   * monitor, workflows). Throws a 400 UrlSafetyError for local, private or
   * otherwise unsafe targets before any request is made.
   */
  static async processUrl(url: string, options: ScrapeOptions = {}): Promise<ScrapeResult> {
    const target = (await assertPublicUrl(url)).href;

    // Try standard static scraping first (fast)
    const staticResult = await scrapeUrl(target, options);

    // Empty content usually means a JavaScript-rendered page (SPA)
    const isEmptyOrDynamic =
      staticResult.success &&
      (!staticResult.article?.textContent || staticResult.article.textContent.trim().length < 100);

    if (!staticResult.success || isEmptyOrDynamic) {
      logger.info("scraper.dynamic_fallback", { host: new URL(target).host });
      try {
        const dynamicResult = await scrapeUrlAdvanced(target, {
          ...options,
          useDynamicBrowser: true,
          timeoutMs: 35000,
        });

        if (dynamicResult.success && dynamicResult.article && dynamicResult.article.textContent.trim().length > 50) {
          return dynamicResult;
        }
      } catch (err) {
        logger.warn("scraper.dynamic_failed", { error: err });
      }
    }

    return staticResult;
  }
}
