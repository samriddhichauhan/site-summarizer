import { ScrapeOptions, ScrapeResult } from "@/types/scraper";
import { scrapeUrl as standardScrapeUrl, parseHtmlContent, looksBlocked } from "@/lib/scraper";
import { assertPublicUrl } from "@/lib/security/url-guard";
import { safeRequest } from "@/lib/security/safe-http";
import { logger } from "@/lib/logger";

export interface AdvancedScrapeOptions extends ScrapeOptions {
  useDynamicBrowser?: boolean;
  waitForSelector?: string;
  screenshot?: boolean;
  cookies?: { name: string; value: string; domain: string }[];
  maxScrolls?: number;
}

const TRACKER_PATTERNS = [
  "google-analytics",
  "analytics.js",
  "gtm.js",
  "doubleclick",
  "facebook.net",
  "pixel",
  "mixpanel",
  "amplitude",
  "hotjar",
];

/** Response headers that must not be replayed after axios has decoded the body. */
const DROPPED_RESPONSE_HEADERS = new Set([
  "content-encoding",
  "content-length",
  "transfer-encoding",
  "connection",
  "keep-alive",
]);
const DROPPED_REQUEST_HEADERS = new Set(["host", "content-length", "connection", "accept-encoding"]);

const MAX_BROWSER_REQUESTS = 300;
const MAX_RESOURCE_BYTES = 5 * 1024 * 1024;

/**
 * Renders a page in headless Chromium.
 *
 * SSRF protection: Chromium never touches the network itself. Every request
 * it makes is intercepted and served through `safeRequest`, which validates
 * the target address, every redirect hop, and the connect-time DNS answer.
 * Non-http(s) schemes are refused.
 */
export async function scrapeUrlAdvanced(
  urlStr: string,
  options: AdvancedScrapeOptions = {}
): Promise<ScrapeResult & { screenshotBase64?: string }> {
  const target = (await assertPublicUrl(urlStr)).href;

  if (options.useDynamicBrowser) {
    let browser: import("playwright").Browser | null = null;
    try {
      // Dynamic import with string variable to avoid a compile-time module dependency
      const moduleName = "playwright";
      const pw: typeof import("playwright") = await import(/* webpackIgnore: true */ moduleName);
      const { chromium } = pw;

      if (chromium) {
        // The Chromium sandbox stays on unless explicitly disabled (needed in some containers).
        const args = ["--disable-dev-shm-usage", "--disable-gpu", "--no-first-run"];
        if (process.env.PLAYWRIGHT_DISABLE_SANDBOX === "true") {
          args.push("--no-sandbox", "--disable-setuid-sandbox");
        }
        browser = await chromium.launch({ headless: true, args });
        options.signal?.throwIfAborted();
        const opened = browser;
        options.signal?.addEventListener("abort", () => void opened.close().catch(() => undefined), { once: true });

        const context = await browser.newContext({
          userAgent:
            options.customHeaders?.["User-Agent"] ??
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
          viewport: { width: 1280, height: 800 },
          serviceWorkers: "block",
          acceptDownloads: false,
        });

        if (options.cookies && Array.isArray(options.cookies)) {
          await context.addCookies(options.cookies);
        }

        // WebSockets are not covered by context.route(); refuse them outright.
        if (typeof context.routeWebSocket === "function") {
          await context.routeWebSocket(/.*/, (ws: { close: () => void }) => ws.close());
        }

        let requestCount = 0;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- playwright is loaded dynamically, so its types are not imported
        await context.route("**/*", async (route: any) => {
          const request = route.request();
          const type = request.resourceType();
          const url: string = request.url();
          const lower = url.toLowerCase();

          if (lower.startsWith("data:") || lower.startsWith("blob:")) return route.continue();
          if (!lower.startsWith("http://") && !lower.startsWith("https://")) return route.abort("blockedbyclient");
          if (["image", "media", "font", "websocket", "eventsource"].includes(type)) return route.abort();
          if (TRACKER_PATTERNS.some((p) => lower.includes(p))) return route.abort();
          if (++requestCount > MAX_BROWSER_REQUESTS) return route.abort();

          try {
            // Links and scripts can send the page itself elsewhere; that needs the same permission as a redirect.
            const isPage = request.isNavigationRequest() && request.frame().parentFrame() === null;
            if (isPage) await options.beforeRedirect?.(new URL(url));
            const rawHeaders: Record<string, string> = await request.allHeaders();
            const headers: Record<string, string> = {};
            for (const [k, v] of Object.entries(rawHeaders)) {
              if (k.startsWith(":") || DROPPED_REQUEST_HEADERS.has(k.toLowerCase())) continue;
              headers[k] = v;
            }
            const res = await safeRequest(url, {
              method: request.method(),
              headers,
              data: request.postDataBuffer(),
              timeoutMs: 20_000,
              maxBytes: MAX_RESOURCE_BYTES,
              signal: options.signal,
              beforeRedirect: isPage ? options.beforeRedirect : undefined,
            });
            const responseHeaders: Record<string, string> = {};
            for (const [k, v] of Object.entries(res.headers)) {
              if (!DROPPED_RESPONSE_HEADERS.has(k)) responseHeaders[k] = v;
            }
            await route.fulfill({ status: res.status, headers: responseHeaders, body: res.body });
          } catch {
            await route.abort("blockedbyclient").catch(() => undefined);
          }
        });

        const page = await context.newPage();
        const navResponse = await page.goto(target, {
          waitUntil: "networkidle",
          timeout: Math.min(options.timeoutMs || 30000, 60000),
        });
        const navStatus: number = navResponse?.status?.() ?? 200;
        if (navStatus >= 400) {
          const blocked = looksBlocked(navStatus, await page.content().catch(() => ""));
          return {
            success: false,
            errorCode: blocked ? "blocked" : navStatus === 404 || navStatus === 410 ? "not_found" : "http_error",
            error: blocked
              ? `The website blocked automated access (HTTP ${navStatus}). Its content could not be read.`
              : `The website responded with HTTP ${navStatus}.`,
            httpStatus: navStatus,
            fetchMethod: "browser",
            finalUrl: page.url() || target,
            fetchedAt: new Date().toISOString(),
          };
        }

        if (options.waitForSelector) {
          try {
            await page.waitForSelector(options.waitForSelector, { timeout: 8000 });
          } catch {
            //
          }
        }

        if (options.maxScrolls && options.maxScrolls > 0) {
          for (let i = 0; i < Math.min(options.maxScrolls, 5); i++) {
            await page.evaluate(() => window.scrollBy(0, window.innerHeight));
            await page.waitForTimeout(500);
          }
        }

        const renderedHtml = await page.content();

        let screenshotBase64: string | undefined;
        if (options.screenshot) {
          const buffer = await page.screenshot({ fullPage: false, type: "jpeg", quality: 60 });
          screenshotBase64 = buffer.toString("base64");
        }

        const finalUrl = page.url() || target;
        const fetchedAt = new Date().toISOString();
        if (looksBlocked(200, renderedHtml)) {
          return {
            success: false,
            errorCode: "blocked",
            error: "The website blocked automated access. Its content could not be read.",
            fetchMethod: "browser",
            finalUrl,
            fetchedAt,
          };
        }
        const parsedResult = parseHtmlContent(renderedHtml, finalUrl, { ...options, fetchMethod: "browser" });
        return { ...parsedResult, fetchMethod: "browser", fetchedAt, screenshotBase64 };
      }
    } catch (err) {
      options.signal?.throwIfAborted();
      logger.warn("playwright.render_failed", { error: err });
    } finally {
      if (browser) await browser.close().catch(() => undefined);
    }
  }

  // The caller already made a plain request and only wanted to know whether a browser helps.
  if (options.browserFallback === "no-text") {
    return { success: false, errorCode: "empty_content", error: "The page could not be rendered in a browser." };
  }
  return await standardScrapeUrl(target, options);
}
