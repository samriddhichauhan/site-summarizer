import * as cheerio from "cheerio";
import { createHash } from "node:crypto";
import { cleanHtmlForReadability, extractPageText, normalizeText } from "@/lib/html-cleaner";
import { DEFAULT_FETCH_TIMEOUT_MS, RedirectRefusedError, safeGet, toFetchError } from "@/lib/security/safe-http";
import { UrlSafetyError } from "@/lib/security/url-guard";
import { logger } from "@/lib/logger";
import { Readability } from "@mozilla/readability";
import { JSDOM } from "jsdom";
import {
  ExtractedCodeBlock,
  ExtractedFAQ,
  ExtractedHeading,
  ExtractedImage,
  ExtractedLink,
  ExtractedSocialLink,
  ExtractedTable,
  ExtractedSmartData,
  ScrapeErrorCode,
  ScrapeOptions,
  ScrapeResult,
} from "@/types/scraper";
import { calculateWordCount, calculateReadingTime, extractDomain } from "./utils";

const BROWSER_USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/121.0.0.0 Safari/537.36",
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
];

function getRandomUserAgent(): string {
  return BROWSER_USER_AGENTS[Math.floor(Math.random() * BROWSER_USER_AGENTS.length)];
}

const MIN_ARTICLE_CHARS = 100;
const MIN_PAGE_CHARS = 40;
const MAX_STORED_TEXT = 200_000;

const HTML_CONTENT_TYPES = ["text/html", "application/xhtml+xml", "application/xml", "text/xml", "text/plain"];

// Markers of bot-protection / challenge pages (Cloudflare, Akamai, PerimeterX, Imperva, DataDome, ...).
const CHALLENGE_MARKERS = [
  /cf-browser-verification|cf-chl-|challenge-platform|__cf_chl_/i,
  /_Incapsula_Resource|incapsula incident/i,
  /px-captcha|perimeterx/i,
  /datadome|geo\.captcha-delivery\.com/i,
  /<title>\s*(just a moment\.\.\.|attention required|access denied|are you a robot\??|robot check|security check)/i,
  /verify (that )?you are (a )?human|enable javascript and cookies to continue/i,
];

export function sha256(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

function headerValue(headers: Record<string, unknown> | undefined, name: string): string | undefined {
  const v = headers?.[name] ?? headers?.[name.toLowerCase()];
  if (Array.isArray(v)) return String(v[0]);
  return v == null ? undefined : String(v);
}

/** True when the response looks like an anti-bot challenge rather than the real page. */
export function looksBlocked(status: number, html: string): boolean {
  if (status === 401 || status === 403 || status === 429) return true;
  const sample = html.slice(0, 50_000);
  if (!CHALLENGE_MARKERS.some((re) => re.test(sample))) return false;
  // A real page that merely mentions "captcha" has plenty of text; challenge pages have almost none.
  const visible = sample.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/gi, " ").replace(/\s+/g, " ").trim();
  return status >= 500 || visible.length < 2_000;
}

const TEMPORARY_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);
const TEMPORARY_FETCH_ERRORS = new Set(["upstream_timeout", "dns_failure", "bad_gateway"]);

/** Retry-After is either a number of seconds or a date. */
function retryAfterMs(value: string | undefined): number | undefined {
  if (!value) return undefined;
  const ms = /^\d+$/.test(value.trim()) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return ms > 0 ? ms : undefined;
}

/** http(s) addresses in a page's links, without those the page asks robots not to follow. */
export function collectPageLinks($: cheerio.CheerioAPI, pageUrl: string): string[] {
  const robotsMeta = $('meta[name="robots" i]').attr("content") ?? "";
  if (/\b(nofollow|none)\b/i.test(robotsMeta)) return [];
  let base = pageUrl;
  try {
    base = new URL($("base[href]").attr("href") ?? "", pageUrl).href;
  } catch {
    // An invalid <base> is ignored, as browsers do.
  }
  const links = new Set<string>();
  $("a[href], area[href]").each((_, el) => {
    if (/\bnofollow\b/i.test($(el).attr("rel") ?? "")) return;
    try {
      const url = new URL($(el).attr("href")!, base);
      if (url.protocol !== "http:" && url.protocol !== "https:") return;
      url.hash = "";
      links.add(url.href);
    } catch {
      // not an address
    }
  });
  return [...links];
}

function failure(
  errorCode: ScrapeErrorCode,
  error: string,
  extra: Partial<ScrapeResult> = {}
): ScrapeResult {
  return { success: false, errorCode, error, ...extra };
}

/**
 * Fetches and parses a page. Unsafe targets (private/internal addresses, bad
 * schemes) throw a UrlSafetyError; every other problem is returned as
 * `{ success: false, errorCode, error }` with a client-safe message.
 */
export async function scrapeUrl(urlStr: string, options: ScrapeOptions = {}): Promise<ScrapeResult> {
  const timeoutMs = Math.min(options.timeoutMs || DEFAULT_FETCH_TIMEOUT_MS, 60_000);
  const fetchedAt = new Date().toISOString();

  let response: Awaited<ReturnType<typeof safeGet>>;
  try {
    response = await safeGet(urlStr, {
      timeoutMs,
      signal: options.signal,
      beforeRedirect: options.beforeRedirect,
      headers: {
        "User-Agent": getRandomUserAgent(),
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "Accept-Language": "en-US,en;q=0.9",
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
        ...options.customHeaders,
      },
    });
  } catch (error: unknown) {
    options.signal?.throwIfAborted();
    if (error instanceof UrlSafetyError || error instanceof RedirectRefusedError) throw error;
    const safe = toFetchError(error);
    logger.warn("scraper.fetch_failed", { code: safe.code, error });
    const code: ScrapeErrorCode = safe.code === "upstream_timeout" ? "timeout" : "fetch_failed";
    return failure(code, safe.message, {
      fetchMethod: "static",
      fetchedAt,
      temporary: TEMPORARY_FETCH_ERRORS.has(safe.code),
    });
  }

  const contentType = headerValue(response.headers, "content-type")?.split(";")[0].trim().toLowerCase();
  const page = { httpStatus: response.status, contentType, finalUrl: response.url, fetchMethod: "static" as const, fetchedAt };
  const meta = {
    ...page,
    ...(TEMPORARY_STATUSES.has(response.status) && {
      temporary: true,
      retryAfterMs: retryAfterMs(headerValue(response.headers, "retry-after")),
    }),
  };
  const html = response.body || "";

  if (looksBlocked(response.status, html)) {
    return failure(
      "blocked",
      `The website blocked automated access (HTTP ${response.status}). Its content could not be read.`,
      meta
    );
  }
  if (response.status === 404 || response.status === 410) {
    return failure("not_found", `The page was not found (HTTP ${response.status}).`, meta);
  }
  if (response.status >= 400) {
    return failure("http_error", `The website responded with HTTP ${response.status}.`, meta);
  }
  if (contentType && !HTML_CONTENT_TYPES.includes(contentType)) {
    return failure(
      "unsupported_content",
      `The URL returned ${contentType}, not a web page. Only HTML pages can be scraped.`,
      meta
    );
  }
  if (!html.trim()) {
    return failure("empty_content", "The website returned an empty page.", meta);
  }

  const parsed = parseHtmlContent(html, response.url, { ...options, fetchMethod: "static" });
  return { ...meta, ...parsed };
}

/** @deprecated Kept for compatibility; use cleanHtmlForReadability. */
export function preprocessHtmlForJsdom(html: string): string {
  return html ? cleanHtmlForReadability(html) : "";
}

/**
 * Parses fetched HTML into an article. Never invents content: if a page has no
 * readable text, the result is a failure with errorCode "empty_content".
 */
export function parseHtmlContent(html: string, urlStr: string, options: ScrapeOptions = {}): ScrapeResult {
  const fetchMethod = options.fetchMethod;
  if (!html || !html.trim()) {
    return failure("empty_content", "The website returned an empty page.", { fetchMethod, finalUrl: urlStr });
  }

  const domainName = extractDomain(urlStr);
  const warnings: string[] = [];

  let $: cheerio.CheerioAPI;
  try {
    $ = cheerio.load(html);
  } catch (err) {
    logger.warn("scraper.parse_failed", { stage: "cheerio", error: err });
    return failure("parse_failed", "The page's HTML could not be parsed.", { fetchMethod, finalUrl: urlStr });
  }

  const pageLinks = options.collectLinks ? collectPageLinks($, urlStr) : undefined;

  // Primary parser: Mozilla Readability on HTML with ads, banners and hidden nodes removed.
  let article: ReturnType<Readability["parse"]> = null;
  try {
    const dom = new JSDOM(cleanHtmlForReadability(html), { url: urlStr });
    article = new Readability(dom.window.document).parse();
  } catch (err) {
    warnings.push("The page's HTML is malformed; content was read with a simpler parser.");
    logger.warn("scraper.parse_failed", { stage: "readability", error: err });
  }

  const smartData = extractSmartData($, urlStr, domainName, article);
  let pageText = "";
  try {
    pageText = extractPageText(html);
  } catch (err) {
    logger.warn("scraper.parse_failed", { stage: "page_text", error: err });
  }

  const readable = article?.textContent ? normalizeText(article.textContent) : "";
  const title = (article?.title || smartData.title || "").trim() || "Untitled page";

  let textContent: string;
  let content: string;
  if (readable.length >= MIN_ARTICLE_CHARS) {
    textContent = readable;
    content = article?.content || readable;
  } else if (pageText.length >= MIN_PAGE_CHARS) {
    // Not an article layout (listing, landing page, ...): use the page's own visible text.
    textContent = pageText;
    content = pageText;
    if (pageText.length < 500) warnings.push("The page has very little readable text.");
  } else {
    return failure(
      "empty_content",
      "The page has no readable text content. It may need JavaScript to render, or be an image/video-only page.",
      { fetchMethod, finalUrl: urlStr, warnings, pageLinks }
    );
  }

  const wordCount = calculateWordCount(textContent);
  return {
    success: true,
    finalUrl: urlStr,
    fetchMethod,
    pageLinks,
    warnings: warnings.length ? warnings : undefined,
    article: {
      title,
      content,
      textContent,
      pageText: (pageText || textContent).slice(0, MAX_STORED_TEXT),
      contentHash: sha256(textContent),
      excerpt: article?.excerpt || smartData.description || undefined,
      byline: article?.byline || smartData.author || undefined,
      domainName,
      articleImage: smartData.images[0]?.src || undefined,
      wordCount,
      readingTime: calculateReadingTime(wordCount),
      smartData,
    },
  };
}

function extractSmartData(
  $: cheerio.CheerioAPI,
  urlStr: string,
  domainName: string,
  article: ReturnType<Readability["parse"]>
): ExtractedSmartData {
  const pageTitle = $("title").text().trim() || $("h1").first().text().trim() || article?.title || "Untitled";
  const pageDesc =
    $('meta[name="description"]').attr("content") ||
    $('meta[property="og:description"]').attr("content") ||
    $('meta[name="twitter:description"]').attr("content") ||
    article?.excerpt ||
    "";

  const author =
    $('meta[name="author"]').attr("content") ||
    $('meta[property="article:author"]').attr("content") ||
    article?.byline ||
    "";

  const publishedDate =
    $('meta[property="article:published_time"]').attr("content") ||
    $('meta[name="date"]').attr("content") ||
    "";

  // 1. Headings
  const headings: ExtractedHeading[] = [];
  $("h1, h2, h3, h4, h5, h6").each((_, el) => {
    const tagName = el.tagName.toLowerCase();
    const level = parseInt(tagName.replace("h", ""), 10) || 1;
    const text = $(el).text().trim();
    if (text.length > 1 && text.length < 250) {
      headings.push({ level, text });
    }
  });

  // 2. Images
  const images: ExtractedImage[] = [];
  $("img").each((_, el) => {
    let src = $(el).attr("src") || $(el).attr("data-src") || "";
    const alt = $(el).attr("alt")?.trim() || "";
    if (src && !src.startsWith("data:")) {
      try {
        src = new URL(src, urlStr).href;
        if (!images.some((i) => i.src === src)) {
          images.push({ src, alt });
        }
      } catch {
        // invalid URL
      }
    }
  });

  // 3. Tables
  const tables: ExtractedTable[] = [];
  $("table").each((_, tableEl) => {
    const headers: string[] = [];
    $(tableEl)
      .find("th")
      .each((_, th) => {
        headers.push($(th).text().trim());
      });

    const rows: string[][] = [];
    $(tableEl)
      .find("tr")
      .each((_, tr) => {
        const rowCells: string[] = [];
        $(tr)
          .find("td")
          .each((_, td) => {
            rowCells.push($(td).text().trim());
          });
        if (rowCells.length > 0) {
          rows.push(rowCells);
        }
      });

    if (headers.length > 0 || rows.length > 0) {
      tables.push({ headers, rows });
    }
  });

  // 4. Links & Social Links
  const links: ExtractedLink[] = [];
  const socialLinks: ExtractedSocialLink[] = [];

  $("a[href]").each((_, el) => {
    const href = $(el).attr("href") || "";
    const text = $(el).text().trim();

    if (!href || href.startsWith("#") || href.startsWith("javascript:")) return;

    try {
      const fullUrl = new URL(href, urlStr).href;
      const isExternal = extractDomain(fullUrl) !== domainName;

      // Identify Social Profiles
      if (fullUrl.includes("github.com/")) socialLinks.push({ platform: "GitHub", url: fullUrl });
      else if (fullUrl.includes("twitter.com/") || fullUrl.includes("x.com/")) socialLinks.push({ platform: "Twitter/X", url: fullUrl });
      else if (fullUrl.includes("linkedin.com/")) socialLinks.push({ platform: "LinkedIn", url: fullUrl });
      else if (fullUrl.includes("youtube.com/")) socialLinks.push({ platform: "YouTube", url: fullUrl });
      else if (fullUrl.includes("facebook.com/")) socialLinks.push({ platform: "Facebook", url: fullUrl });

      if (text.length > 1 && text.length < 150 && !links.some((l) => l.href === fullUrl)) {
        links.push({ href: fullUrl, text, isExternal });
      }
    } catch {
      //
    }
  });

  // 5. Metadata Map
  const metadata: Record<string, string> = {};
  $("meta").each((_, el) => {
    const name = $(el).attr("name") || $(el).attr("property");
    const content = $(el).attr("content");
    if (name && content) {
      metadata[name] = content;
    }
  });

  // 6. JSON-LD Schemas
  const jsonLd: Record<string, unknown>[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const parsed = JSON.parse($(el).html() || "");
      if (parsed && typeof parsed === "object") jsonLd.push(parsed);
    } catch {
      //
    }
  });

  // 7. Contact Info (Emails & Phone Numbers)
  const fullHtml = $.html();
  const emails = Array.from(
    new Set(fullHtml.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [])
  ).slice(0, 10);

  const phoneNumbers = Array.from(
    new Set(fullHtml.match(/(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/g) || [])
  ).slice(0, 10);

  // 8. Code Blocks
  const codeBlocks: ExtractedCodeBlock[] = [];
  $("pre code, code").each((_, el) => {
    const code = $(el).text().trim();
    const className = $(el).attr("class") || "";
    const langMatch = className.match(/language-(\w+)/);
    const language = langMatch ? langMatch[1] : undefined;

    if (code.length > 20 && !codeBlocks.some((c) => c.code === code)) {
      codeBlocks.push({ language, code });
    }
  });

  // 9. FAQ extraction (Schema.org FAQPage or Q&A patterns)
  const faqs: ExtractedFAQ[] = [];
  jsonLd.forEach((schema) => {
    if (schema["@type"] === "FAQPage" && Array.isArray(schema.mainEntity)) {
      (schema.mainEntity as { name?: unknown; acceptedAnswer?: { text?: unknown } }[]).forEach((item) => {
        if (typeof item?.name === "string" && typeof item.acceptedAnswer?.text === "string") {
          faqs.push({ question: item.name, answer: item.acceptedAnswer.text });
        }
      });
    }
  });

  if (faqs.length === 0) {
    $("h2, h3, dt").each((_, el) => {
      const text = $(el).text().trim();
      if (text.endsWith("?") && text.length > 10) {
        const answer = $(el).next("p, dd").text().trim();
        if (answer.length > 10) {
          faqs.push({ question: text, answer });
        }
      }
    });
  }

  return {
    title: pageTitle,
    description: pageDesc,
    author: author || undefined,
    publishedDate: publishedDate || undefined,
    headings: headings.slice(0, 20),
    tables: tables.slice(0, 10),
    images: images.slice(0, 25),
    links: links.slice(0, 50),
    metadata,
    jsonLd,
    emails,
    phoneNumbers,
    socialLinks: Array.from(new Set(socialLinks.map((s) => JSON.stringify(s)))).map((s) => JSON.parse(s)),
    codeBlocks: codeBlocks.slice(0, 15),
    faqs: faqs.slice(0, 10),
  };
}
